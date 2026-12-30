const { test } = require('node:test')
const assert = require('node:assert/strict')
const child = require('node:child_process')
const { writeFileSync } = require('node:fs')
const { lstat, mkdir, mkdtemp, rm } = require('node:fs/promises')
const { join, dirname, basename, relative, sep } = require('node:path')
const { FileOperations } = require('../dist-electron/electron/file-operations.js')
const { publicationSupport, inspect, identity } = require('../dist-electron/electron/file-tree.js')
const { file, tree, fixture, transition, manifest } = require('./files-model.cjs')

const input = Buffer.from('bytes originais\n')
const stranger = 'arquivo de terceiro'
const transfer = kind => ({ kind, destination: 'Alvo', paths: ['origem'] })

// A montagem de um volume não é necessária. Somente este adaptador conhece as
// duas raízes sintéticas. A produção continua exigindo uma única raiz ativa.
async function setup(t, twoDevices = false, adapters = {}) {
  const f = await fixture(t, twoDevices ? { origem: input } : { origem: input, Alvo: tree })
  let other
  if (twoDevices) {
    const base = process.cwd()
    other = await mkdtemp(join(base, '.sapo-E1-disco-'))
    const before = await lstat(other, { bigint: true })
    t.after(async () => {
      assert.equal(dirname(other), base)
      assert.match(basename(other), /^\.sapo-E1-disco-[a-zA-Z0-9]{6}$/)
      assert.equal(identity(await inspect(other)), identity(before))
      await rm(other, { recursive: true, force: false })
    })
    const first = await lstat(f.root, { bigint: true })
    if (first.dev === before.dev) {
      t.skip('Defina TMPDIR em outro filesystem para validar o caso entre volumes.')
      return
    }
    t.diagnostic('Volumes reais em st_dev ' + first.dev + ' → ' + before.dev)
  }
  const second = path => other && (path === other || path.startsWith(other + sep))
  class Harness extends FileOperations {
    local(path, allowRoot) {
      if (other && path === 'Alvo') return other
      return super.local(path, allowRoot)
    }
    rel(path) {
      return second(path) ? ['Alvo', relative(other, path)].filter(Boolean).join('/') : super.rel(path)
    }
    async pin(path) {
      if (!second(path)) return super.pin(path)
      const stat = await inspect(path)
      assert.ok(stat.isDirectory())
      const id = identity(stat)
      if (!this.parents.has(path)) this.parents.set(path, id)
      assert.equal(id, this.parents.get(path))
      this.active()
      return id
    }
  }
  const fs = new Harness(f.root, {
    active: () => true, journal: f.profile, progress() {}, conflict: assert.fail, trash: assert.fail, ...adapters,
  })
  async function check(hasSource, targetBytes) {
    const target = targetBytes === undefined ? {} : { 'Alvo/origem': targetBytes }
    await f.check(transition(f.initial, { remove: hasSource ? [] : ['origem'], add: other ? {} : target }), 'Raiz de origem')
    if (other) assert.deepEqual(await manifest(other), new Map(targetBytes === undefined ? [] : [['origem', file(targetBytes)]]))
  }
  return { ...f, fs, check, target: join(other ?? join(f.root, 'Alvo'), 'origem') }
}

test('GNU mv reconhece o conjunto de opções usado para publicar', async t => {
  const support = await publicationSupport()
  assert.ok(support.available, support.reason)
  t.diagnostic('GNU mv ' + support.version)
})

for (const two of [false, true]) {
  test('Prova de publicação ' + (two ? 'entre volumes' : 'no mesmo volume'), async t => {
    const stages = []
    const f = await setup(t, two, { fault: async stage => { stages.push(stage) } })
    if (!f) return
    const report = await f.fs.run(transfer('move'))
    assert.deepEqual(report.failures, [])
    assert.deepEqual(report.changes, [{ from: 'origem', to: 'Alvo/origem' }])
    assert.equal(stages.includes('beforeRemove'), two)
    await f.check(false, input)
    const copy = await setup(t, two)
    const result = await copy.fs.run(transfer('copy'))
    assert.deepEqual(result.failures, [])
    assert.deepEqual(result.changes, [{ to: 'Alvo/origem' }])
    await copy.check(true, input)
  })

  test('Corrida de nome e sucesso falso ' + (two ? 'entre volumes' : 'no mesmo volume'), async t => {
    const native = child.spawn
    let mode, calls = 0
    t.mock.method(child, 'spawn', (executable, args, options) => {
      if (executable !== '/usr/bin/mv' || args.at(-1) !== '/proc/self/fd/4/origem') return native(executable, args, options)
      calls++
      // O processo concorrente cria um arquivo exclusivo depois da checagem JS
      // e antes da chamada ao GNU mv. No caso de sucesso falso o ator sai com 0.
      const actor = ['-e', "require('node:fs').writeFileSync('/proc/self/fd/4/origem', process.argv[1], {flag:'wx'})", stranger]
      if (mode === 'sucesso falso') return native(process.execPath, actor, options)
      if (mode === 'pulou') return native(process.execPath, ['-e', 'process.exit(0)'], options)
      assert.equal(child.spawnSync(process.execPath, actor, options).status, 0)
      return native(executable, args, options)
    })
    for (mode of ['concorrência', 'sucesso falso', 'pulou']) for (const kind of ['move', 'copy']) {
      const f = await setup(t, two)
      if (!f) return
      const previous = calls
      const result = await f.fs.run(transfer(kind))
      assert.equal(calls, previous + 1)
      assert.ok(result.failures.length, kind + ' ' + mode)
      assert.deepEqual(result.changes, [])
      await f.check(true, mode === 'pulou' ? undefined : stranger)
    }
  })
}

test('Divergência no destino antes de remover origem entre volumes', async t => {
  const f = await setup(t, true, { fault: async stage => {
    if (stage === 'beforeRemove') writeFileSync(f.target, stranger)
  } })
  if (!f) return
  const report = await f.fs.run(transfer('move'))
  assert.ok(report.failures.length)
  assert.deepEqual(report.changes, [])
  await f.check(true, stranger)
})

test('Sem GNU mv compatível, recusar publicação antes de alterar o disco', async t => {
  const native = child.spawn
  let publications = 0
  const intercepted = t.mock.method(child, 'spawn', (executable, args, options) => {
    if (executable !== '/usr/bin/mv') return native(executable, args, options)
    if (!args.includes('--version')) publications++
    return native(process.execPath, ['-e', 'process.exit(2)'], options)
  })
  try {
    const f = await setup(t)
    assert.equal((await publicationSupport(true)).available, false)
    for (const op of [transfer('copy'), transfer('move'), { kind: 'rename', paths: ['origem'], names: ['novo'] }]) {
      const report = await f.fs.run(op)
      assert.match(report.failures[0].error, /GNU mv/)
      assert.deepEqual(report.changes, [])
      await f.check(true)
    }
    assert.equal(publications, 0)
  } finally {
    intercepted.mock.restore()
    await publicationSupport(true)
  }
})

test('Diário prepara uma troca simultânea e identifica o resultado se a confirmação não persistir', async t => {
  for (const failed of ['prepare', 'commit']) {
    const f = await fixture(t, { a: '1', b: '2' })
    const events = []
    const fs = new FileOperations(f.root, {
      journal: f.profile, active: () => true, progress() {}, conflict: assert.fail, trash: assert.fail,
      async persist(phase, id, changes, ids) {
        const onDisk = phase === 'prepare' ? f.initial : transition(f.initial, { move: { a: 'b', b: 'a' } })
        await f.check(onDisk, phase)
        events.push({ phase, id, changes, ids })
        if (phase === failed) throw Object.assign(Error('quota'), { code: 'ENOSPC' })
      },
    })
    const report = await fs.run({ kind: 'rename', paths: ['a', 'b'], names: ['b', 'a'] })
    assert.deepEqual(events[0].changes, [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }])
    assert.equal(new Set(events[0].ids).size, 2)
    if (failed === 'prepare') {
      assert.ok(report.failures.length)
      assert.deepEqual(report.changes, [])
      await f.check(f.initial)
    } else {
      assert.equal(events.length, 2)
      assert.equal(events[1].id, events[0].id)
      assert.deepEqual(report.journalIds, [events[0].id])
      assert.match(report.message, /pendentes/)
      await f.check(transition(f.initial, { move: { a: 'b', b: 'a' } }))
    }
  }
})

test('Falha após preservar a versão anterior restaura nome, bytes e diário sem inversão residual', async t => {
  const { referenceJournal } = require('../dist-electron/electron/reference-journal.js')
  const f = await fixture(t, { origem: input, Alvo: tree, 'Alvo/origem': stranger })
  const references = referenceJournal(f.root, f.profile, identity(await inspect(f.root)))
  let prepared = 0
  const fs = new FileOperations(f.root, {
    journal: f.profile, active: () => true, progress() {}, conflict: async () => ({ action: 'replace' }),
    trash: assert.fail,
    async persist(phase, id, changes, ids) {
      if (phase === 'prepare' && ++prepared === 2) throw Object.assign(Error('quota'), { code: 'ENOSPC' })
      await references.persist(phase, id, changes, ids)
    },
  })
  const report = await fs.run(transfer('copy'))
  assert.equal(prepared, 2)
  assert.deepEqual(report.changes, [])
  assert.equal(report.failures.length, 1)
  assert.deepEqual(report.journalIds ?? [], [])
  const recovered = await references.recover()
  assert.deepEqual(recovered.batches, [])
  await f.check(f.initial, 'Backup revertido integralmente')
})

test('Troca de ancestral externo antes da leitura não autoriza importar o novo arquivo', async t => {
  const { rename, symlink, writeFile } = require('node:fs/promises')
  for (const link of [true, false]) {
    const f = await fixture(t, { Alvo: tree }, { pasta: tree, 'pasta/seleção': input, fora: tree, 'fora/seleção': stranger })
    const chosen = join(f.outside, 'pasta')
    const other = join(f.outside, 'fora')
    let intercepted = false
    const fs = new FileOperations(f.root, {
      journal: f.profile, active: () => true, progress() {}, trash: assert.fail, conflict: assert.fail,
      async fault(stage) {
        if (stage !== 'beforeRead') return
        intercepted = true
        await rename(chosen, join(f.outside, 'anterior'))
        if (link) await symlink(other, chosen)
        else {
          await mkdir(chosen)
          await writeFile(join(chosen, 'seleção'), stranger)
        }
      },
    })
    const report = await fs.run({ kind: 'import', paths: [], destination: 'Alvo' }, [chosen])
    assert.ok(intercepted)
    assert.equal(report.failures.length, 1)
    assert.deepEqual(report.changes, [])
    assert.deepEqual(await manifest(f.root), f.initial)
    const expected = transition(f.controls, { move: { pasta: 'anterior' } })
    if (link) expected.set('pasta', { type: 'link', target: other })
    else {
      expected.set('pasta', f.controls.get('pasta'))
      expected.set('pasta/seleção', file(stranger))
    }
    assert.deepEqual(await manifest(f.outside), expected)
  }
})

test('Publicação ambígua mantém a intenção em falha de fsync, reocupação da origem ou revogação', async t => {
  const { referenceJournal } = require('../dist-electron/electron/reference-journal.js')
  const { open } = require('node:fs/promises')
  for (const mode of ['fsync', 'reocupação', 'revogação']) {
    const f = await fixture(t, { origem: input, Alvo: tree })
    const rootId = identity(await inspect(f.root))
    const records = referenceJournal(f.root, f.profile, rootId)
    let active = true, intercepted = false
    const engine = new FileOperations(f.root, {
      journal: f.profile, active: () => active, progress() {}, conflict: assert.fail, trash: assert.fail,
      persist: records.persist,
    })
    const dir = await open(f.root, 'r')
    const prototype = Object.getPrototypeOf(dir)
    await dir.close()
    const sync = prototype.sync
    const native = child.spawn
    const syncMock = t.mock.method(prototype, 'sync', async function () {
      if (mode === 'fsync' && !intercepted && (await this.stat()).isDirectory()) {
        intercepted = true
        throw Object.assign(Error('fsync simulado'), { code: 'EIO' })
      }
      return sync.call(this)
    })
    const spawnMock = t.mock.method(child, 'spawn', (executable, args, options) => {
      const process = native(executable, args, options)
      if (mode !== 'fsync' && executable === '/usr/bin/mv' && args.at(-1) === '/proc/self/fd/4/origem') {
        process.once('exit', code => {
          if (code !== 0) return
          intercepted = true
          if (mode === 'revogação') active = false
          else writeFileSync(join(f.root, 'origem'), stranger, { flag: 'wx' })
        })
      }
      return process
    })
    const report = await engine.run(transfer('move')).finally(() => {
      spawnMock.mock.restore()
      syncMock.mock.restore()
    })
    assert.ok(intercepted, mode)
    assert.ok(report.failures.length || report.cancelled)
    assert.ok(report.message?.includes('Alvo/origem'), mode + ' deve orientar a conferência do destino')
    assert.deepEqual(report.journalIds ?? [], [])
    const pending = await referenceJournal(f.root, f.profile, rootId).recover()
    assert.equal(pending.batches.length, 1, mode)
    assert.equal(pending.batches[0].changes[0].to, 'Alvo/origem')
    await f.check(transition(f.initial, { move: { origem: 'Alvo/origem' },
      add: mode === 'reocupação' ? { origem: stranger } : {} }), mode)
  }
})
