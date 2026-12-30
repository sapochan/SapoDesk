const test = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: flush } = require('node:timers/promises')
const { parseCatalog } = require('../dist-electron/electron/vichan')
const { selectedBoards, summaryKey, catalogItems, mergedCatalog, mixedBoardPage } = require('../dist-electron/shared/catalog')
const { Updates, tabKey } = require('../dist-electron/shared/updates')

const snapshots = {
  'b:': parseCatalog([{ threads: [
    { no: 171002, time: 5, replies: 20, images: 1, sub: 'Antigo' },
    { no: 4, time: 10, replies: 1, images: 5, last_replies: [{ no: 6, resto: 4, time: 30 }, { no: 7, resto: 3, time: 99 }] },
  ] }], 'b'),
  'pc:': parseCatalog([{ threads: [{ no: 4, time: 15, replies: 8, last_modified: 22, sub: 'Tecnologia' }] }], 'pc'),
}

test('Overboard parte vazia e mantém só as escolhas visíveis e registradas', () => {
  const visible = ['b', 'pc', 'c'].map(code => ({ code, name: code }))
  assert.deepEqual(selectedBoards(visible, []), [])
  const restored = JSON.parse(JSON.stringify(['pc', 'b', 'oculta', 'b']))
  const codes = selectedBoards(visible, restored)
  assert.deepEqual(codes, ['b', 'pc'])
  const items = mergedCatalog([...codes, 'c'], snapshots)
  assert.deepEqual(items.map(summaryKey), ['b:171002', 'b:4', 'pc:4'])
  assert.equal(items[2], snapshots['pc:'][0])
})

test('Overboard usa tempos reais, desempate estável e filtros com identidade da board', () => {
  const items = mergedCatalog(['b', 'pc'], snapshots)
  const shown = (sort, query = '', hidden = [], pins = []) => catalogItems(items, query, sort, hidden, pins, true).map(summaryKey)
  assert.deepEqual(shown('activity'), ['b:4', 'pc:4', 'b:171002'])
  assert.deepEqual(shown('created'), ['pc:4', 'b:4', 'b:171002'])
  assert.deepEqual(shown('replies'), ['b:171002', 'pc:4', 'b:4'])
  assert.deepEqual(shown('attachments'), ['b:4', 'b:171002', 'pc:4'])
  assert.deepEqual(shown('activity', 'tecNO'), ['pc:4'])
  assert.deepEqual(shown('activity', '', [{ target: { board: 'b', threadId: 4 } }]), ['pc:4', 'b:171002'])
  assert.deepEqual(shown('activity', '', [], ['pc:4']), ['pc:4', 'b:4', 'b:171002'])
  const tied = items.map(item => ({ ...item, activity: 99000 }))
  const sort = values => catalogItems(values, '', 'activity', [], [], true).map(summaryKey)
  assert.deepEqual(sort(tied), sort(tied.reverse()))
  assert.deepEqual(catalogItems(snapshots['b:'], '', 'activity', [], []).map(summaryKey), ['b:171002', 'b:4'])
})

test('Board unificada distingue OPs homônimos, mantém recorte e expansão estáveis', () => {
  const items = mergedCatalog(['b', 'pc'], snapshots).slice(1)
  const page = mixedBoardPage(items, 0, false)
  assert.deepEqual(page.threads.map(({ thread }) => tabKey({ board: thread.board, threadId: thread.id })), ['b:4', 'pc:4'])
  assert.deepEqual(page.threads[0].thread.replies.map(post => post.id), [6])
  assert.equal(page.threads[1].totalReplies, 8)
  assert.equal(page.threads[1].thread.replies.length, 0)
  assert.equal(mixedBoardPage(items.reverse(), 0, false).threads[0], page.threads[1])
})

test('Overboard usa a requisição da board aberta, preserva o último sucesso e limita a concorrência', async () => {
  const calls = []
  const pending = new Map()
  const results = { ...snapshots }
  const errors = []
  const updates = new Updates(({ board }) => {
    calls.push(board)
    return new Promise(resolve => pending.set(board, resolve))
  }, (target, result) => {
    if (result?.ok) results[tabKey(target)] = result.value
    else if (result) errors.push(target.board)
  })
  const open = updates.read({ board: 'pc' })
  updates.loadCatalogs(['pc', 'b', 'c'])
  await flush()
  assert.deepEqual(calls, ['pc', 'b'])
  pending.get('pc')({ ok: false, error: 'indisponível' })
  await open
  await flush()
  assert.deepEqual(calls, ['pc', 'b', 'c'])
  pending.get('b')({ ok: true, value: snapshots['b:'] })
  pending.get('c')({ ok: true, value: [] })
  await flush()
  assert.deepEqual(errors, ['pc'])
  assert.deepEqual(mergedCatalog(['pc', 'b', 'c'], results).map(summaryKey), ['pc:4', 'b:171002', 'b:4'])
  updates.loadCatalogs(['pc'])
  await flush()
  assert.equal(calls.length, 3, 'respeita o backoff no recarregamento manual')
})
