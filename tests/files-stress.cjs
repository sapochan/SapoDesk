// FILE_SEED=7 FILE_STEPS=31 node --test --test-isolation=none tests/files-stress.cjs reproduz um prefixo.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { FileOperations } = require('../dist-electron/electron/file-operations.js')
const { tree, fixture, transition } = require('./files-model.cjs')

function random(seed) {
  let state = seed
  return list => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return list[Math.floor((state / 2 ** 32) * list.length)]
  }
}
const base = path => path.split('/').at(-1)
const parent = path => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const child = (path, name) => path ? path + '/' + name : name
const bad = { kind: 'move', paths: ['../externa/Origem/item.txt'], destination: '' }

function propose(model, pick, step, canUndo, canRedo) {
  const files = [], dirs = []
  for (const [path, item] of model) (item.type === 'file' ? files : dirs).push(path)
  const possibilities = ['move', 'move', 'rename', 'mkdir', 'invalid', 'cycle', 'noop', 'copy']
  if (canUndo) possibilities.push('undo', 'undo', 'undo')
  if (canRedo) possibilities.push('redo', 'redo', 'redo', 'redo', 'redo')
  const kind = pick(possibilities)
  const destination = pick(['', ...dirs])
  const path = pick([...files, ...dirs])
  const fresh = 'nº ' + step
  switch (kind) {
    case 'undo': case 'redo': return { op: { kind, paths: [] } }
    case 'mkdir': return {
      op: { kind, paths: [], destination, names: [fresh] },
      expected: transition(model, { add: { [child(destination, fresh)]: tree } }),
    }
    case 'cycle': {
      const dir = pick(dirs)
      return { op: { kind: 'move', paths: [dir], destination: dir }, invalid: true }
    }
    case 'noop': return { op: { kind: 'move', paths: [path], destination: parent(path) }, noop: true }
    case 'rename': return {
      op: { kind, paths: [path], names: [fresh] },
      expected: transition(model, { move: { [path]: child(parent(path), fresh) } }),
    }
    case 'move': case 'copy': {
      // Só destinos livres. O contrato interativo de conflitos é testado na integração.
      const candidates = (kind === 'copy' ? files : [...files, ...dirs]).filter(from =>
        !model.has(child(destination, base(from))) && destination !== from && !destination.startsWith(from + '/'))
      if (!candidates.length) break
      const from = pick(candidates)
      return {
        op: { kind, paths: [from], destination },
        expected: transition(model, { [kind]: { [from]: child(destination, base(from)) } }),
      }
    }
  }
  return { op: bad, invalid: true }
}

const seeds = process.env.FILE_SEED ? [Number(process.env.FILE_SEED)] : Array.from({ length: 40 }, (_, i) => i + 1)
const steps = Number(process.env.FILE_STEPS || 50)
test('Modelo de referência por sementes fixas com manifestos de disco a cada ação', async t => {
  assert.ok(seeds.every(seed => Number.isSafeInteger(seed) && seed > 0))
  assert.ok(Number.isSafeInteger(steps) && steps >= 1 && steps <= 50)
  const counts = {}
  for (const seed of seeds) {
    const pick = random(seed)
    const f = await fixture(t, {
      á: tree, 'á/sub': tree, 'á/sub/vazia': tree, 'á/sub/📎.gif': '123', 'á/.controle': '',
      b: tree, 'b/z.txt': '321', 'c d': tree, 'c d/s.tar.gz': '123', 'foto2.gif': 'abc',
    })
    let cancel = false
    const fs = new FileOperations(f.root, {
      fault: async stage => { if (cancel && stage === 'beforeCommit') fs.cancel() },
      journal: f.profile, active: () => true, progress: () => {},
      trash: async () => { throw Error('Lixeira não requisitada') }, conflict: async () => ({ action: 'cancel' }),
    })
    const undo = [], redo = [], history = []
    let current = f.initial
    for (let step = 1; step <= steps; step++) {
      cancel = seed > 20 && step % 11 === 0
      const { op, expected, invalid, noop } = cancel
        ? { op: { kind: 'mkdir', paths: [], names: ['cancelar'], destination: '' } }
        : propose(current, pick, step, undo.length > 0, redo.length > 0)
      history.push(op)
      const key = cancel ? 'cancelada' : invalid ? 'inválida' : noop ? 'sem efeito' : op.kind
      counts[key] = (counts[key] || 0) + 1
      try {
        const report = await fs.run(op).catch(error => {
          if (!invalid || error instanceof TypeError) throw error
          return { failures: [error], changes: [] }
        })
        if (cancel) {
          assert.equal(report.cancelled, true)
          assert.deepEqual(report.changes, [])
          assert.deepEqual(report.failures, [])
        } else if (invalid) {
          assert.ok(report.failures.length > 0)
          assert.deepEqual(report.changes, [])
        } else {
          assert.deepEqual(report.failures, [])
          assert.deepEqual(report.skipped, [])
          assert.equal(report.cancelled, false)
          if (noop) assert.deepEqual(report.changes, [])
          else {
            assert.ok(report.changes.length)
            if (op.kind === 'undo') { redo.push(current); current = undo.pop() }
            else if (op.kind === 'redo') { undo.push(current); current = redo.pop() }
            else { undo.push(current); current = expected; redo.length = 0 }
          }
        }
        await f.check(current)
      } catch (error) {
        throw new Error('Primeiro prefixo divergente: FILE_SEED=' + seed + ' FILE_STEPS=' + step +
          ' node --test --test-isolation=none tests/files-stress.cjs\n' + JSON.stringify(history), { cause: error })
      }
    }
  }
  t.diagnostic(JSON.stringify({ seeds, steps, actions: seeds.length * steps, counts }))
})
