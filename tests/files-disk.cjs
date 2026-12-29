const assert = require('node:assert/strict')
const { fork } = require('node:child_process')
const { once } = require('node:events')
const { lstat, mkdir, readFile, rename, rmdir, symlink, truncate, unlink, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { test } = require('node:test')
const { FileOperations } = require('../dist-electron/electron/file-operations.js')
const { tree, file, manifest, fixture, transition } = require('./files-model.cjs')

const undo = { kind: 'undo', paths: [] }, redo = { kind: 'redo', paths: [] }
const transfer = (kind, paths, destination = 'Reações') => ({ kind, paths, destination })
const move = (...paths) => transfer('move', paths)
const copy = (...paths) => transfer('copy', paths)
const answer = action => async () => ({ action })
const ioError = code => Object.assign(new Error(code), { code })
const content = Buffer.alloc(2 * 1024 * 1024 + 97, 0x3a)
const simple = { foto: content, Reações: tree }
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
const sample = {
  Memes: tree, 'Memes/a': tree, 'Memes/a/b': tree, 'Memes/a/b/vazia': tree,
  'Memes/a/b/final.gif': gif, 'Memes/a/b/zero': '', 'Memes/.nota': 'privado',
  ['Memes/' + 'á'.repeat(114) + '.txt']: 'extenso', 'Memes/chuva ☔.tar.gz': 'chuva',
  'Memes2': tree, 'Memes2/1.gif': gif,
  '1.gif': gif, '2.gif': gif, '3.gif': gif, Reações: tree,
  'outra pasta': tree, 'outra pasta/a': '123', 'outra pasta/b': '132',
}

function engine(f, options) {
  return new FileOperations(f.root, {
    journal: f.profile,
    active: () => true, progress: () => {}, conflict: answer('cancel'),
    trash: async () => { throw ioError('ENOSYS') }, ...options,
  })
}

function success(report) {
  assert.deepEqual(report.failures, [])
  assert.deepEqual(report.skipped, [])
  assert.equal(report.cancelled, false)
  return report.changes
}

async function refused(operation) {
  let result
  try { result = await operation } catch (error) {
    assert.ok(error instanceof Error && !(error instanceof TypeError), String(error))
    return
  }
  assert.ok(result.failures.length || result.cancelled, JSON.stringify(result))
  assert.deepEqual(result.changes, [])
}

async function cycle(f, fs, op, next, external) {
  const changes = success(await fs.run(op, external))
  assert.ok(changes.length)
  await f.check(next)
  success(await fs.run(undo))
  await f.check(f.initial)
  success(await fs.run(redo))
  await f.check(next)
  return changes
}

test('Mover, desfazer e refazer o lote misto com subárvore profunda e origem repetida', async t => {
  const f = await fixture(t, sample)
  const roots = ['1.gif', '2.gif', '3.gif', 'Memes', 'outra pasta/b']
  const expected = Object.fromEntries(roots.map(path => [path, 'Reações/' + path.split('/').at(-1)]))
  const op = move('Memes/a/b', ...roots, 'Memes/a', '1.gif')
  const changes = await cycle(f, engine(f), op, transition(f.initial, { move: expected }))
  assert.deepEqual(changes, changes.map(({ from, to }) => ({ from, to })))
  assert.deepEqual(Object.fromEntries(changes.map(({ from, to }) => [from, to])), expected)
})

test('Copiar, duplicar, totalizar diretórios e ignorar mover para a pasta atual', async t => {
  const f = await fixture(t, sample)
  const fs = engine(f)
  const report = await fs.run({ kind: 'size', paths: ['Memes', 'outra pasta'] })
  success(report)
  assert.equal(report.sizes.Memes, gif.length + 7 + 7 + 5)
  assert.equal(report.sizes['outra pasta'], 6)
  const noop = await fs.run(transfer('move', ['Memes', '1.gif'], ''))
  assert.deepEqual(noop.changes, [])
  assert.deepEqual(noop.failures, [])
  await f.check(f.initial)
  await cycle(f, fs, copy('Memes', 'Memes/a', '2.gif'),
    transition(f.initial, { copy: { Memes: 'Reações/Memes', '2.gif': 'Reações/2.gif' } }))
  success(await fs.run(undo))
  const duplicate = { kind: 'duplicate', paths: ['1.gif', 'Memes'] }
  const after = transition(f.initial, { copy: { '1.gif': '1 (1).gif', Memes: 'Memes (1)' } })
  await cycle(f, fs, duplicate, after)
  success(await fs.run(duplicate))
  await f.check(transition(after, { copy: { '1.gif': '1 (2).gif', Memes: 'Memes (2)' } }))
})

test('Renomeação em lote prevê colisão, troca nomes de arquivos, altera somente a caixa de pasta', async t => {
  const f = await fixture(t, sample)
  const fs = engine(f)
  const op = { kind: 'rename', paths: ['outra pasta/a', 'outra pasta/b', 'Memes'] }
  await refused(fs.run({ ...op, names: ['c', 'c', 'novos'] }))
  await f.check(f.initial)
  await cycle(f, fs, { ...op, names: ['b', 'a', 'memes'] },
    transition(f.initial, { move: { 'outra pasta/a': 'outra pasta/b', 'outra pasta/b': 'outra pasta/a', Memes: 'memes' } }))
})

test('Validação da raiz, nomes ambíguos, ciclos, links internos, externos e operação desconhecida', async t => {
  const f = await fixture(t, sample)
  const fs = engine(f)
  const target = join(f.outside, 'Origem')
  for (const path of ['link', 'Memes/a/link']) {
    await symlink(target, join(f.root, path))
    f.initial.set(path, { type: 'link', target })
  }
  const refusedOps = [
    ...['', '..', '.', '../externa/Origem', '/absoluto', './/1.gif', 'Memes//a', 'Memes/../1.gif',
      'Memes\\a', '1.gif\0', 'link/item.txt', 'link', 'Memes'].map(path => move(path)),
    { kind: 'trash', paths: [''] }, { kind: 'rename', paths: [''], names: ['fora'] },
    { kind: 'mkdir', destination: '', paths: [], names: ['../fora'] }, { kind: 'execute', paths: ['1.gif'] },
    transfer('move', ['outra pasta'], 'outra pasta'), transfer('copy', ['Memes'], 'Memes/a/b'),
    transfer('copy', ['1.gif'], 'link'), transfer('copy', ['1.gif'], '../externa/Origem'),
  ]
  for (const op of refusedOps) {
    await refused(fs.run(op))
    await f.check(f.initial, JSON.stringify(op))
  }
})

test('Importar copia somente origens externas autorizadas e recusa descendente simbólico', async t => {
  const f = await fixture(t, sample)
  const fs = engine(f)
  const origin = join(f.outside, 'Origem')
  const op = transfer('import', [])
  await cycle(f, fs, op, transition(f.initial, { add: { 'Reações/Origem': tree, 'Reações/Origem/item.txt': 'controle externo' } }), [origin])
  success(await fs.run(undo))
  await symlink(f.root, join(origin, 'link'))
  f.controls.set('Origem/link', { type: 'link', target: f.root })
  await refused(fs.run(op, [origin]))
  await f.check(f.initial)
  await refused(fs.run(transfer('copy', [origin])))
  await f.check(f.initial)
})

test('Mesclar pastas recursivamente preserva filhos distintos e restringe aplicar aos restantes', async t => {
  const f = await fixture(t, {
    A: tree, 'A/filhos': tree, 'A/filhos/x': 'novo', 'A/filhos/y': 'novo 2', 'A/filhos/z': 'novo 3',
    'A/novo': 'N', 'A/tipo': 'F', Reações: tree, 'Reações/A': tree, 'Reações/A/filhos': tree,
    'Reações/A/filhos/x': 'antigo', 'Reações/A/filhos/y': 'anterior', 'Reações/A/tipo': tree, 'Reações/A/outro': 'O',
  })
  const prompts = []
  const fs = engine(f, { conflict: async c => {
    prompts.push(c.kind)
    return { action: c.kind === 'directory' ? 'merge' : c.kind === 'file' ? 'both' : 'skip', remaining: true }
  } })
  const expected = transition(f.initial, { copy: {
    'A/filhos/x': 'Reações/A/filhos/x (1)', 'A/filhos/y': 'Reações/A/filhos/y (1)', 'A/filhos/z': 'Reações/A/filhos/z',
    'A/novo': 'Reações/A/novo',
  } })
  const report = await fs.run(copy('A'))
  assert.equal(report.skipped.length, 1)
  assert.deepEqual(report.failures, [])
  assert.deepEqual(prompts.sort(), ['directory', 'file', 'mixed'])
  await f.check(expected)
  success(await fs.run(undo))
  await f.check(f.initial)
  await fs.run(copy('A'))
  assert.equal(prompts.length, 6)
  await f.check(expected)
})

test('Pastas homônimas aceitam manter ambas, pular e cancelar sem afetar o destino', async t => {
  const f = await fixture(t, { A: tree, 'A/x': 'x', Reações: tree, 'Reações/A': tree, 'Reações/A/y': 'y' })
  for (const action of ['skip', 'cancel']) {
    const report = await engine(f, { conflict: answer(action) }).run(move('A'))
    assert.deepEqual(report.changes, [])
    if (action === 'skip') assert.equal(report.skipped.length, 1)
    else assert.equal(report.cancelled, true)
    await f.check(f.initial)
  }
  await cycle(f, engine(f, { conflict: answer('both') }), move('A'), transition(f.initial, { move: { A: 'Reações/A (1)' } }))
})

const collision = { a: 'novo', Reações: tree, 'Reações/a': 'anterior' }
test('Substituição só de arquivo, após decisão, mantém bytes anteriores para desfazer', async t => {
  const f = await fixture(t, collision)
  const prompts = []
  const fs = engine(f, { conflict: async c => { prompts.push(c); return { action: 'replace' } } })
  const report = await fs.run(copy('a'))
  success(report)
  assert.deepEqual(prompts.map(c => c.kind), ['file'])
  const next = transition(f.initial, { copy: { a: 'Reações/a' } })
  const backups = [...(await manifest(f.root)).keys()].filter(key => /^Reações\/\.sapodesk-[\da-f-]{36}\.backup$/.test(key))
  assert.equal(backups.length, 1)
  next.set(backups[0], file('anterior'))
  assert.deepEqual(report.changes, [{ from: 'Reações/a', to: backups[0] }, { to: 'Reações/a' }])
  await f.check(next)
  const copied = await lstat(join(f.root, 'Reações/a'), { bigint: true })
  const historyId = [copied.dev, copied.ino, copied.birthtimeNs].join('/')
  const reversed = success(await fs.run(undo))
  assert.deepEqual(reversed, [{ from: 'Reações/a', historyId }, { from: backups[0], to: 'Reações/a' }])
  await f.check(f.initial)
  assert.deepEqual(success(await fs.run(redo)), [report.changes[0], { to: 'Reações/a', historyId }])
  await f.check(next)
})

test('Movimentos homônimos no lote preservam o primeiro destino e permitem desfazer', async t => {
  const f = await fixture(t, { A: tree, B: tree, 'A/x': 'A', 'B/x': 'B', Reações: tree })
  const fs = engine(f, { conflict: answer('replace') })
  const report = await fs.run(move('A/x', 'B/x'))
  assert.deepEqual(report.changes, [{ from: 'A/x', to: 'Reações/x' }])
  assert.deepEqual(report.failures.map(item => item.path), ['B/x'])
  await f.check(transition(f.initial, { move: { 'A/x': 'Reações/x' } }))
  success(await fs.run(undo))
  await f.check(f.initial)
})

test('Conflito misto recusa confirmação de substituição incompatível', async t => {
  const f = await fixture(t, { ...collision, a: tree, 'a/filho': 'X' })
  const report = await engine(f, { conflict: answer('replace') }).run(move('a'))
  assert.deepEqual(report.changes, [])
  assert.ok(report.failures.length || report.skipped.length || report.cancelled)
  await f.check(f.initial)
})

test('Alvo alterado durante confirmação e autorização revogada recusam a operação', async t => {
  for (const effect of ['alterado', 'substituído', 'removido', 'desativado']) {
    const f = await fixture(t, collision)
    let active = true, called = false
    const fs = engine(f, { active: () => active, conflict: async () => {
      called = true
      const path = join(f.root, 'Reações/a')
      if (effect === 'desativado') active = false
      if (effect === 'removido' || effect === 'substituído') {
        await unlink(path)
        f.initial.delete('Reações/a')
      }
      if (effect === 'alterado' || effect === 'substituído') {
        const data = effect === 'alterado' ? 'terceiro' : 'anterior'
        await writeFile(path, data)
        f.initial.set('Reações/a', file(data))
      }
      return { action: 'replace' }
    } })
    await refused(fs.run(move('a')))
    assert.ok(called, effect)
    await f.check(f.initial, effect)
  }
})

test('Sem escrita externa ao trocar ancestral por link, recriar pasta, apagar destino ou concorrer pelo nome', async t => {
  for (const effect of ['link', 'recriado', 'removido', 'nome', 'revogado']) {
    const f = await fixture(t, { a: 'seguro', pai: tree, 'pai/alvo': tree })
    let active = true, called = false
    const fs = engine(f, { active: () => active, fault: async stage => {
      if (stage !== 'beforeCommit' || called) return
      called = true
      const parent = join(f.root, 'pai')
      if (effect === 'link') {
        await rename(parent, join(f.root, 'guardado'))
        await symlink(f.outside, parent)
        f.initial = transition(f.initial, { move: { pai: 'guardado' } })
        f.initial.set('pai', { type: 'link', target: f.outside })
      }
      if (effect === 'removido' || effect === 'recriado') {
        await rmdir(join(parent, 'alvo'))
        if (effect === 'recriado') await mkdir(join(parent, 'alvo'))
        else f.initial.delete('pai/alvo')
      }
      if (effect === 'nome') {
        await writeFile(join(parent, 'alvo/a'), 'concorrente')
        f.initial.set('pai/alvo/a', file('concorrente'))
      }
      if (effect === 'revogado') active = false
    } })
    await refused(fs.run(transfer('move', ['a'], 'pai/alvo')))
    assert.ok(called, effect)
    await f.check(f.initial, effect)
  }
})

test('Lixeira controlada recebe a árvore intacta. Se indisponível, a origem permanece', async t => {
  const f = await fixture(t, sample)
  const op = { kind: 'trash', paths: ['Memes', 'Memes/a'] }
  await refused(engine(f).run(op))
  await f.check(f.initial)
  const bin = join(f.base, 'lixeira-simulada')
  const calls = []
  const fs = engine(f, { trash: async path => {
    calls.push(path)
    if (path !== join(f.root, 'Memes')) throw Error('Origem inesperada')
    await rename(path, bin)
  } })
  success(await fs.run(op))
  assert.deepEqual(calls, [join(f.root, 'Memes')])
  const remaining = transition(f.initial, { remove: ['Memes'] })
  await f.check(remaining)
  const saved = new Map([...f.initial].filter(([name]) => name.startsWith('Memes/')).map(([name, value]) => [name.slice(6), value]))
  assert.deepEqual(await manifest(bin), saved)
  await fs.run(undo).catch(() => {})
  await f.check(remaining)
  assert.deepEqual(await manifest(bin), saved)
})

test('Desfazer recusa apagar arquivo editado, identidade trocada e pasta preenchida', async t => {
  for (const effect of ['editado', 'trocado', 'preenchido']) {
    const f = await fixture(t, { a: 'primeiro', Reações: tree })
    const fs = engine(f)
    if (effect === 'preenchido') {
      success(await fs.run({ kind: 'mkdir', paths: [], names: ['nova'], destination: '' }))
      await writeFile(join(f.root, 'nova/novo'), 'novo')
    } else {
      success(await fs.run(copy('a')))
      const path = join(f.root, 'Reações/a')
      if (effect === 'trocado') await rename(path, join(f.root, 'salvo'))
      await writeFile(path, effect === 'trocado' ? 'primeiro' : 'terceiro')
    }
    const before = await manifest(f.root)
    await refused(fs.run(undo))
    await f.check(before)
  }
})

test('EXDEV simulado, cópia verificada antes de remover a origem', async t => {
  const f = await fixture(t, { ...simple, 'arquivo de controle': 'existe' })
  const trace = []
  const fs = engine(f, { fault: async stage => {
    trace.push(stage)
    if (stage === 'beforeMove') throw ioError('EXDEV')
    if (stage === 'beforeRemove') {
      assert.deepEqual(await readFile(join(f.root, 'Reações/foto')), content)
      assert.deepEqual(await readFile(join(f.root, 'foto')), content)
    }
  } })
  success(await fs.run(move('foto')))
  for (const stage of ['beforeMove', 'chunk', 'verify', 'beforeRemove']) assert.ok(trace.includes(stage), stage)
  assert.ok(trace.indexOf('verify') < trace.indexOf('beforeRemove'))
  await f.check(transition(f.initial, { move: { foto: 'Reações/foto' } }))
})

test('Falhas injetadas de leitura, gravação, quota, persistência, integridade e mudança da origem', async t => {
  const cases = [
    ['beforeRead', 'EACCES'], ['beforeWrite', 'ENOSPC'], ['beforePersist', 'ENOSPC'],
    ['chunk', 'EIO'], ['chunk', 'ENOSPC'], ['verify', 'truncado'], ['verify', 'divergente'], ['chunk', 'origem mudou'],
  ]
  for (const [fault, code] of cases) {
    const f = await fixture(t, simple)
    let called = false
    const fs = engine(f, { fault: async (stage, path) => {
      if (stage === 'beforeMove') throw ioError('EXDEV')
      if (stage !== fault || called) return
      called = true
      if (code === 'truncado') return truncate(path, content.length - 1)
      if (code === 'divergente') return writeFile(path, Buffer.alloc(content.length, 7))
      if (code === 'origem mudou') {
        await writeFile(join(f.root, 'foto'), 'edição externa')
        f.initial.set('foto', file('edição externa'))
        return
      }
      throw ioError(code)
    } })
    await refused(fs.run(move('foto')))
    assert.ok(called, [fault, code].join(' '))
    await f.check(f.initial, [fault, code].join(' '))
  }
})

test('Falha ao remover origem após EXDEV preserva ambas as cópias e relata resultado parcial', async t => {
  const f = await fixture(t, simple)
  let called = false
  const fs = engine(f, { fault: async stage => {
    if (stage === 'beforeMove') throw ioError('EXDEV')
    if (stage === 'beforeRemove') { called = true; throw ioError('EACCES') }
  } })
  const report = await fs.run(move('foto'))
  assert.ok(called)
  assert.equal(report.failures.length, 1)
  assert.deepEqual(report.changes, [{ to: 'Reações/foto' }])
  await f.check(transition(f.initial, { copy: { foto: 'Reações/foto' } }))
})

test('Só repetir a falha mantém resultados publicados e não duplica os demais', async t => {
  const f = await fixture(t, { a: 'A', b: 'B', c: 'C', Reações: tree })
  let once = true
  const fs = engine(f, { fault: async (stage, path) => {
    if (once && stage === 'beforeWrite' && path === join(f.root, 'b')) {
      once = false
      throw ioError('ENOSPC')
    }
  } })
  const report = await fs.run(copy('a', 'b', 'c'))
  assert.deepEqual(report.failures.map(item => item.path), ['b'])
  assert.deepEqual(report.changes, [{ to: 'Reações/a' }, { to: 'Reações/c' }])
  const partial = transition(f.initial, { copy: { a: 'Reações/a', c: 'Reações/c' } })
  await f.check(partial)
  const retry = success(await fs.run(copy(...report.failures.map(item => item.path))))
  assert.deepEqual(retry, [{ to: 'Reações/b' }])
  await f.check(transition(partial, { copy: { b: 'Reações/b' } }))
  success(await fs.run(undo))
  await f.check(partial)
  success(await fs.run(undo))
  await f.check(f.initial)
})

test('Cancelamento antes de escrever, no meio de pasta e após publicar o primeiro arquivo', async t => {
  for (const when of ['beforeWrite', 'chunk', 'first']) {
    const f = await fixture(t, { a: 'A', pasta: tree, 'pasta/foto': content, Reações: tree })
    const fs = engine(f, {
      fault: async stage => { if (stage === when) fs.cancel() },
      progress: state => { if (when === 'first' && state.total === 2 && state.completed === 1) fs.cancel() },
    })
    const report = await fs.run(when === 'first' ? copy('a', 'pasta') : copy('pasta'))
    assert.equal(report.cancelled, true, when)
    assert.deepEqual(report.changes, when === 'first' ? [{ to: 'Reações/a' }] : [])
    const partial = when === 'first' ? transition(f.initial, { copy: { a: 'Reações/a' } }) : f.initial
    await f.check(partial, when)
    if (when === 'first') {
      success(await fs.run(undo))
      await f.check(f.initial)
    }
  }
})

test('Interrupção no primeiro bloco, retomada em perfil isolado e preservação de temporário alheio', async t => {
  const foreign = 'Reações/.sapodesk-12345678-1234-1234-1234-123456789abc.part'
  const f = await fixture(t, { ...simple, [foreign]: 'de outro aplicativo' })
  const child = fork(require.resolve('./files-model.cjs'), [], {
    execArgv: [], env: { HOME: f.profile, TMPDIR: f.profile },
  })
  const exited = once(child, 'exit')
  try {
    child.send({ root: f.root, profile: f.profile })
    const [message] = await Promise.race([once(child, 'message', { signal: AbortSignal.timeout(15000) }), exited])
    assert.equal(message, 'gravando')
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  const interrupted = await manifest(f.root)
  const extras = [...interrupted.keys()].filter(key => !f.initial.has(key))
  assert.equal(extras.length, 1)
  const [part] = extras
  assert.match(part, /^Reações\/\.sapodesk-[\da-f-]{36}\.part$/)
  assert.ok(interrupted.get(part).size > 0 && interrupted.get(part).size < content.length)
  const expected = new Map(f.initial)
  expected.set(part, file(content.subarray(0, interrupted.get(part).size)))
  await f.check(expected)
  const recovered = await engine(f).run(copy('foto'))
  success(recovered)
  assert.ok(recovered.message?.includes(part), recovered.message)
  assert.ok(!recovered.message.includes(foreign))
  await f.check(transition(expected, { copy: { foto: 'Reações/foto' } }))
})

test('Copiar e trocar nomes permite dois desfazeres e dois refazeres com novas identidades', async t => {
  const f = await fixture(t, { sub: tree, 'sub/a': 'A', 'sub/b': 'B' })
  const fs = engine(f)
  const copied = transition(f.initial, { copy: { 'sub/a': 'a', 'sub/b': 'b' } })
  const swapped = transition(copied, { move: { a: 'b', b: 'a' } })
  for (const [op, expected] of [
    [transfer('copy', ['sub/a', 'sub/b'], ''), copied],
    [{ kind: 'rename', paths: ['a', 'b'], names: ['b', 'a'] }, swapped],
    [undo, copied], [undo, f.initial], [redo, copied], [redo, swapped],
  ]) {
    success(await fs.run(op))
    await f.check(expected)
  }
})

test('Mover mesclando diretórios recria antecessores vazios no desfazer', async t => {
  const f = await fixture(t, { A: tree, 'A/B': tree, 'A/B/x': 'novo', 'A/vazia': tree,
    Reações: tree, 'Reações/A': tree, 'Reações/A/B': tree, 'Reações/A/B/y': 'existente' })
  const fs = engine(f, { conflict: answer('merge') })
  const expected = transition(f.initial, { move: { A: 'Reações/A' } })
  await cycle(f, fs, move('A'), expected)
})

test('Desfazer preserva a última cópia íntegra se a origem mudou ou desapareceu', async t => {
  for (const exists of [true, false]) {
    const f = await fixture(t, { a: 'A', Reações: tree })
    const fs = engine(f)
    success(await fs.run(copy('a')))
    if (exists) await writeFile(join(f.root, 'a'), 'B')
    else await unlink(join(f.root, 'a'))
    const expected = transition(f.initial, { copy: { a: 'Reações/a' }, remove: ['a'], add: exists ? { a: 'B' } : {} })
    await refused(fs.run(undo))
    await f.check(expected)
  }
})

test('Refazer importação não volta a ler a origem externa após o usuário revogar o acesso', async t => {
  const f = await fixture(t, { Reações: tree })
  const fs = engine(f)
  const path = join(f.outside, 'Origem/item.txt')
  success(await fs.run(transfer('import', []), [path]))
  const imported = transition(f.initial, { add: { 'Reações/item.txt': 'controle externo' } })
  await f.check(imported)
  success(await fs.run(undo))
  await unlink(path)
  f.controls.delete('Origem/item.txt')
  await f.check(f.initial)
  success(await fs.run(redo))
  await f.check(imported)
})

test('Cancelar troca de nomes em cada publicação não deixa etapas intermediárias', async t => {
  for (let interrupt = 1; interrupt <= 4; interrupt++) {
    const f = await fixture(t, { a: 'um', b: 'dois' })
    let commits = 0
    const fs = engine(f, { fault: async stage => {
      if (stage === 'beforeCommit' && ++commits === interrupt) fs.cancel()
    } })
    const report = await fs.run({ kind: 'rename', paths: ['a', 'b'], names: ['b', 'a'] })
    assert.equal(report.cancelled, true)
    assert.deepEqual(report.changes, [])
    await f.check(f.initial)
  }
})

test('Calcular tamanho interrompido identifica soma parcial e não altera o histórico', async t => {
  const f = await fixture(t, sample)
  const fs = engine(f, { progress: state => { if (state.bytes > 0) fs.cancel() } })
  const report = await fs.run({ kind: 'size', paths: ['Memes'] })
  assert.ok(report.cancelled)
  assert.match(report.message, /parcial/)
  assert.equal(report.sizes.Memes, undefined)
  await refused(fs.run(undo))
  await f.check(f.initial)
})

test('Uma alteração posterior à confirmação de substituição cancela a publicação', async t => {
  const f = await fixture(t, collision)
  const fs = engine(f, { conflict: answer('replace'), fault: async (stage, path) => {
    if (stage === 'beforeCommit') await writeFile(path, 'nova versão')
  } })
  await refused(fs.run(copy('a')))
  await f.check(transition(f.initial, { add: { 'Reações/a': 'nova versão' } }), 'Versão externa intacta')
})

test('Conflito no início do lote não autoriza mover arquivo trocado no fim da seleção', async t => {
  for (const merged of [false, true]) {
    const prefix = merged ? 'pasta/' : ''
    const f = await fixture(t, merged ? { pasta: tree, 'pasta/a': 'novo', 'pasta/b': 'antes',
      Reações: tree, 'Reações/pasta': tree, 'Reações/pasta/a': 'antigo' } : { ...collision, b: 'antes' })
    const fs = engine(f, { conflict: async info => {
      if (info.kind === 'directory') return { action: 'merge' }
      await rename(join(f.root, prefix + 'b'), join(f.root, 'antes'))
      await writeFile(join(f.root, prefix + 'b'), 'de outro programa')
      return { action: 'skip' }
    } })
    const result = await fs.run(merged ? move('pasta') : move('a', 'b'))
    assert.deepEqual(result.failures.map(failure => failure.path), [merged ? 'pasta' : 'b'])
    assert.deepEqual(result.changes, [])
    await f.check(transition(f.initial, { move: { [prefix + 'b']: 'antes' }, add: { [prefix + 'b']: 'de outro programa' } }),
      'Novo ocupante intacto')
  }
})

test('Versões da seleção e do destino expiram antes de mover, renomear ou criar pasta', async t => {
  const { diskVersion } = require('../dist-electron/electron/file-tree.js')
  const f = await fixture(t, { a: 'antes', Reações: tree })
  const fs = engine(f)
  const stamp = async name => diskVersion(await lstat(join(f.root, name), { bigint: true }))
  const versions = { a: await stamp('a') }
  const destinationVersion = await stamp('Reações')
  await writeFile(join(f.root, 'a'), 'atual')
  await writeFile(join(f.root, 'Reações/externo'), 'externo')
  const expected = transition(f.initial, { add: { a: 'atual', 'Reações/externo': 'externo' } })
  for (const op of [
    { ...move('a'), versions },
    { ...copy('a'), destinationVersion },
    { kind: 'rename', paths: ['a'], names: ['b'], versions },
    { kind: 'mkdir', destination: 'Reações', names: ['nova'], paths: [], destinationVersion },
  ]) {
    await refused(fs.run(op))
    await f.check(expected, op.kind)
  }
  success(await fs.run({ ...move('a'), versions: { a: await stamp('a') }, destinationVersion: await stamp('Reações') }))
  await f.check(transition(expected, { move: { a: 'Reações/a' } }))
})
