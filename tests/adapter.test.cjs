const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { createAdapter, siteGet } = require('../dist-electron/electron/adapter.js')
const { parseCatalog, parseThread } = require('../dist-electron/electron/vichan.js')
const { siteUrl } = require('../dist-electron/shared/site.js')

const fixture = name => readFileSync(join(__dirname, 'fixtures', name), 'utf8')
const catalog = JSON.parse(fixture('catalog.json'))
const thread = JSON.parse(fixture('thread.json'))

test('catálogo com várias páginas, OP e anexos múltiplos', () => {
  const cards = parseCatalog(catalog, 'clô')
  assert.deepEqual(cards.map(card => [card.id, card.replies]), [[100, 2], [99, 0]])
  assert.equal(cards[0].op.comment[0].text, 'Primeiro & ')
  const [image, video] = cards[0].op.attachments
  assert.equal(image.url, 'chan-media://1500chan/cl%C3%B4/src/1710000000123.png')
  assert.equal(video.thumbnail, 'chan-media://1500chan/cl%C3%B4/thumb/1710000000456.jpg')
  assert.equal(video.spoiler, true)
  assert.equal(video.kind, 'video')
  assert.deepEqual(parseCatalog([], 'pc'), [])
})

test('tópico com OP separado, respostas ordenadas e citações seguras', () => {
  const result = parseThread(thread, 'pc', 100)
  assert.equal(result.op.id, 100)
  assert.equal(result.op.timestamp, 1710000000000)
  assert.equal(result.op.subject, 'Ciência & técnica')
  assert.equal(result.op.attachments.length, 2)
  assert.deepEqual(result.replies.map(post => post.id), [102, 103])
  assert.equal(result.op.comment.map(part => part.text).join(''), 'Olá\n>>102')
  assert.deepEqual(result.op.comment.find(part => part.quote)?.quote, { board: 'pc', threadId: 100, postId: 102 })
  assert.deepEqual(result.replies[1].comment[0].quote, { board: 'clô', threadId: 40, postId: 42 })
  assert.equal(result.replies[1].comment.at(-1).quote, undefined)
})

test('payloads inesperados e tópicos inconsistentes são rejeitados', () => {
  assert.throws(() => parseCatalog({}, 'pc'), /Formato/)
  assert.throws(() => parseCatalog([{ threads: [{ no: 1, resto: 2 }] }], 'pc'), /não é um fio/)
  assert.throws(() => parseThread({ posts: [] }, 'pc', 2), /post inicial/)
  assert.throws(() => parseThread({ posts: [{ no: 2, resto: 5 }] }, 'pc', 2), /outro fio/)
})

test('descoberta segue o iframe da navegação e lê catálogo e tópico na mesma sessão', async () => {
  const routes = new Map([
    ['/', 'home.html'], ['/sidebar.html', 'sidebar.html'],
    ['/pc/catalog.json', 'catalog.json'], ['/pc/res/100.json', 'thread.json'],
  ])
  const adapter = createAdapter(async (url, options) => {
    assert.equal(options.method, 'GET')
    assert.equal(options.credentials, 'include')
    assert.equal(options.redirect, 'manual')
    const file = routes.get(new URL(url).pathname)
    assert.ok(file)
    return new Response(fixture(file), {
      headers: { 'Content-Type': file.endsWith('.json') ? 'application/json' : 'text/html' },
    })
  })
  const discovery = await adapter.discover()
  assert.equal(discovery.source, 'navigation')
  assert.deepEqual(discovery.boards.map(board => board.code), ['pc', '$', 'clô'])
  assert.equal(discovery.boards[0].name, 'Programação & Computação')
  assert.equal((await adapter.catalog('pc')).length, 2)
  assert.equal((await adapter.thread('pc', 100)).replies.length, 2)
})

test('403 usa lista histórica e oferece orientação para verificação', async () => {
  const adapter = createAdapter(async () => new Response('', { status: 403 }))
  const result = await adapter.discover()
  assert.equal(result.source, 'historical')
  assert.ok(result.boards.some(board => board.code === 'UFC'))
  assert.match(result.warning, /verificação/)
  await assert.rejects(adapter.catalog('pc'), /verificação/)
})

test('catálogo diferencia indisponibilidade, limite, HTML, JSON inválido e conexão', async () => {
  for (const [status, type, body, message] of [
    [404, 'text/html', '', /404/],
    [429, 'text/html', '', /Limite/],
    [503, 'text/html', '', /503/],
    [200, 'text/html', '<form>Verificação</form>', /página HTML/],
    [200, 'application/json', '{', /JSON inválida/],
  ]) {
    const adapter = createAdapter(async () => new Response(body, { status, headers: { 'Content-Type': type } }))
    await assert.rejects(adapter.catalog('pc'), message)
  }
  const offline = createAdapter(async () => { throw new TypeError('offline') })
  await assert.rejects(offline.catalog('pc'), /Falha de conexão/)
})

test('valida o destino de redirecionamentos e parâmetros antes da rede', async () => {
  let calls = 0
  const fetch = async () => {
    calls++
    return Response.redirect('https://example.org/')
  }
  const adapter = createAdapter(fetch)
  await assert.rejects(adapter.catalog('../pc'), /inválido/)
  await assert.rejects(adapter.thread('pc', -1), /inválido/)
  assert.equal(calls, 0)
  await assert.rejects(siteGet(fetch, siteUrl('/'), AbortSignal.timeout(1000)), /fora do site/)
  assert.equal(calls, 1)
  assert.throws(() => siteUrl('https://1500chan.org:444/'), /fora do site/)
})

test('descoberta reconhece verificação marcada mesmo em uma resposta 200', async () => {
  const adapter = createAdapter(async () => new Response(fixture('sidebar.html'), {
    headers: { 'cf-mitigated': 'challenge', 'Content-Type': 'text/html' },
  }))
  const result = await adapter.discover()
  assert.equal(result.source, 'historical')
  assert.match(result.warning, /verificação/)
})

test('respeita Retry-After em todas as leituras após limite do servidor', async () => {
  const { retryAfter } = require('../dist-electron/electron/adapter.js')
  assert.equal(retryAfter('75', 0), 75000)
  assert.equal(retryAfter('Thu, 01 Jan 1970 00:01:00 GMT', 1000), 59000)
  let requests = 0
  const adapter = createAdapter(async () => {
    requests++
    return new Response('', { status: 429, headers: { 'Retry-After': '90' } })
  })
  await assert.rejects(adapter.catalog('pc'), error => error.retryAfterMs === 90000)
  await assert.rejects(adapter.thread('pc', 100), error => error.retryAfterMs > 88000)
  assert.equal(requests, 1)
})

test('conserva formatação nativa sem transportar HTML ou atributos ativos', () => {
  const { commentParts } = require('../dist-electron/electron/html.js')
  const result = commentParts('<b onclick="alert(1)">negrito <em>e itálico</em></b><br><span class="spoiler">segredo</span><svg><script>alert(1)</script></svg>', 'https://1500chan.org/pc/res/1.html', { board: 'pc', threadId: 1 })
  assert.deepEqual(result, [
    { text: 'negrito ', styles: ['bold'] },
    { text: 'e itálico', styles: ['bold', 'italic'] },
    { text: '\n' },
    { text: 'segredo', styles: ['spoiler'] },
  ])
})

test('expõe contagem de anexos e atividade do catálogo para ordenação', () => {
  const [item] = parseCatalog([{ threads: [{ ...catalog[0].threads[0], last_modified: '1710000008', images: 3 }] }], 'pc')
  assert.equal(item.activity, 1710000008000)
  assert.equal(item.attachmentCount, 5)
})

test('reutiliza snapshot válido quando o servidor responde 304 ao ETag', async () => {
  let requests = 0
  const adapter = createAdapter(async (_url, options) => {
    requests++
    if (requests === 1) {
      assert.equal(options.headers.get('If-None-Match'), null)
      return new Response(fixture('thread.json'), { headers: { ETag: '"v1"' } })
    }
    assert.equal(options.headers.get('If-None-Match'), '"v1"')
    return new Response(null, { status: 304 })
  })
  const first = await adapter.thread('pc', 100)
  assert.equal(await adapter.thread('pc', 100), first)
  assert.equal(requests, 2)
})

test('criação e resposta apontam exclusivamente para páginas oficiais de navegação', () => {
  const { officialPage } = require('../dist-electron/shared/site.js')
  assert.equal(officialPage(), 'https://1500chan.org/')
  assert.equal(officialPage('clô'), 'https://1500chan.org/cl%C3%B4/')
  assert.equal(officialPage('pc', 100), 'https://1500chan.org/pc/res/100.html')
  assert.throws(() => officialPage('../post.php'), /inválido/)
  assert.throws(() => officialPage(undefined, 100), /board/)
})

test('distingue redirecionamento para verificação, HTML camuflado e arquivo ausente', async () => {
  const { createMediaAccess, mediaUrl, mediaFailure, isVerificationHtml } = require('../dist-electron/electron/media-origin.js')
  const url = mediaUrl('chan-media://1500chan/cl%C3%B4/src/123.png')
  assert.equal(url.href, 'https://1500chan.org/cl%C3%B4/src/123.png')
  assert.throws(() => mediaUrl('https://example.org/b/src/123.png'))
  assert.equal(mediaFailure(404, null, null), 'missing')
  assert.equal(mediaFailure(503, null, null), 'temporary')
  assert.equal(isVerificationHtml('<form action="/contact.php"><input name="captcha"></form>'), true)
  let calls = 0
  const media = createMediaAccess(async () => {
    calls++
    return new Response(null, { status: 302, headers: { Location: 'http://1500chan.org/404.html' } })
  })
  assert.equal((await media.get(url, AbortSignal.timeout(1000))).status, 428)
  assert.equal(media.status(url.href), 'verification')
  await media.get(url, AbortSignal.timeout(1000))
  assert.equal(calls, 1)
  media.resetVerification()
  await media.get(url, AbortSignal.timeout(1000))
  assert.equal(calls, 2)
})

test('lê restrições do formulário e só confirma respostas com ID e destino válidos', () => {
  const { parseFormOptions, confirmation } = require('../dist-electron/electron/posting.js')
  const form = '<form name="post" action="/post.php"><select name="email"><option>sage</option></select><select name="flag"><option value="br">Brasil</option></select><input type=file name=file><script>init_file_selector(4)</script><li>Allowed file types: png, pdf.</li><li>Maximum size per file: 12.5 MB, 4000 x 3000.</li></form>'
  const limits = parseFormOptions(form)
  assert.deepEqual(limits.formats, ['png', 'pdf'])
  assert.equal(limits.files, 4)
  assert.equal(limits.maxBytes, 13107200)
  assert.deepEqual(limits.flags, [{ value: 'br', label: 'Brasil' }])
  assert.equal(confirmation({ board: 'pc', threadId: 42 }, { id: 44, redirect: '/pc/res/42.html#44' }, 'teste').postId, 44)
  assert.equal(confirmation({ board: 'pc' }, { id: 52, redirect: '/pc/' }, 'teste').threadId, 52)
  assert.throws(() => confirmation({ board: 'pc', threadId: 42 }, { id: 44, redirect: '/pc/res/43.html' }, ''))
  assert.throws(() => confirmation({ board: 'pc' }, { redirect: '/pc/' }, ''))
  assert.throws(() => parseFormOptions('<form action="/contact.php"><input name=captcha></form>'))
})

test('nomes de saída mantêm extensão verificada e rejeitam caminhos', () => {
  const { renamed, validFilename } = require('../dist-electron/shared/composer.js')
  const { fileFormat } = require('../dist-electron/electron/file-format.js')
  const { inside, relativeParts } = require('../dist-electron/electron/library.js')
  assert.deepEqual(fileFormat('teste.jpg', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    { format: 'png', mime: 'image/png', outgoing: 'teste.png' })
  const file = { original: 'teste.jpg', format: 'png' }
  assert.match(renamed(file, { mode: 'numeric', length: 8 }, 0), /^\d{8}\.png$/)
  assert.match(renamed(file, { mode: 'alphanumeric', length: 20 }, 0), /^[a-z0-9]{20}\.png$/)
  assert.equal(renamed(file, { mode: 'sequence', prefix: 'foto-' }, 0), 'foto-001.png')
  assert.equal(renamed(file, { mode: 'original' }, 0), 'teste.png')
  assert.throws(() => validFilename('../arquivo.png'))
  assert.throws(() => relativeParts('sub/../privado'))
  assert.equal(inside('/tmp/b', '/tmp/b-outro/arquivo'), false)
})

test('árvore escolhe a maior referência anterior sem duplicar respostas ou criar ciclos', () => {
  const { replyTree, visibleReplies, repeatedNumber } = require('../dist-electron/shared/thread-tree.js')
  const quote = id => ({ text: '>>' + id, quote: { board: 'pc', threadId: 42, postId: id } })
  const op = { id: 42, comment: [] }
  const thread = { board: 'pc', id: 42, op, replies: [
    { id: 43, comment: [quote(42), quote(44)] },
    { id: 44, comment: [quote(42), quote(43), quote(99)] },
    { id: 45, comment: [quote(44)] },
    { id: 46, comment: [quote(72)] },
  ] }
  const tree = replyTree(thread)
  assert.equal(tree.parent.get(44), 43)
  assert.equal(tree.counts.get(43), 2)
  assert.deepEqual(visibleReplies(thread, new Set([43])).rows.map(row => row.post.id), [42, 43, 46])
  assert.deepEqual(visibleReplies(thread, new Set(), 44).rows.map(row => row.post.id), [42, 43, 44, 45])
  for (let digit = 0; digit <= 9; digit++) assert.equal(repeatedNumber(100 + digit * 11), true)
  assert.equal(repeatedNumber(27222), true)
  assert.equal(repeatedNumber(227), false)
})

test('exclusão registra somente publicação própria comprovada pelo JSON', async () => {
  const { ownDeletion, createDeletion, deletionForm } = require('../dist-electron/electron/deletion.js')
  const target = { board: 'pc', threadId: 42, postId: 43, kind: 'attachments' }
  const history = [target]
  const html = '<form name="postcontrols" action="/post.php" method="post"><input type=hidden name=board value=pc><input type=hidden name=token value=xyz><input type=checkbox name=delete_43><input type=checkbox name=file><input type=password name=password><input type=submit name=delete value=Delete></form>'
  assert.throws(() => ownDeletion({ ...target, postId: 90 }, history), /próprias/)
  assert.equal(deletionForm(html, target, 'teste').get('file'), 'on')
  const calls = []
  const remove = createDeletion(async (url, init) => {
    calls.push([url, init.method, init.body])
    if (init.method === 'POST') return new Response(null, { status: 302, headers: { Location: '/pc/res/42.html' } })
    if (url.endsWith('.json')) return Response.json({ posts: [{ no: 42 }, { no: 43, filedeleted: 1 }] })
    return new Response(html)
  }, async () => history, async () => 'senha')
  assert.deepEqual(await remove(target, ''), target)
  assert.equal(calls.filter(x => x[1] === 'POST').length, 1)
  assert.equal(calls[1][2].get('token'), 'xyz')
  assert.equal(calls[1][2].get('password'), 'senha')
  const noProof = createDeletion(async (url, init) => init.method === 'POST'
    ? new Response(null, { status: 302, headers: { Location: '/pc/res/42.html' } })
    : url.endsWith('.json') ? Response.json({ posts: [{ no: 42 }, { no: 43, tim: '111' }] }) : new Response(html),
  async () => history, async () => 'senha')
  await assert.rejects(noProof(target, ''), /não foi confirmada/)
})

test('mantém sufixos de múltiplos anexos e filtra anexo removido', () => {
  const fixtures = { posts: [{
    no: 101, resto: 0, tim: '123456789-0', filename: 'original', ext: '.jpeg', fsize: 8045, tn_w: 50, tn_h: 12,
    extra_files: [{ tim: '123456789-1', filename: 'segundo', ext: '.png', spoiler: 1 }, { tim: '123456789-2', ext: '.jpg', filedeleted: 1 }],
  }] }
  const [main, extra] = parseThread(fixtures, 'pc', 101).op.attachments
  assert.match(main.url, /123456789-0\.jpeg$/)
  assert.match(main.thumbnail, /123456789-0\.jpg$/)
  assert.equal(main.size, 8045)
  assert.equal(main.thumbnailWidth, 50)
  assert.match(extra.url, /123456789-1\.png$/)
  assert.equal(extra.spoiler, true)
  assert.equal(parseThread(fixtures, 'pc', 101).op.attachments.length, 2)
})

test('confirma a exclusão de fio somente após 404 novo e preserva rejeição por senha', async () => {
  const { createDeletion } = require('../dist-electron/electron/deletion.js')
  const target = { board: 'pc', threadId: 42, postId: 42, kind: 'thread', created: true }
  const html = '<form name=postcontrols method=post action=/post.php><input name=board value=pc><input name=delete_42 type=checkbox><input name=password type=password><input name=delete type=submit value=Delete></form>'
  let removed = false
  let sends = 0
  const remove = createDeletion(async (url, options) => {
    if (url.endsWith('.html')) return new Response(html)
    if (url.endsWith('.json')) return removed ? new Response('Not Found', { status: 404 }) : Response.json({ posts: [{ no: 42 }] })
    sends++
    if (options.body.get('password') === 'errada') return new Response('<h1>Error</h1><h2>Senha inválida</h2>')
    removed = true
    return new Response(null, { status: 302, headers: { Location: '/pc/' } })
  }, async () => [target], async () => '')
  await assert.rejects(remove(target, 'errada'), /Senha inválida/)
  assert.equal(removed, false)
  assert.equal((await remove(target, 'correta')).kind, 'thread')
  assert.equal(sends, 2)
})
