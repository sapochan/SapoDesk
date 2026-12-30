const assert = require('node:assert/strict')
const test = require('node:test')
const { createAdapter } = require('../dist-electron/electron/adapter')
const { parseBoardPage, parseCatalog, parseThread } = require('../dist-electron/electron/vichan')
const { receive } = require('../dist-electron/shared/notifications')
const { replyBacklinks, replyTree } = require('../dist-electron/shared/thread-tree')
const { reconcile } = require('../dist-electron/shared/updates')

const target = { board: 'teste', threadId: 6994 }
const empty = { items: [], seen: [], bells: [] }
const mine = (postId, threadId = 6994, board = 'teste') => ({ board, threadId, postId, date: 1000, excerpt: 'próprio' })
const parse = (...replies) => parseThread({ posts: [{ no: 6994, replies: replies.length }, ...replies] }, 'teste', 6994)
const unlinked = { no: 7467, com: 'Vejam isso.<br/><span class="quote">&gt;&gt;13875434</span>' }
const linked = {
  no: 7541,
  com: '<span class="spoiler"><strong><a href="/teste/res/6994.html#7467">&gt;&gt;7467</a></strong></span> ' +
    '<a href="#p7467">&gt;&gt;7467</a>',
}
const text = post => post.comment.map(part => part.text).join('')

test('HTML da /teste/ mantém >>13875434 em verde sem vínculo, inclusive em página parcial e catálogo', () => {
  const partial = parseBoardPage({ threads: [{ posts: [{ no: 6994, omitted_posts: 5 }, unlinked] }] }, 'teste', 0, false)
  const catalog = parseCatalog([{ threads: [unlinked] }], 'teste')
  const complete = parse(unlinked)
  for (const post of [partial.threads[0].thread.replies[0], catalog[0].op, complete.replies[0]]) {
    assert.equal(text(post), 'Vejam isso.\n>>13875434')
    assert.deepEqual(post.comment.at(-1), { text: '>>13875434', styles: ['greentext'] })
  }
  assert.equal(receive(empty, [mine(13875434)], target, partial.threads[0].thread, 2000, true), empty)
  assert.equal(replyBacklinks(complete).size, 0)
})

test('texto citando um ID existente não cria árvore, backlinks nem notificação, mesmo sem tags no com', () => {
  const literal = parse(unlinked,
    { no: 7541, com: '>>7467' },
    { no: 7542, com: '<pre>&gt;&gt;7467</pre><code>>>7467</code> >>>7467 >>>/teste/7467' },
    { no: 7543, com: '<span class="spoiler"><b>&gt;&gt;7467</b></span><span class="deadlink">&gt;&gt;7467</span>' },
    { no: 7544, com: '<a class="quote deadlink" href="#7467">&gt;&gt;7467</a>' })
  assert.equal(replyBacklinks(literal).size, 0)
  assert.equal(replyTree(literal).parent.size, 0)
  assert.equal(receive(empty, [mine(7467)], target, literal, 2000), empty)
  assert.equal(literal.replies.every(post => post.comment.every(part => !part.quote && !part.href)), true)
  assert.equal(text(literal.replies[2]), '>>7467\n>>7467 >>>7467 >>>/teste/7467')
})

test('citações reais repetidas e formatadas preservam as âncoras, com um só backlink, relação e aviso', () => {
  const data = parse(unlinked, linked, { no: 7550, com: '<a href="#7541">&gt;&gt;7541</a>' })
  assert.deepEqual(data.replies[1].comment[0], {
    text: '>>7467', styles: ['spoiler', 'bold'], quote: { ...target, postId: 7467 },
  })
  assert.deepEqual(data.replies[1].comment.at(-1).quote, { ...target, postId: 7467 })
  assert.deepEqual([...replyBacklinks(data)], [[7467, [7541]], [7541, [7550]]])
  assert.deepEqual([...replyTree(data).parent], [[7541, 7467], [7550, 7541]])
  assert.deepEqual(receive(empty, [mine(7467)], target, data, 2000).items.map(event => event.source.postId), [7541])
  assert.equal(receive(empty, [mine(7467, 1234)], target, data, 2000), empty)
})

test('destino vem da âncora oficial, sem inferir o fio atual para outra board, outro fio ou link externo', () => {
  const data = parse(unlinked, { no: 7541, com:
    '<a href="/pc/res/500.html#7467">&gt;&gt;&gt;/pc/7467</a>' +
    '<a href="/teste/res/6111.html#7467">&gt;&gt;7467</a>' +
    '<a href="https://example.org/pc/res/500.html#7467">&gt;&gt;7467</a>' +
    '<a href="javascript:alert(1)">&gt;&gt;7467</a>' +
    '<a href="#0">&gt;&gt;0</a><a href="#9007199254740992">&gt;&gt;9007199254740992</a>',
  })
  const parts = data.replies[1].comment
  assert.deepEqual(parts.flatMap(part => part.quote ?? []), [
    { board: 'pc', threadId: 500, postId: 7467 }, { board: 'teste', threadId: 6111, postId: 7467 },
  ])
  assert.equal(parts[2].href, 'https://example.org/pc/res/500.html#7467')
  assert.equal(parts[3].href, undefined)
  assert.equal(replyBacklinks(data).size, 0)
  assert.equal(replyTree(data).parent.size, 0)
  assert.equal(receive(empty, [mine(7467)], target, data, 2000), empty)
  assert.equal(receive(empty, [mine(7467, 500, 'pc')], target, data, 2000).items[0].mine.board, 'pc')
})

test('omissão na board ou em recorte não é remoção, uma atualização completa pode invalidar link obsoleto', () => {
  const page = parseBoardPage({ threads: [{ posts: [{ no: 6994, omitted_posts: 1 }, linked] }] }, 'teste', 0, false)
  const partial = page.threads[0].thread
  const full = parse(unlinked, ...Array.from({ length: 50 }, (_, i) => ({ no: 7468 + i })), linked)
  const tail = { ...full, replies: full.replies.slice(-50) }
  for (const thread of [partial, tail]) {
    assert.equal(thread.replies.some(post => post.id === 7467), false)
    assert.deepEqual(thread.replies.at(-1).comment[0].quote, { ...target, postId: 7467 })
    assert.equal(receive(empty, [mine(7467)], target, thread, 2000, true).items.length, 1)
  }
  const after = reconcile(full, parse(linked))
  assert.equal(text(after.replies[0]), '>>7467 >>7467')
  assert.equal(after.replies[0].comment.some(part => part.quote || part.href), false)
  assert.deepEqual(after.replies[0].comment[0].unavailableQuote, { ...target, postId: 7467 })
  assert.equal(replyBacklinks(after).size, 0)
  assert.equal(receive(empty, [mine(7467)], target, after, 2000), empty)
  assert.equal(full.replies.at(-1).comment[0].quote.postId, 7467)
})

test('referências mortas retêm identidade para Salvos, sem navegação remota ou relações inventadas', () => {
  const data = parse({ no: 7541, com:
    '<a class="deadlink" href="/pc/res/800.html#7467">&gt;&gt;&gt;/pc/7467</a>' +
    '<span class="deadlink">&gt;&gt;7467</span>' +
    '<a class="deadlink" href="https://example.org/teste/res/6994.html#7467">&gt;&gt;7467</a>' +
    '<span class="quote">&gt;&gt;7467</span>' +
    '<span class="deadlink">&gt;&gt;0</span>' })
  assert.deepEqual(data.replies[0].comment.flatMap(part => part.unavailableQuote ?? []), [
    { board: 'pc', threadId: 800, postId: 7467 }, { ...target, postId: 7467 },
  ])
  assert.equal(replyBacklinks(data).size, 0)
  assert.equal(receive(empty, [mine(7467)], target, data, 2000), empty)
})

test('tranca do servidor chega à board e ao leitor mesmo sem alteração dos posts', () => {
  const page = parseBoardPage({ threads: [{ posts: [{ no: 6994, closed: '1', omitted_images: -1 }] }] }, 'teste', 0, false)
  assert.equal(page.threads[0].thread.locked, true)
  assert.equal(page.threads[0].omittedImages, undefined)
  const unlocked = parse()
  const locked = reconcile(unlocked, parseThread({ posts: [{ no: 6994, locked: true }] }, 'teste', 6994))
  assert.equal(locked.locked, true)
  assert.equal(locked.op, unlocked.op)
  assert.equal(reconcile(locked, unlocked).locked, false)
})

test('redirecionamento de leitura para outra board não reatribui IDs ou citações ao destino solicitado', async () => {
  const adapter = createAdapter(async url => {
    const path = new URL(url).pathname
    if (path.startsWith('/teste/')) return Response.redirect('https://1500chan.org' + path.replace('/teste/', '/pc/'))
    if (path.startsWith('/%24/')) return Response.redirect('https://1500chan.org' + path.replace('/%24/', '/$/'))
    const thread = { posts: [{ no: 6994 }, linked] }
    return Response.json(path.endsWith('0.json') ? { threads: [thread] } : thread)
  })
  await assert.rejects(adapter.boardPage('teste', 0), /outra página/)
  await assert.rejects(adapter.thread('teste', 6994), /outra página/)
  assert.equal((await adapter.thread('$', 6994)).board, '$')
})

test('leitura aberta conserva mídia, posição, citações, árvore e salvamento até o retorno da resposta', () => {
  const { reconcileOpen } = require('../dist-electron/shared/updates')
  const { normalize } = require('../dist-electron/electron/archive-data')
  const original = { ...unlinked, name:'Autor', sub:'Título', id:'abcdef', time:10, tim:'123', ext:'.png' }
  const first = { no:7100, time:5 }
  const full = parse(first, original, linked)
  const incoming = parse(first, linked, { no:7600 })
  const open = reconcileOpen(full, incoming, 1234)
  assert.deepEqual(open.replies.map(p=>p.id), [7100,7467,7541,7600])
  const kept = open.replies[1]
  assert.deepEqual(kept, {...full.replies[1], removedAt:1234})
  assert.equal(kept.attachments, full.replies[1].attachments)
  assert.equal(kept.attachments.length, 1)
  assert.equal(open.replies[0], full.replies[0])
  assert.equal(replyTree(open).parent.get(7541), 7467)
  assert.deepEqual(replyBacklinks(open).get(7467), [7541])
  assert.equal(incoming.replies[1].comment[0].quote, undefined)
  assert.equal(reconcileOpen(open, incoming, 2222), open)
  const saved = normalize({thread:{...open,op:kept,replies:[]}, postId:kept.id})
  assert.equal(text(saved.thread.op), text(kept))
  assert.equal(saved.thread.op.attachments[0].url, kept.attachments[0].url)
  const returned = reconcileOpen(open, parse(first,original,linked,{no:7600}))
  assert.equal(returned.replies[1].removedAt, undefined)
  assert.equal(reconcileOpen(undefined,incoming), incoming)
})

test('leitura aberta não marca ausência por prévia, contagem desconhecida ou últimas 50', () => {
  const { reconcileOpen } = require('../dist-electron/shared/updates')
  const full = parse(unlinked,...Array.from({length:50},(_,i)=>({no:7500+i})))
  for (const partial of [parseThread({posts:[{no:6994}]},'teste',6994),
    {...full,countConfirmed:false,replies:full.replies.slice(-50)}]) {
    const kept = reconcileOpen(full,partial)
    assert.equal(kept.replies[0], full.replies[0])
    assert.equal(kept.replies.length,51)
  }
  for (const omitted_posts of [2,'inválido']) {
    assert.throws(()=>parseThread({posts:[{no:6994,omitted_posts}]},'teste',6994),/incompleto/)
  }
  assert.throws(()=>parseThread({posts:[{no:6994,replies:1}]},'teste',6994),/incompleto/)
})
