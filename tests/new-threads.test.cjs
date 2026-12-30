const test = require('node:test')
const assert = require('node:assert/strict')
const { NewThreads } = require('../dist-electron/shared/new-threads')
const { parseCatalog } = require('../dist-electron/electron/vichan')

const minute = 60_000
const item = (id, timestamp = Date.now()) => ({ id, op: { id, timestamp } })
function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 })
  let writes = 0
  const visited = {}
  const store = {
    values: {},
    save(key, history) { this.values[key] = history; writes++ },
  }
  function restart() {
    store.values = JSON.parse(JSON.stringify(store.values))
    const tracker = new NewThreads(store, visited)
    tracker.configure(30)
    return tracker
  }
  return { tracker: restart(), restart, visited, writes: () => writes, tick: ms => t.mock.timers.tick(ms) }
}

test('primeira sincronização por board, bump, reordenação e 180 entradas antigas na /b/', t => {
  const { tracker, tick, writes } = setup(t)
  const first = Array.from({ length: 44 }, (_, i) => item(i + 1))
  first.push(item(50, Date.now() + minute))
  tracker.sync('b', first)
  assert.equal(tracker.count('b'), 0)
  tick(2 * minute)
  const old = Array.from({ length: 180 }, (_, i) => item(100 + i, Date.now() - 60 * minute))
  const bumped = [...old, ...first].reverse().map(row => ({ ...row, activity: Date.now(), replies: 100 }))
  assert.equal(bumped.length, 225)
  tracker.sync('b', bumped)
  assert.equal(tracker.count('b'), 0)
  assert.equal(writes(), 1)
  const time = Date.now() / 1000
  const fresh = parseCatalog([{ threads: [
    { no: 300, time }, { no: 301, last_modified: time }, { no: 302, time: time + 60 },
    { no: 303, time: time - 90, last_modified: time, last_replies: [{ no: 304, resto: 303, time }] },
  ] }], 'b')
  tracker.sync('b', [...bumped, ...fresh])
  tracker.sync('pc', fresh)
  assert.equal(tracker.count('pc'), 0)
  assert.equal(tracker.count('b'), 2)
  assert.ok(tracker.has('b', 300) && tracker.has('b', 303))
  tick(30 * minute - 90_000)
  assert.equal(tracker.count('b'), 1)
  tick(90_000)
  assert.equal(tracker.count('b'), 0)
})

test('visto, aberto antes da atualização, posição prévia, página parcial, sumiço e reinício', t => {
  const { tracker, tick, visited, restart, writes } = setup(t)
  tracker.sync('b', [], true)
  tick(minute)
  const rows = [1, 2, 3, 4, 5, 6].map(id => item(id))
  visited['b:1'] = { top: 0, seen: [99] }
  tracker.markSeen('b', [2])
  tracker.sync('b', rows.slice(0, 4), true)
  tracker.sync('b', rows.slice(4), true)
  assert.equal(tracker.count('b'), 4)
  const before = writes()
  tracker.markSeen('b', [3, 4])
  assert.equal(writes(), before + 1)
  tracker.sync('b', rows.slice(0, 5))
  tracker.stop()
  const again = restart()
  again.sync('b', rows)
  assert.equal(again.count('b'), 1)
  assert.ok(again.has('b', 5))
  again.markAll('b')
  tick(1_000)
  again.sync('b', [...rows, item(7)])
  assert.equal(again.count('b'), 1)
  assert.ok(again.has('b', 7))
  assert.deepEqual(visited, { 'b:1': { top: 0, seen: [99] } })
})

test('alterar a duração recalcula pelo OP e expira sem nova requisição', t => {
  const { tracker, tick, restart } = setup(t)
  tracker.sync('b', [])
  tick(minute)
  const rows = [item(1)]
  tick(20 * minute)
  tracker.sync('b', rows)
  assert.equal(tracker.count('b'), 1)
  tracker.configure(15)
  assert.equal(tracker.count('b'), 0)
  tracker.configure(60)
  assert.equal(tracker.count('b'), 1)
  tick(40 * minute)
  assert.equal(tracker.count('b'), 0)
  tracker.configure(120)
  assert.equal(tracker.count('b'), 1)
  tracker.configure(0)
  assert.equal(tracker.count('b'), 0)
  tick(60 * minute)
  const again = restart()
  again.configure(120)
  assert.equal(again.count('b'), 0)
})

test('só notifica cartões e contadores alterados, mesmo com IDs iguais em boards distintas', t => {
  const { tracker, tick } = setup(t)
  const events = []
  for (const key of ['b:', 'pc:', 'b:1', 'pc:1', 'b:2']) tracker.subscribe(key, () => events.push(key))
  for (const board of ['b', 'pc']) tracker.sync(board, [])
  tick(1_000)
  const rows = [item(1), item(2)]
  tracker.sync('b', rows)
  tracker.sync('pc', rows.slice(0, 1))
  tracker.sync('b', rows.toReversed())
  assert.equal(tracker.count('@overboard', ['b', 'pc']), 3)
  tracker.markAll('pc')
  tracker.markSeen('b', [2])
  assert.deepEqual(events, ['b:1', 'b:2', 'b:', 'pc:1', 'pc:', 'pc:1', 'pc:', 'b:2', 'b:'])
  assert.equal(tracker.count('b'), 1)
})
