const assert = require('node:assert/strict')
const { fork } = require('node:child_process')
const { once } = require('node:events')
const { readFile, rename, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { FileOperations, recoveryNotices } = require('../dist-electron/electron/file-operations.js')
const { fixture, manifest, transition, tree } = require('./files-model.cjs')

const source = Buffer.alloc(720000, 0x77)
const target = 'Alvo/origem'
const operation = external => ({ kind: external ? 'import' : 'move', paths: external ? [] : ['origem'], destination: 'Alvo' })

function engine({ root, profile }, stop) {
  return new FileOperations(root, {
    journal: profile, active: () => true, progress() {}, conflict: async () => ({ action: stop === 'afterBackup' ? 'replace' : 'skip' }),
    trash: assert.fail,
    async fault(stage) {
      if (stage === 'beforeMove') throw Object.assign(Error('EXDEV simulado'), { code: 'EXDEV' })
      if (stage !== stop) return
      const hold = setInterval(() => {}, 1000)
      process.once('disconnect', () => clearInterval(hold))
      process.send(stage)
      await new Promise(() => {})
    },
  })
}

if (process.argv[2] === 'worker' && process.send) {
  process.once('message', async input => {
    const result = await engine(input, input.stage).run(operation(input.external), input.external ? [input.external] : [])
    throw Error('Não interrompeu: ' + JSON.stringify(result))
  })
} else {
  const { test } = require('node:test')
  async function interrupt(f, stage, external) {
    const worker = fork(__filename, ['worker'], {
      execArgv: [], env: { HOME: f.profile, TMPDIR: f.profile, XDG_DATA_HOME: f.profile },
    })
    const exited = once(worker, 'exit')
    try {
      worker.send({ stage, root: f.root, profile: f.profile, external })
      const [status] = await Promise.race([once(worker, 'message', { signal: AbortSignal.timeout(15000) }), exited])
      assert.equal(status, stage)
    } finally {
      worker.kill('SIGKILL')
      await exited
    }
    const witnesses = await manifest(f.root)
    const temporaries = [...witnesses.keys()].filter(name => /^Alvo\/[.]sapodesk-[a-f0-9-]{36}[.]part$/.test(name))
    assert.equal(temporaries.length, ['chunk', 'afterVerify', 'afterBackup'].includes(stage) ? 1 : 0)
    return temporaries[0]
  }

  async function reopen(f, expected, evidence) {
    for (let i = 0; i < 2; i++) {
      const notices = await recoveryNotices(f.root, f.profile)
      assert.ok(notices.some(message => message.includes(evidence)), JSON.stringify(notices))
      const report = await engine(f).run({ kind: 'size', paths: ['Alvo'] })
      assert.ok(report.message?.includes(evidence))
      await f.check(expected, 'Reinspeção sem alterar arquivos')
    }
  }

  test('Interrupção controlada de EXDEV em quatro etapas e retomada idempotente', async t => {
    for (const stage of ['chunk', 'afterVerify', 'afterPublish', 'beforeRemove']) {
      const f = await fixture(t, { origem: source, Alvo: tree })
      const part = await interrupt(f, stage)
      const copied = stage === 'chunk' ? source.subarray(0, 256 * 1024) : source
      const expected = transition(f.initial, { add: { [part ?? target]: copied } })
      await reopen(f, expected, part ?? target)
      if (part) {
        // Outro programa substitui o temporário. A nova identidade deve permanecer.
        await rename(join(f.root, part), join(f.root, 'preservado'))
        await writeFile(join(f.root, part), 'controle', { flag: 'wx' })
        const replaced = transition(expected, { move: { [part]: 'preservado' }, add: { [part]: 'controle' } })
        await reopen(f, replaced, part)
        const retry = await engine(f).run(operation(false))
        assert.deepEqual(retry.changes, [{ from: 'origem', to: target }])
        await reopen(f, transition(replaced, { move: { origem: target } }), part)
      } else {
        // Uma decisão explícita de pular a colisão protege a edição posterior.
        await writeFile(join(f.root, target), 'edição posterior')
        const changed = transition(expected, { add: { [target]: 'edição posterior' } })
        for (let attempt = 0; attempt < 2; attempt++) {
          const retry = await engine(f).run(operation(false))
          assert.deepEqual(retry.changes, [])
          assert.deepEqual(retry.skipped, ['origem'])
          await f.check(changed, 'Nenhuma duplicação ou remoção')
        }
      }
    }
  })

  test('Interrupção depois de resguardar a versão anterior deixa as duas versões identificáveis', async t => {
    const f = await fixture(t, { origem: source, Alvo: tree, [target]: 'versão anterior' })
    const part = await interrupt(f, 'afterBackup')
    const [backup] = [...(await manifest(f.root)).keys()].filter(name => name.endsWith('.backup'))
    assert.ok(backup)
    const expected = transition(f.initial, { move: { [target]: backup }, add: { [part]: source } })
    await reopen(f, expected, backup)
    await writeFile(join(f.root, target), 'edição de terceiro', { flag: 'wx' })
    await reopen(f, transition(expected, { add: { [target]: 'edição de terceiro' } }), part)
  })

  test('Importação interrompida exige nova autorização e não persiste caminhos externos', async t => {
    const f = await fixture(t, { Alvo: tree }, { origem: source })
    const external = join(f.outside, 'origem')
    const part = await interrupt(f, 'afterVerify', external)
    const expected = transition(f.initial, { add: { [part]: source } })
    await reopen(f, expected, 'origem externa')
    for (const [path, info] of await manifest(f.profile)) {
      if (info.type !== 'file') continue
      assert.equal((await readFile(join(f.profile, path), 'utf8')).includes(f.outside), false)
    }
    const denied = await engine(f).run(operation(true))
    assert.deepEqual(denied.changes, [])
    assert.ok(denied.failures.length)
    await f.check(expected, 'Sem novo gesto')
    const approved = await engine(f).run(operation(true), [external])
    assert.deepEqual(approved.changes, [{ to: target }])
    const next = transition(expected, { add: { [target]: source } })
    await reopen(f, next, part)
  })
  const { identity, inspect } = require('../dist-electron/electron/file-tree.js')
  const { referenceJournal } = require('../dist-electron/electron/reference-journal.js')
  async function session(f, profile = f.profile) {
    const id = identity(await inspect(f.root))
    const journal = referenceJournal(f.root, profile, id)
    const fs = new FileOperations(f.root, {
      rootId: id, active: () => true, journal: profile, persist: journal.persist,
      conflict: assert.fail, progress() {}, trash: assert.fail,
    })
    return {
      journal,
      async change(from, to) {
        journal.begin()
        const report = await fs.run({ kind: 'rename', paths: [from], names: [to] })
        assert.deepEqual(report.failures, [])
        assert.equal(report.journalIds.length, 1)
        return report.journalIds[0]
      },
    }
  }

  test('Reconciliação não deve atribuir referências de item movido a outro ocupante homônimo', async t => {
    const f = await fixture(t, { a: 'mesmos bytes' })
    const first = await session(f)
    await first.change('a', 'b')
    await rename(join(f.root, 'b'), join(f.root, 'guardado'))
    await writeFile(join(f.root, 'b'), 'mesmos bytes', { flag: 'wx' })
    const expected = transition(f.initial, { move: { a: 'guardado' }, add: { b: 'mesmos bytes' } })
    for (let i = 0; i < 2; i++) {
      const reopened = await session(f)
      const result = await reopened.journal.recover()
      assert.deepEqual(result.batches.flatMap(b => b.changes), [])
      assert.ok(result.notices.length)
      await f.check(expected, 'Homônimo preservado')
    }
  })

  test('Duas transações de sessões diferentes mantêm a ordem do encadeamento após reinício', async t => {
    const f = await fixture(t, { a: '1', controle: '2' })
    const first = await session(f)
    // O contador de uma sessão antiga pode estar acima do da próxima.
    const consumed = await first.change('controle', 'outro')
    await first.journal.acknowledge([consumed])
    const middle = await first.change('a', 'b')
    const second = await session(f)
    const final = await second.change('b', 'c')
    const reopened = await session(f)
    const expected = { notices: [], batches: [
      { ids: [middle], changes: [{ from: 'a', to: 'b' }] },
      { ids: [final], changes: [{ from: 'b', to: 'c' }] },
    ] }
    assert.deepEqual(await reopened.journal.recover(), expected)
    assert.deepEqual(await reopened.journal.recover(), expected)
    await reopened.journal.acknowledge([middle, final])
    assert.deepEqual((await reopened.journal.recover()).batches, [])
    await f.check(transition(f.initial, { move: { a: 'c', controle: 'outro' } }))
  })

  test('Reconciliação acompanha filho renomeado antes da movimentação de sua pasta', async t => {
    const f = await fixture(t, { A: tree, 'A/x': '1', A2: tree, 'A2/y': '2' })
    const { change } = await session(f)
    const file = await change('A/x', 'y')
    const folder = await change('A', 'B')
    const reopened = await session(f)
    const result = await reopened.journal.recover()
    assert.deepEqual(result, { notices: [], batches: [
      { ids: [file], changes: [{ from: 'A/x', to: 'A/y' }] },
      { ids: [folder], changes: [{ from: 'A', to: 'B' }] },
    ] })
    const renamed = transition(f.initial, { move: { 'A/x': 'A/y' } })
    await f.check(transition(renamed, { move: { A: 'B' } }))
  })

  test('Referências pendentes de filho e pai atravessam mudança de inode em EXDEV', async t => {
    const f = await fixture(t, { A: tree, 'A/x': '1', Alvo: tree })
    const first = await session(f)
    const child = await first.change('A/x', 'y')
    const journal = first.journal
    journal.begin()
    const fs = new FileOperations(f.root, {
      journal: f.profile, persist: journal.persist, active: () => true, conflict: assert.fail,
      trash: assert.fail, progress() {},
      async fault(stage) {
        if (stage === 'beforeMove') throw Object.assign(Error('EXDEV'), { code: 'EXDEV' })
      },
    })
    const result = await fs.run({ kind: 'move', paths: ['A'], destination: 'Alvo' })
    assert.deepEqual(result.failures, [])
    const changed = transition(f.initial, { move: { 'A/x': 'A/y' } })
    for (let i = 0; i < 2; i++) {
      const reopened = await session(f)
      assert.deepEqual(await reopened.journal.recover(), { notices: [], batches: [
        { ids: [child], changes: [{ from: 'A/x', to: 'A/y' }] },
        { ids: result.journalIds, changes: [{ from: 'A', to: 'Alvo/A' }] },
      ] })
      await f.check(transition(changed, { move: { A: 'Alvo/A' } }))
    }
  })

  test('Confirmação de recibos mistos informa somente os ids da raiz correta', async t => {
    const a = await fixture(t, { origem: 'primeiro' })
    const b = await fixture(t, { origem: 'segundo' })
    const one = await session(a)
    const two = await session(b, a.profile)
    const first = await one.change('origem', 'renomeado')
    const second = await two.change('origem', 'renomeado')
    assert.deepEqual(await one.journal.acknowledge([first, second]), [first])
    assert.deepEqual((await one.journal.recover()).batches, [])
    const pending = await two.journal.recover()
    assert.deepEqual(pending.batches.map(batch => batch.ids), [[second]])
    assert.deepEqual(await two.journal.acknowledge([first, second]), [second])
    await a.check(transition(a.initial, { move: { origem: 'renomeado' } }))
    await b.check(transition(b.initial, { move: { origem: 'renomeado' } }))
  })
}
