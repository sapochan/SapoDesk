const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { setImmediate: flush } = require('node:timers/promises')
const { Updates, reconcile, tabKey } = require('../dist-electron/shared/updates')
const { receive, availability, toggleBell, monitoring } = require('../dist-electron/shared/notifications')
const { christmas } = require('../dist-electron/shared/christmas')
const { createAdapter, retryAfter } = require('../dist-electron/electron/adapter')
const { parseThread } = require('../dist-electron/electron/vichan')

const target = { board: 'pc', threadId: 100 }
const board = { board: 'pc' }
const own = [{ ...target, postId: 101, date: 10000, excerpt: 'meu texto' }]
const empty = { items: [], bells: [], seen: [] }
const thread = (...posts) => parseThread({ posts: [{ no: 100, sub: 'Assunto' }, { no: 101, com: 'texto confirmado' }, ...posts] }, 'pc', 100)
const quote101 = '<a href="#101">&gt;&gt;101</a>'
const ok = { ok: true, value: thread() }
const interest = (target, seconds, background = false) => ({ target, seconds, background })
function clock(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000000 })
  return async ms => { t.mock.timers.tick(ms); await flush() }
}

test('confirmação substitui o GET automático em curso mesmo quando ele termina por último', async t => {
  const tick = clock(t)
  const publication = { threadId: 100, postId: 102 }
  const published = { ok: true, value: thread({ no: 102 }) }
  for (const oldFirst of [true, false]) {
    const calls = []
    const applied = []
    const updates = new Updates((_, fresh) => new Promise(resolve => calls.push({ fresh, resolve })),
      (_, result, automatic) => { if (result) applied.push([result, automatic]) })
    updates.configure([interest(target, 15)])
    await tick(3000)
    const reading = updates.read(target, false, publication)
    await flush()
    assert.deepEqual(calls.map(call => call.fresh), [false, true])
    assert.equal(updates.read(target), reading)
    if (oldFirst) {
      calls[0].resolve(ok)
      await flush()
      assert.deepEqual(applied, [])
    }
    calls[1].resolve(published)
    assert.equal(await reading, published)
    if (!oldFirst) calls[0].resolve(ok)
    await flush()
    assert.deepEqual(applied, [[published, false]])
    updates.configure([])
  }
})

test('após publicar, o leitor aguarda o ID exato e o catálogo pode atrasar independentemente', async t => {
  const tick = clock(t)
  const publication = { threadId: 100, postId: 103, previousReplies: 1 }
  const counts = { thread: 0, catalog: 0 }
  const updates = new Updates(async (item, fresh) => {
    assert.equal(fresh, true)
    if (!item.threadId) return { ok: true, value: [{ id: 100, replies: ++counts.catalog }] }
    counts.thread++
    if (counts.thread === 1) return { ok: false, error: '404', unavailable: true }
    return { ok: true, value: thread({ no: counts.thread === 2 ? 102 : 103 }) }
  }, () => {})
  const reading = updates.read(target, false, publication)
  const catalog = updates.read(board, false, publication)
  await flush()
  assert.deepEqual(counts, { thread: 1, catalog: 1 })
  await tick(400)
  assert.equal((await catalog).value[0].replies, 2)
  assert.equal(updates.read(target), reading)
  await tick(1000)
  assert.equal((await reading).value.replies.at(-1).id, 103)
  assert.deepEqual(counts, { thread: 3, catalog: 2 })
})

test('as releituras da publicação são limitadas e respeitam verificação, remoção e limites do servidor', async t => {
  const tick = clock(t)
  for (const result of [ok, { ok: false, verificationRequired: true }, { ok: false, stopMonitoring: true },
    { ok: false, globalCooldown: true, retryAfterMs: 60000 }]) {
    let calls = 0
    const updates = new Updates(async () => { calls++; return result }, () => {})
    const pending = updates.read(target, false, { threadId: 100, postId: 102 })
    await flush()
    for (const delay of [400, 1000, 2000, 60000]) await tick(delay)
    assert.equal(await pending, result)
    assert.equal(calls, result.ok ? 4 : 1)
  }
})

test('um relógio por destino, manual + automático + prévia, sem sobreposição e sem deriva ao reconfigurar', async t => {
  const tick = clock(t)
  let calls = 0
  let release
  const updates = new Updates(() => { calls++; return new Promise(resolve => { release = resolve }) }, () => {})
  const interests = [interest(target, 1), interest(target, 60, true), interest(target, 15)]
  updates.configure(interests)
  const load = updates.read(target)
  assert.equal(load, updates.read({ ...target }))
  await tick(60000)
  assert.equal(calls, 1)
  release(ok)
  await load
  await tick(9000)
  updates.configure(interests)
  assert.equal(updates.deadline(target), Date.now() + 6000)
  await tick(6000)
  assert.equal(calls, 2)
  await tick(60000)
  assert.equal(calls, 2)
  release(ok)
  await flush()
  updates.configure([])
  await tick(180000)
  assert.equal(calls, 2)
})

test('catálogo e fio têm mínimos e pausa independentes, fundo desacelera e o manual permanece', async t => {
  const tick = clock(t)
  const calls = []
  const updates = new Updates(async dest => { calls.push(tabKey(dest)); return ok }, () => {})
  const interests = [interest(board, 2), interest(board, 30), interest(target, 15, true)]
  updates.configure(interests)
  await Promise.all([updates.read(target), updates.read(board)])
  assert.equal(updates.deadline(board), Date.now() + 30000)
  assert.equal(updates.deadline(target), Date.now() + 60000)
  await tick(30000)
  updates.configure([interest(target, 15, true)])
  await tick(30000)
  assert.deepEqual(calls, ['pc:100', 'pc:', 'pc:', 'pc:100'])
  await updates.read(board)
  assert.equal(calls.length, 5)
})

test('escalona partidas e mantém no máximo duas consultas automáticas em voo', async t => {
  const tick = clock(t)
  const queue = []
  const updates = new Updates(() => new Promise(resolve => queue.push(resolve)), () => {})
  updates.configure([1, 2, 3].map(threadId => interest({ ...board, threadId }, 15)))
  await tick(3000)
  assert.equal(queue.length, 1)
  await tick(2000)
  await tick(3000)
  assert.equal(queue.length, 2)
  queue[0](ok)
  await flush()
  await tick(1)
  assert.equal(queue.length, 3)
  queue.forEach(done => done(ok))
  await flush()
})

test('backoff progressivo, espera global inclusive no manual e retomada após sucesso', async t => {
  const tick = clock(t)
  let calls = 0
  const updates = new Updates(async () => {
    calls++
    if (calls <= 2) throw Error('offline')
    if (calls === 3) return { ok: false, error: '429', retryAfterMs: 95000, globalCooldown: true }
    return ok
  }, () => {})
  updates.configure([interest(target, 15)])
  await updates.read(target)
  await tick(15000)
  assert.equal(updates.deadline(target), Date.now() + 20000)
  await tick(19999)
  assert.equal(calls, 2)
  await tick(1)
  updates.restored()
  assert.equal((await updates.read(board)).ok, false)
  await tick(94999)
  assert.equal(calls, 3)
  await tick(1)
  assert.equal(calls, 4)
  assert.equal(updates.deadline(target), Date.now() + 15000)
  assert.equal(retryAfter(new Date(120000).toUTCString(), 100000), 20000)
})

test('verificação suspende o polling e a restauração libera somente a falha de acesso', async t => {
  const tick = clock(t)
  let calls = 0
  const updates = new Updates(async () => ++calls === 1
    ? { ok: false, error: 'restrito', verificationRequired: true, retryAfterMs: 120000 } : ok, () => {})
  const interests = [interest(target, 15)]
  updates.configure(interests)
  await updates.read(target)
  updates.configure(interests, true)
  await tick(60000)
  assert.equal(calls, 1)
  updates.restored()
  updates.configure(interests)
  await tick(1)
  assert.equal(calls, 2)
})

test('ETag de catálogo, resposta parcial e fio truncado não substituem dados válidos', async () => {
  let calls = 0
  const adapter = createAdapter(async (_, init) => {
    if (++calls === 1) return Response.json([{ threads: [{ no: 10 }] }], { headers: { ETag: '"v1"' } })
    assert.equal(init.headers.get('if-none-match'), '"v1"')
    return calls === 2 ? Response.json([], { status: 206 }) : new Response(null, { status: 304 })
  })
  const first = await adapter.catalog('pc')
  await assert.rejects(adapter.catalog('pc'), /parcial/)
  assert.equal(await adapter.catalog('pc'), first)
  assert.throws(() => parseThread({ posts: [{ no: 1, replies: 3 }] }, 'pc', 1), /incompleto/)
  assert.throws(() => parseThread({ posts: [{ no: 1 }, { no: 1 }] }, 'pc', 1), /repetidos/)
})

test('reconciliação reutiliza OP, mídias e posts inalterados, acompanha edição e bump', () => {
  const a = thread({ no: 102, tim: '200-1', ext: '.gif' })
  assert.equal(reconcile(a, structuredClone(a)), a)
  const b = structuredClone(a)
  b.replies[0].subject = 'alterado'
  b.replies.push({ id: 103 })
  const next = reconcile(a, b)
  assert.equal(next.op, a.op)
  assert.equal(next.replies[1].attachments, a.replies[1].attachments)
  assert.equal(next.replies[0].subject, 'alterado')
  const catalog = [{ id: 1 }, { id: 2, replies: 1 }]
  const bumped = reconcile(catalog, [{ id: 2, replies: 2 }, { id: 1 }])
  assert.equal(bumped[1], catalog[0])
  assert.equal(bumped[0].replies, 2)
})

test('quote com aba fechada, persistência, leitura, limpeza, deduplicação e contexto', async t => {
  const tick = clock(t)
  let state = empty
  const data = thread({ no: 103, time: 13, com: quote101 + ' ' + quote101 + ' <s>oculto</s>', tim: '90', ext: '.gif', spoiler: 1 })
  const updates = new Updates(async () => ({ ok: true, value: data }), (target, result) => {
    if (result?.ok) state = receive(state, own, target, result.value, Date.now())
  })
  const targets = monitoring([...own, ...own], [])
  assert.deepEqual(targets, [target])
  updates.configure(targets.map(item => interest(item, 60, true)))
  await tick(3000)
  assert.equal(state.items.length, 1)
  const [quote] = state.items
  assert.equal(quote.mine.excerpt, 'texto confirmado')
  assert.equal(quote.source.postId, 103)
  assert.equal(quote.source.thumb, undefined)
  assert.equal(quote.time, 13000)
  assert.equal(quote.title, 'Assunto')
  state = JSON.parse(JSON.stringify(state))
  state.items[0].read = true
  await tick(120000)
  assert.equal(state.items.length, 1)
  assert.equal(state.items[0].read, true)
  state = availability(state, target)
  assert.equal(state.items[0].unavailable, true)
  await tick(120000)
  assert.equal(state.items[0].unavailable, false)
  state.items = []
  await tick(120000)
  assert.deepEqual(state.items, [])
})

test('sino agrupa só atividade nova e dá prioridade a quotes, inclusive após silenciar', () => {
  let state = toggleBell(empty, target, thread())
  const first = thread({ no: 102 }, { no: 103, com: quote101 }, { no: 104 })
  state = receive(state, own, target, first, 12345)
  const activity = state.items.find(item => item.kind === 'thread')
  assert.equal(activity.source.postId, 102)
  assert.equal(activity.count, 2)
  assert.equal(state.items.length, 2)
  state = receive(state, own, target, thread({ no: 105 }), 12346)
  assert.equal(state.items[0].count, 3)
  assert.equal(state.items[0].source.postId, 102)
  state = toggleBell(state, target)
  assert.deepEqual(monitoring(own, state.bells), [target])
  state = receive(state, own, target, thread({ no: 106, com: quote101 }, { no: 107 }), 12347)
  assert.equal(state.items.length, 3)
  assert.equal(state.items[0].kind, 'quote')
})

test('sino de board estabelece referência inicial e ignora bump e publicações próprias', () => {
  const catalog = ids => ids.map(id => ({ id, op: { ...thread().op, id } }))
  const ownOp = [{ ...own[0], threadId: 101, created: true }]
  let state = toggleBell(empty, board)
  state = receive(state, ownOp, board, catalog([98, 99]), 1)
  assert.equal(state.items.length, 0)
  state = receive(state, ownOp, board, catalog([99, 101, 105, 104, 98]), 2)
  assert.equal(state.items[0].kind, 'board')
  assert.equal(state.items[0].count, 2)
  assert.equal(state.items[0].source.threadId, 104)
  state = receive(state, ownOp, board, catalog([98, 99, 105]), 3)
  assert.equal(state.items[0].count, 2)
})

test('quote entre fios em prévia parcial usa trecho do histórico e não move o cursor', () => {
  const data = thread({ no: 106, com: '<a href="/b/res/5.html#7">&gt;&gt;7</a>' })
  const state = toggleBell(empty, target, thread())
  const other = [{ ...own[0], board: 'b', threadId: 5, postId: 7 }]
  const next = receive(state, other, target, data, 12, true)
  assert.equal(next.items[0].mine.excerpt, 'meu texto')
  assert.equal(next.bells[0].cursor, 101)
  assert.equal(receive(state, own, target, data, 12, true), state)
})

test('dicionário natalino usa palavra Unicode, prioridade por extensão, pontuação e URLs intactas', () => {
  assert.equal(christmas('Éelfo elfoç 1elfo a_elfo elfo\u0301 [ELFOS]'), 'Éelfo elfoç 1elfo a_elfo elfo\u0301 [anões]')
  assert.equal(christmas('HOHOHO! HOHOHO. Guirlanda que enfeitou e guirlanda'), 'kek caralho. puta que pariu e puta')
  assert.equal(christmas('Lareira no banheiro, presente no meu saco de presentes'), 'suicídio, sentimento')
  assert.equal(christmas('Minha nossa, como eu amo presentes. Papai  Noel'), 'hue admin')
  assert.equal(christmas('https://exemplo.org/elfo?q=rena www.site.br/elfo ceiar ceia'), 'https://exemplo.org/elfo?q=rena www.site.br/elfo foder ceia')
  assert.equal(christmas('rena enfeite menino mau menino uva-passa rabanada queimada Missa do Galo'), 'mod filtro criança descolado namorada negro dorme')
})

test('diretivas globais também prevalecem após restauração e durante falha do adaptador', async t => {
  const tick = clock(t)
  let calls = 0
  const adapter = createAdapter(async () => ++calls === 1
    ? new Response('', { status: 502, headers: { 'Retry-After': '90' } })
    : Response.json([]))
  await assert.rejects(adapter.catalog('b'), error => error.globalCooldown && error.retryAfterMs === 90000)
  await tick(89999)
  await assert.rejects(adapter.catalog('pc'), error => error.globalCooldown && error.retryAfterMs === 1)
  assert.equal(calls, 1)
  await tick(1)
  assert.deepEqual(await adapter.catalog('pc'), [])
})

test('atualização silenciosa pode ganhar consumidor manual sem uma segunda chamada', async t => {
  const tick = clock(t)
  const delivered = []
  let release
  const updates = new Updates(() => new Promise(resolve => { release = resolve }),
    (_, result, automatic) => { if (result) delivered.push(automatic) })
  updates.configure([interest(target, 60, true)])
  await tick(3000)
  release(ok)
  await flush()
  await tick(120000)
  const manual = updates.read(target)
  release(ok)
  await manual
  assert.deepEqual(delivered, [true, false])
})

test('dicionário integral tem saída para cada substituição histórica e aceita acentos decompostos', () => {
  const { readFileSync } = require('node:fs')
  const text = readFileSync(require('node:path').join(__dirname, '../docs/transferencia/FUNCIONALIDADES.md'), 'utf8')
  const entries = text.split('## F-XMAS-REF')[1].split('\n').filter(line => line.startsWith('| ')).slice(1)
  assert.ok(entries.length > 45)
  for (const row of entries) {
    const [, previous, filtered] = row.split('|').map(value => value.trim().replace(' (+ conjugações)', '').replace('(s)', ''))
    const actual = christmas(filtered.normalize('NFD'))
    if (filtered === 'enfeite' || filtered === 'rena' || filtered === 'mau menino') continue
    assert.ok(previous.split(' / ').includes(actual), filtered)
  }
})

test('catálogo distingue capa YouTube, áudio e anexo nativo sem confiar no HTML do provedor', () => {
  const { parseCatalog } = require('../dist-electron/electron/vichan')
  const [video, audio, image] = parseCatalog([{ threads: [
    { no: 100, embed: '<div class="video-container" data-video="ABcdefgh123"><img src="https://example.org/a.jpg"></div>' },
    { no: 101, embed: '<iframe src="//vocaroo.com/embed/abc123"></iframe>' },
    { no: 102, tim: '700-0', ext: '.png', extra_files: [{ tim: '700-1', ext: '.png' }, { tim: '700-2', ext: '.gif' }] },
  ] }], 'b')
  assert.deepEqual(video.op.embed, { provider: 'youtube', id: 'ABcdefgh123' })
  assert.equal(video.op.attachments.length, 0)
  assert.equal(audio.op.embed.provider, 'vocaroo')
  assert.equal(image.op.attachments.length, 3)
  assert.equal(image.op.attachments[0].thumbnail, 'chan-media://1500chan/b/thumb/700-0.png')
})

test('capa limitada ao JPEG do ID validado, sem cookies, redirects ou HTML', async () => {
  const { youtubeCoverHandler } = require('../dist-electron/electron/media-transport')
  let calls = 0
  const handler = youtubeCoverHandler(async (url, init) => {
    calls++
    assert.equal(url, 'https://img.youtube.com/vi/ABcdefgh123/0.jpg')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.equal(init.redirect, 'error')
    return new Response(calls === 1 ? 'html' : new Uint8Array([255,216,255]), { headers: { 'Content-Type': 'image/jpeg' } })
  })
  for (const path of ['bad.jpg', 'ABcdefgh123.jpg?url=other', 'ABcdefgh123.png']) {
    assert.equal((await handler(new Request('chan-media://youtube/' + path))).status, 400)
  }
  assert.equal(calls, 0)
  const request = new Request('chan-media://youtube/ABcdefgh123.jpg')
  assert.equal((await handler(request)).status, 415)
  assert.equal((await handler(request)).status, 200)
})

test('verificação única retoma operações pendentes e fecha a janela ao liberar acesso', async t => {
  const { createSessionAccess } = require('../dist-electron/electron/session-access')
  const tick = clock(t)
  let complete
  let openings = 0
  let attempts = 0
  let closed = 0
  let restored = 0
  const session = createSessionAccess({
    openVerificationWindow: callbacks => new Promise(resolve => {
      openings++
      complete = () => resolve({ isOpen: () => !closed, focus() {}, close() { closed++; callbacks.onClosed() } })
    }),
    probeMedia: async () => { attempts++; return 'ok' },
    onRestored() { restored++ }, onEvent() {},
  })
  session.reportRestricted({ url: new URL('https://1500chan.org/pc/thumb/1.png') })
  const waiting = session.waitForRestore()
  session.reportRestricted({ url: new URL('https://1500chan.org/pc/thumb/2.png') })
  const second = session.waitForRestore()
  const opened = session.openManual()
  session.onCookieChanged(false)
  await tick(1000)
  assert.equal(attempts, 0)
  assert.equal(openings, 1)
  complete()
  await opened
  assert.equal(session.current().state, 'verifying')
  await tick(301)
  assert.deepEqual(await Promise.all([waiting, second, session.retryNow()]), [true, true, true])
  assert.equal(attempts, 1)
  assert.equal(closed, 1)
  assert.equal(restored, 1)
  assert.equal(session.current().state, 'restored')
  assert.equal(session.current().windowOpen, false)
})

test('leitura conserva tripcode, espaços, cores, miniatura e indicação de anexo removido', () => {
  const post = thread({ no: 102, name: 'Nome', trip: '!azul&amp;verde', com:
    '<span class="redtext">título</span><br>  dois  espaços<span class="quote">&gt;verde</span>',
    tim: '1', ext: '.png', tn_w: 255, tn_h: 144, extra_files: [{ filedeleted: '1', tim: '2', ext: '.png' }, null] }).replies[1]
  assert.equal(post.tripcode, '!azul&verde')
  assert.equal(post.removedFiles, 1)
  assert.equal(post.attachments.length, 1)
  assert.equal(post.attachments[0].thumbnailWidth, 255)
  assert.equal(post.attachments[0].thumbnailHeight, 144)
  assert.equal(post.comment.map(part => part.text).join(''), 'título\n  dois  espaços>verde')
  assert.deepEqual(post.comment[0].styles, ['redtext'])
  assert.deepEqual(post.comment.at(-1).styles, ['greentext'])
})

test('404 com formulário oficial exige verificação, 410 sem desafio é indisponibilidade', async () => {
  let checks = 0
  const html = readFileSync(join(__dirname, 'fixtures/iron-mask.html'), 'utf8')
  const adapter = createAdapter(async () => new Response(html, { status: 404 }), () => checks++)
  await assert.rejects(adapter.thread('pc', 100), error => error.verificationRequired)
  assert.equal(checks, 1)
  const gone = createAdapter(async () => new Response(null, { status: 410 }))
  await assert.rejects(gone.thread('pc', 100), error => error.status === 410)
})

test('acompanhamentos inválidos, 404 repetidos, fim persistente e recuperação por consulta completa', async t => {
  const { stopMonitoring } = require('../dist-electron/shared/notifications')
  const tick = clock(t)
  let state = toggleBell(empty, target, thread())
  let calls = 0
  const updates = new Updates(async () => {
    calls++
    return { ok: false, error: '404', unavailable: true }
  }, (item, result) => {
    if (result?.stopMonitoring) state = stopMonitoring(state, item)
  })
  const targets = () => monitoring([...own, { board: 'pc' }, { board: 'pc', threadId: -1 }],
    [...state.bells, { target: { board: '../pc' } }], state.stopped)
  for(let i=0;i<4;i++) await updates.read(target)
  assert.equal(calls, 1)
  assert.deepEqual(targets(), [target])
  await tick(300000)
  await updates.read(target)
  assert.deepEqual(targets(), [target])
  await tick(600000)
  await updates.read(target)
  state = JSON.parse(JSON.stringify(state))
  assert.deepEqual(targets(), [])
  assert.equal(state.bells.length, 0)
  state = receive(state, own, target, thread(), Date.now(), true)
  assert.deepEqual(targets(), [])
  assert.equal(toggleBell(state, target).stopped.length, 0)
  state = receive(state, own, target, thread(), Date.now())
  assert.deepEqual(targets(), [target])
})

test('fila extensa prioriza o leitor visível sem repetir requisição em segundo plano', async t => {
  const tick = clock(t)
  const calls = []
  const updates = new Updates(async item => { calls.push(item.threadId); return ok }, () => {})
  updates.configure([...Array.from({ length: 80 }, (_, i) => interest({ ...board, threadId: i+1 }, 60, true)),
    interest(target, 15), interest(target, 60, true)])
  await tick(3000)
  for (let i=0; i<8; i++) await tick(2000)
  assert.deepEqual(calls, [100, 1, 2, 3, 4, 5, 6, 7, 100])
})

test('central limita o histórico a 300 e mantém deduplicação após descarte e reinício', () => {
  const posts = Array.from({ length: 350 }, (_, i) => ({ no: 102+i, time: 20+i, com: quote101 }))
  const data = thread(...posts)
  const state = JSON.parse(JSON.stringify(receive(empty, own, target, data, Date.now())))
  assert.equal(state.items.length, 300)
  assert.equal(state.items[0].source.postId, 451)
  assert.equal(state.items.at(-1).source.postId, 152)
  assert.equal(receive(state, own, target, data, Date.now()), state)
})

test('cores na prévia preservam texto e citações, sem atalhos para marcadores de linha', () => {
  const { defaultRules, previewPieces } = require('../src/renderer/composer-tools.ts')
  const preview = previewPieces('<texto >>123\n>verde\n[code]<literal[/code]')
  assert.deepEqual(preview.filter(item => item.kind).map(item => item.kind), ['redtext','greentext','code'])
  assert.equal(preview[0].parts.at(-1).kind, 'reference')
  assert.deepEqual(defaultRules.filter(rule => ['<','>'].includes(rule.prefix))
    .map(({ prefix, key, line, toolbar }) => [prefix, key, line, toolbar]),
  [['>', '', true, false], ['<', '', true, false]])
})

test('contexto natalino preserva rótulos de links e quotes no trecho e título persistidos', () => {
  const { present } = require('../dist-electron/shared/notifications')
  const html = '  Papai Noel <a href="https://example.org/">elfo</a> ' + quote101 + ' elfo'
  const data = parseThread({posts:[{no:100,com:html}]}, 'pc', 100)
  const event = JSON.parse(JSON.stringify(receive(empty,own,target,data,Date.now()))).items[0]
  assert.equal(event.source.excerpt, 'Papai Noel elfo >>101 elfo')
  assert.equal(present(event.source.excerpt, event.source.links, christmas), 'admin elfo >>101 anão')
  assert.equal(present(event.title, event.titleLinks, christmas), 'admin elfo >>101 anão')
})
