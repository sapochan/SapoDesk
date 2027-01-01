const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { createAdapter, siteGet } = require('../dist-electron/electron/adapter.js')
const { parseCatalog, parseThread } = require('../dist-electron/electron/vichan.js')
const { siteUrl } = require('../dist-electron/shared/site.js')

const fixture = name => readFileSync(join(__dirname, 'fixtures', name), 'utf8')
const verificationHtml = fixture('iron-mask.html')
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
  assert.equal(result.op.comment.some(part => part.quote), false)
  assert.deepEqual(result.replies[0].comment[0].quote, { board: 'pc', threadId: 100, postId: 100 })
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
    ['/pc/catalog.json', 'catalog.json'], ['/pc/res/100.json', 'thread.json'], ['/pc/res/100.html', 'home.html'],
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
  adapter.clearCache()
  await assert.rejects(adapter.thread('pc', 100), error => error.retryAfterMs > 88000)
  assert.equal(requests, 1)
})

test('redefinição descarta o ETag local do catálogo', async () => {
  const validators = []
  const adapter = createAdapter(async (_url, init) => {
    validators.push(new Headers(init.headers).get('If-None-Match'))
    return Response.json(catalog, { headers: { ETag: '"catalogo"' } })
  })
  await adapter.catalog('pc')
  await adapter.catalog('pc')
  adapter.clearCache()
  await adapter.catalog('pc')
  assert.deepEqual(validators, [null, '"catalogo"', null])
})

test('leituras após publicar revalidam os dados e usam o JSON para localizar o post mesmo com HTML defasado', async () => {
  const requests = []
  let visible = false
  const adapter = createAdapter(async (url, init) => {
    requests.push([init.method, init.headers.get('Cache-Control'), init.headers.get('If-None-Match')])
    if (url.endsWith('.html')) return new Response(nativePage('pc', 100, [100]))
    const posts = [{ no: 100 }, ...(visible ? [{ no: 102, resto: 100 }] : [])]
    return Response.json(url.endsWith('catalog.json') ? catalog : { posts }, { headers: { ETag: '"antigo"' } })
  })
  adapter.invalidate('pc', 100)
  await adapter.catalog('pc', true)
  assert.equal((await adapter.thread('pc', 100, true)).replies.length, 0)
  visible = true
  await adapter.catalog('pc', true)
  assert.equal((await adapter.thread('pc', 100, true)).replies[0].id, 102)
  assert.deepEqual(requests, Array(6).fill(['GET', 'no-cache', null]))
})

test('leitura pendente antes de publicar não repõe o ETag antigo do catálogo ou do fio', async () => {
  for (const kind of ['catalog', 'thread']) {
    const validators = []
    const gate = Promise.withResolvers()
    const adapter = createAdapter(async (url, init) => {
      if (url.endsWith('.html')) return new Response(nativePage('pc',100,[100]))
      const number = validators.push(init.headers.get('If-None-Match'))
      if (number === 1) await gate.promise
      return Response.json(kind === 'catalog' ? catalog : { posts: [{no:100}] }, { headers: { ETag: '"v' + number + '"' } })
    })
    const read = () => kind === 'catalog' ? adapter.catalog('pc') : adapter.thread('pc', 100)
    const old = read()
    adapter.invalidate('pc', 100)
    await read()
    gate.resolve()
    await old
    await read()
    assert.deepEqual(validators, [null, null, '"v2"'])
  }
})

test('conserva formatação nativa sem transportar HTML ou atributos ativos', () => {
  const { commentParts } = require('../dist-electron/electron/html.js')
  const result = commentParts('<b onclick="alert(1)">negrito <em>e itálico</em></b><br><span class="spoiler">segredo</span><svg><script>alert(1)</script></svg>', 'https://1500chan.org/pc/res/1.html')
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
    if (_url.endsWith('.html')) return new Response(nativePage('pc',100,[100,102,103]))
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
  const { createMediaAccess, mediaUrl, mediaFailure } = require('../dist-electron/electron/media-origin.js')
  const url = mediaUrl('chan-media://1500chan/cl%C3%B4/src/123.png')
  assert.equal(url.href, 'https://1500chan.org/cl%C3%B4/src/123.png')
  assert.throws(() => mediaUrl('https://example.org/b/src/123.png'))
  assert.equal(mediaFailure(404, null), 'missing')
  assert.equal(mediaFailure(503, null), 'temporary')
  let calls = 0
  const media = createMediaAccess(async address => {
    calls++
    if (new URL(address).pathname === '/404.html') return new Response(verificationHtml, { status: 404 })
    return new Response(null, { status: 302, headers: { Location: 'http://1500chan.org/404.html' } })
  })
  assert.equal((await media.get(url, AbortSignal.timeout(1000))).status, 428)
  assert.equal(media.status(url.href), 'verification')
  await media.get(url, AbortSignal.timeout(1000))
  assert.equal(calls, 2)
  media.resetVerification()
  await media.get(url, AbortSignal.timeout(1000))
  assert.equal(calls, 4)
})

test('segue redirecionamento manual de mídia dentro do site oficial sem usar redirect follow automático', async () => {
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')
  const url = mediaUrl('chan-media://1500chan/b/src/1687903348822-1.gif')
  const requests = []
  const media = createMediaAccess(async (address, options) => {
    requests.push({ address, redirect: options.redirect })
    if (requests.length === 1) {
      return new Response(null, {
        status: 302,
        headers: { Location: 'https://www.1500chan.org/b/src/1687903348822-1.gif' },
      })
    }
    return new Response('gif', { headers: { 'Content-Type': 'image/gif' } })
  })
  const response = await media.get(url, AbortSignal.timeout(1000))
  assert.equal(response.status, 200)
  assert.deepEqual(requests.map(request => request.redirect), ['manual', 'manual'])
  assert.equal(requests[1].address, 'https://www.1500chan.org/b/src/1687903348822-1.gif')
  assert.equal(media.status(url.href), undefined)
})

test('aborta redirecionamento de mídia para outra origem antes de disparar requisição externa e cancela o corpo', async () => {
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')
  const url = mediaUrl('chan-media://1500chan/b/src/123.jpg')
  let cancelled = false
  let externalRequests = 0
  const media = createMediaAccess(async address => {
    if (!address.startsWith('https://1500chan.org/')) {
      externalRequests++
      return new Response('external')
    }
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array([1, 2, 3])) },
      cancel() { cancelled = true },
    })
    return new Response(stream, {
      status: 302,
      headers: { Location: 'https://example.org/file.jpg' },
    })
  })
  await assert.rejects(media.get(url, AbortSignal.timeout(1000)), /fora do site oficial/)
  assert.equal(externalRequests, 0)
  assert.equal(cancelled, true)
})

test('bloqueia URLs externas na política pré-requisição da sessão e preserva guarda de postagem única', async () => {
  const { createSiteFetch, evaluateSiteRequest } = require('../dist-electron/electron/adapter.js')
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')

  assert.deepEqual(evaluateSiteRequest({ url: 'https://example.org/leak.jpg', method: 'GET' }), { cancel: true, blockedExternal: true })
  assert.deepEqual(evaluateSiteRequest({ url: 'https://1500chan.org:8443/b/src/1.jpg', method: 'GET' }), { cancel: true, blockedExternal: true })
  assert.deepEqual(evaluateSiteRequest({ url: 'http://1500chan.org/404.html', method: 'GET' }), { redirectURL: 'https://1500chan.org/404.html' })
  assert.deepEqual(evaluateSiteRequest({ url: 'http://1500chan.org/post.php', method: 'POST' }), { cancel: true, blockedExternal: true })
  assert.deepEqual(evaluateSiteRequest({ url: 'https://1500chan.org/b/src/1.jpg', method: 'GET' }), {})

  let attempts = 0
  const allowOnce = id => id === 7 && ++attempts === 1
  assert.deepEqual(evaluateSiteRequest({ url: 'https://1500chan.org/post.php', method: 'POST', webContentsId: 7 }, allowOnce), {})
  assert.deepEqual(evaluateSiteRequest({ url: 'https://1500chan.org/post.php', method: 'POST', webContentsId: 7 }, allowOnce), { cancel: true })

  let externalRequestsSent = 0
  const safeFetch = createSiteFetch(async url => {
    const decision = evaluateSiteRequest({ url, method: 'GET' })
    if (decision.cancel) throw new Error('net::ERR_BLOCKED_BY_CLIENT')
    if (!url.startsWith('https://1500chan.org/')) externalRequestsSent++
    return new Response(null, { status: 302, headers: { Location: 'https://cdn.external.example/track.jpg' } })
  })
  const media = createMediaAccess(safeFetch)
  const target = mediaUrl('chan-media://1500chan/b/src/123.jpg')
  await assert.rejects(media.get(target, AbortSignal.timeout(1000)), /fora do site oficial/)
  assert.equal(externalRequestsSent, 0)
})

test('classifica redirecionamento manual para /404.html e HTML sem aspas como verificação e bloqueia rajada concorrente', async () => {
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')
  const first = mediaUrl('chan-media://1500chan/b/thumb/111.jpg')
  const second = mediaUrl('chan-media://1500chan/b/thumb/222.jpg')
  const reported = []
  let networkCalls = 0
  const media = createMediaAccess(async address => {
    networkCalls++
    if (new URL(address).pathname === '/404.html') return new Response(verificationHtml, { status: 404 })
    return new Response(null, { status: 302, headers: { Location: 'http://1500chan.org/404.html' } })
  }, blocked => reported.push(blocked.pathname))
  assert.equal((await media.get(first, AbortSignal.timeout(1000))).status, 428)
  media.clearCache()
  assert.equal(media.status(first.href), 'verification')
  assert.equal((await media.get(second, AbortSignal.timeout(1000))).status, 428)
  assert.equal(networkCalls, 2)
  assert.deepEqual(reported, ['/b/thumb/111.jpg', '/b/thumb/222.jpg'])
  assert.equal(media.status(second.href), 'verification')
})

test('um 404 oficial sem o formulário completo continua sendo ausência', async () => {
  const { isVerificationHtml } = require('../dist-electron/electron/html.js')
  const { createMediaAccess } = require('../dist-electron/electron/media-origin.js')
  const origin = 'https://1500chan.org'
  const ordinary404 = '<h1>Not Found</h1><form name=contact method=post action=/contact.php><input name=captcha></form>'
  assert.equal(isVerificationHtml(ordinary404, origin + '/404.html'), false)
  assert.equal(isVerificationHtml(verificationHtml, 'https://example.org/404.html'), false)
  assert.equal(isVerificationHtml(verificationHtml.replace('/contact.php', '//example.org/contact.php'), origin), false)
  const fetch = async address => new URL(address).pathname === '/404.html'
    ? new Response(ordinary404, { status: 404, headers: { 'Content-Type': 'text/html' } })
    : Response.redirect(origin + '/404.html')
  const unexpected = () => assert.fail('Não deve abrir janela para um 404 comum')
  const adapter = createAdapter(fetch, unexpected)
  const media = createMediaAccess(fetch, unexpected)
  await assert.rejects(adapter.catalog('pc'), { status: 404 })
  assert.equal((await media.get(new URL(origin + '/pc/thumb/100.png'), AbortSignal.timeout(1000))).status, 404)
})

test('centraliza detecção de sessão restrita em descoberta, catálogo e fio', async () => {
  const events = []
  let mode = 'html-mask'
  const adapter = createAdapter(async url => {
    const pathname = new URL(url).pathname
    if (pathname === '/404.html') return new Response(verificationHtml, { status: 404 })
    if (mode === 'redirect-mask') {
      return new Response(null, { status: 302, headers: { Location: 'http://1500chan.org/404.html' } })
    }
    if (pathname === '/' || pathname.endsWith('.json')) {
      return new Response(verificationHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    }
    return new Response('', { status: 404 })
  }, context => events.push(context.board ?? 'root'))

  const discovery = await adapter.discover()
  assert.equal(discovery.source, 'historical')
  await assert.rejects(adapter.catalog('pc'), /página HTML/)
  mode = 'redirect-mask'
  await assert.rejects(adapter.thread('clô', 100), /verificação/)
  assert.deepEqual(events, ['root', 'pc', 'clô'])
})

test('gerencia janela única de verificação, exige prova real de mídia, respeita cancelamento e trata expiração posterior', async () => {
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')
  const { createSessionAccess } = require('../dist-electron/electron/session-access.js')
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  let serverRestricted = false
  let windowsOpened = 0
  let currentWindow = null
  const emitted = []

  let session
  const media = createMediaAccess(async (_address, options) => {
    if (serverRestricted) {
      return new Response(verificationHtml, { status: 200, headers: { 'Content-Type': 'text/html' } })
    }
    const isRange = options.headers && (options.headers.Range || (options.headers.get && options.headers.get('Range')))
    return new Response(pngBytes, {
      status: isRange ? 206 : 200,
      headers: { 'Content-Type': 'image/png', 'Content-Range': 'bytes 0-7/8' },
    })
  }, url => session.reportRestricted({ url }))

  session = createSessionAccess({
    probeDebounceMs: 10,
    minProbeIntervalMs: 10,
    probeMedia: (url, signal) => media.probe(url, signal),
    async openVerificationWindow(callbacks) {
      windowsOpened++
      let open = true
      currentWindow = {
        callbacks,
        isOpen: () => open,
        focus() {},
        close() {
          if (!open) return
          open = false
          callbacks.onClosed()
        },
      }
      return currentWindow
    },
    onRestored() { media.resetVerification() },
    onEvent(event) { emitted.push(event) },
  })

  const thumbA = mediaUrl('chan-media://1500chan/b/thumb/100.png')
  const thumbB = mediaUrl('chan-media://1500chan/b/thumb/101.png')

  // 1. Sessão válida / sem máscara: nenhuma janela aberta
  assert.equal((await media.get(thumbA, AbortSignal.timeout(1000))).status, 200)
  assert.equal(windowsOpened, 0)
  assert.equal(session.current().state, 'ok')

  // 2. Sessão expira ou começa limpa: rajada de falhas abre apenas UMA janela oficial
  serverRestricted = true
  assert.equal((await media.get(thumbA, AbortSignal.timeout(1000))).status, 428)
  assert.equal((await media.get(thumbB, AbortSignal.timeout(1000))).status, 428)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(windowsOpened, 1)
  assert.equal(session.current().state, 'verifying')
  assert.equal(session.current().windowOpen, true)

  // 3. Mudança de cookie preliminar enquanto mídia ainda devolve HTML de verificação NÃO libera falso positivo
  session.onCookieChanged(false)
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.equal(session.current().state, 'verifying')
  assert.equal(currentWindow.isOpen(), true)

  // 4. Usuário fecha janela sem concluir o desafio: não reabre em loop
  const cancelled = session.waitForRestore()
  currentWindow.close()
  assert.equal(await cancelled, false)
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.equal(session.current().state, 'verification-required')
  assert.equal(session.current().windowOpen, false)
  assert.equal((await media.get(thumbA, AbortSignal.timeout(1000))).status, 428)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(windowsOpened, 1) // continua 1, sem loop

  // 5. Usuário reabre verificação manualmente e conclui desafio oficial; probe confirma mídia real
  await session.openManual()
  const resumed = [session.waitForRestore(), session.waitForRestore()]
  assert.equal(windowsOpened, 2)
  serverRestricted = false
  currentWindow.callbacks.onFinishLoad(false)
  assert.deepEqual(await Promise.all(resumed), [true, true])
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.equal(session.current().state, 'restored')
  assert.equal(session.current().revision, 1)
  assert.equal(session.current().windowOpen, false)
  assert.equal((await media.get(thumbA, AbortSignal.timeout(1000))).status, 200)

  // 6. Limpeza de cookies isolada não abre janela artificial; nova restrição futura volta a abrir automaticamente
  session.onCookieChanged(true)
  assert.equal(windowsOpened, 2)
  serverRestricted = true
  assert.equal((await media.get(thumbB, AbortSignal.timeout(1000))).status, 428)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(windowsOpened, 3)
  assert.equal(session.current().state, 'verifying')

  serverRestricted = false
  session.onCookieChanged(false)
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.equal(session.current().state, 'restored')
  assert.equal(session.current().revision, 2)
  assert.ok(emitted.some(event => event.state === 'restored' && event.revision === 2))
})

test('confirma restauração via mídia real do catálogo quando o bloqueio inicial ocorreu antes de carregar miniaturas', async () => {
  const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin.js')
  const { createSessionAccess } = require('../dist-electron/electron/session-access.js')
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  let catalogRestricted = true
  let mediaRestricted = true

  let session
  const fetch = async url => {
    const pathname = new URL(url).pathname
    if (pathname.endsWith('/catalog.json')) {
      return catalogRestricted
        ? new Response(verificationHtml, { status: 200, headers: { 'Content-Type': 'text/html' } })
        : new Response(fixture('catalog.json'), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return mediaRestricted
      ? new Response(verificationHtml, { status: 200, headers: { 'Content-Type': 'text/html' } })
      : new Response(pngBytes, { status: 206, headers: { 'Content-Type': 'image/png' } })
  }
  const media = createMediaAccess(fetch, url => session.reportRestricted({ url }))
  const adapter = createAdapter(fetch, context => session.reportRestricted({ board: context.board }))

  session = createSessionAccess({
    probeDebounceMs: 10,
    minProbeIntervalMs: 10,
    probeMedia: (url, signal) => media.probe(url, signal),
    async findProbeMedia(board) {
      const threads = await adapter.catalog(board ?? 'clô')
      const thumb = threads[0]?.op.attachments[0]?.thumbnail
      return thumb ? mediaUrl(thumb) : undefined
    },
    async openVerificationWindow() {
      return { isOpen: () => true, focus() {}, close() {} }
    },
    onRestored() { media.resetVerification() },
    onEvent() {},
  })

  await assert.rejects(adapter.catalog('clô'), /página HTML/)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(session.current().state, 'verifying')

  // Catálogo liberado, mas mídia ainda bloqueada: NÃO pode confirmar acesso pleno!
  catalogRestricted = false
  assert.equal(await session.retryNow(), false)
  assert.equal(session.current().state, 'verifying')

  // Mídia real liberada: agora sim confirma restauração
  mediaRestricted = false
  assert.equal(await session.retryNow(), true)
  assert.equal(session.current().state, 'restored')
  assert.equal(session.current().revision, 1)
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
  const { ownDeletion, createDeletion, deletionForm, deletionEvidence } = require('../dist-electron/electron/deletion.js')
  const target = { board: 'pc', threadId: 42, postId: 43, kind: 'attachments' }
  const history = [target]
  const html = '<form name="postcontrols" action="/post.php" method="post"><input type=hidden name=board value=pc><input type=hidden name=token value=xyz><input type=checkbox name=delete_43><input type=checkbox name=file><input type=password name=password><input type=submit name=delete value=Delete><input type=text name=reason><input type=submit name=report></form>'
  assert.throws(() => ownDeletion({ ...target, postId: 90 }, history), /próprias/)
  const encoded = deletionForm(html, target, 'a+b &%')
  assert.ok(encoded instanceof URLSearchParams)
  assert.equal(encoded.toString(), 'board=pc&token=xyz&delete_43=on&file=on&password=a%2Bb+%26%25&delete=Delete&reason=')
  const active = { no: 43, tim: '111', ext: '.jpg' }
  const calls = []
  const remove = createDeletion(async (url, init) => {
    calls.push([url, init.method, init.body])
    if (init.method === 'POST') {
      assert.equal(init.headers.Origin, 'https://1500chan.org')
      assert.equal(init.headers.Referer, 'https://1500chan.org/pc/res/42.html')
      return new Response(null, { status: 303, headers: { Location: '/pc/res/42.html' } })
    }
    if (url.endsWith('.json')) return Response.json({ posts: [{ no: 42 }, calls.length === 2 ? active : { no: 43, filedeleted: 1 }] })
    return new Response(html)
  }, async () => history, async () => 'senha')
  assert.deepEqual(await remove(target, ''), target)
  assert.equal(calls.filter(x => x[1] === 'POST').length, 1)
  assert.equal(calls[2][2].get('token'), 'xyz')
  assert.equal(calls[2][2].get('password'), 'senha')
  const noProof = createDeletion(async (url, init) => init.method === 'POST'
    ? new Response(null, { status: 302, headers: { Location: '/pc/res/42.html' } })
    : url.endsWith('.json') ? Response.json({ posts: [{ no: 42 }, active] }) : new Response(html),
  async () => history, async () => 'senha')
  await assert.rejects(noProof(target, ''), /não foi confirmada/)
  for (const post of [{ no: 43, tim: '111' }, { no: 43, filedeleted: 1, extra_files: [{ tim: '222', ext: '.unknown' }] }]) {
    assert.equal(deletionEvidence({ posts: [{ no: 42 }, post] }, target), false)
  }
  const noFile = createDeletion(async (url, init) => {
    assert.equal(init.method, 'GET')
    return url.endsWith('.json') ? Response.json({ posts: [{ no: 42 }, { no: 43 }] }) : new Response(html)
  }, async () => history, async () => 'senha')
  await assert.rejects(noFile(target, ''), /Não há anexos/)
  for (const response of [
    Response.json({ posts: [{ no: 42 }] }, { status: 206 }),
    Response.json({ posts: [{ no: 42, replies: 2 }] }),
    Response.json({ posts: [{ no: 42 }, { no: 43, extra_files: [null] }] }),
  ]) {
    const partial = createDeletion(async (url, init) => init.method === 'POST'
      ? new Response(null, { status: 303 }) : url.endsWith('.json') ? response : new Response(html),
    async () => history, async () => 'senha')
    await assert.rejects(partial({ ...target, kind: 'post' }, ''), /não foi confirmada/)
  }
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

test('R-042B: fixa seleção inicial e preserva escolhas, ordem e boards ocultas', () => {
  const {
    resolveBoards, pinBoard, unpinBoard, reorderPinnedBoards, filterBoards,
  } = require('../dist-electron/shared/navigation.js')
  const discovered = [
    { code: 'b', name: 'Random' },
    { code: 'pc', name: 'Programação & Computação' },
    { code: 'clô', name: 'Cloaca' },
    { code: 'mod', name: 'Moderação' },
    { code: 'nova', name: 'Nova board' },
  ]
  const hidden = [{ code: 'mod', name: 'Moderação' }]

  // Os favoritos legados continuam fixados, e as demais boards ficam disponíveis no seletor.
  let state = { order: [], unpinned: [] }
  let resolved = resolveBoards(discovered, hidden, state, ['clô'])
  assert.deepEqual(resolved.visible.map(b => b.code), ['b', 'pc', 'clô', 'nova'])
  assert.deepEqual(resolved.pinned.map(b => b.code), ['clô', 'b', 'pc'])
  assert.deepEqual(resolved.unpinned.map(b => b.code), ['nova'])

  // 2. Reordenação por arraste persiste a ordem escolhida
  state = reorderPinnedBoards(resolved.pinned, state, 'pc', 'clô')
  resolved = resolveBoards(discovered, hidden, state)
  assert.deepEqual(resolved.pinned.map(b => b.code), ['pc', 'clô', 'b'])

  // Desafixar mantém a board disponível no seletor.
  state = unpinBoard(state, 'clô')
  resolved = resolveBoards(discovered, hidden, state)
  assert.deepEqual(resolved.pinned.map(b => b.code), ['pc', 'b'])
  assert.deepEqual(resolved.unpinned.map(b => b.code), ['clô', 'nova'])
  assert.deepEqual(filterBoards(resolved.visible, 'inexistente').map(b => b.code), [])
  assert.deepEqual(filterBoards(resolved.visible, 'clô').map(b => b.code), ['clô'])

  // 4. Re-fixar restaura a board na lista fixada
  state = pinBoard(state, 'clô')
  resolved = resolveBoards(discovered, hidden, state)
  assert.deepEqual(resolved.pinned.map(b => b.code), ['pc', 'b', 'clô'])
})

test('R-042B: calcula estatísticas neutras do fio, fechamento em lote de abas, destino global e compositor flutuante', () => {
  const {
    threadStatistics, closeTabsBatch, officialTargetForView, shouldShowFloatingComposer,
  } = require('../dist-electron/shared/navigation.js')
  const { hasDraftContent, emptyDraft } = require('../dist-electron/shared/composer.js')

  // 1. Estatísticas: omite IDs quando a board não fornece poster_id e conta únicos quando fornece
  const withoutIds = {
    board: 'pc', id: 10,
    op: { id: 10, attachments: [{ url: 'a' }], comment: [] },
    replies: [
      { id: 11, attachments: [], comment: [] },
      { id: 12, attachments: [{ url: 'b' }, { url: 'c' }], comment: [] },
    ],
  }
  assert.equal(threadStatistics(withoutIds).label, '2 respostas · 3 mídias')

  const withIds = {
    ...withoutIds,
    op: { ...withoutIds.op, authorId: 'aa11' },
    replies: [
      { ...withoutIds.replies[0], authorId: 'bb22' },
      { ...withoutIds.replies[1], authorId: 'aa11' },
    ],
  }
  assert.equal(threadStatistics(withIds).label, '2 respostas · 3 mídias · 2 IDs')

  // 2. Ações em lote preservam abas fixadas
  const tabs = [
    { board: 'b', threadId: 1, pinned: true },
    { board: 'pc', threadId: 2 },
    { board: 'pc', threadId: 3 },
    { board: 'clô', threadId: 4 },
  ]
  const unread = { 'pc:3': 5 }
  assert.deepEqual(
    closeTabsBatch(tabs, 'pc:2', 'others', unread).remaining.map(t => t.threadId),
    [1, 2],
  )
  assert.deepEqual(
    closeTabsBatch(tabs, 'pc:2', 'right', unread).remaining.map(t => t.threadId),
    [1, 2],
  )
  assert.deepEqual(
    closeTabsBatch(tabs, 'pc:2', 'read', unread).remaining.map(t => t.threadId),
    [1, 3],
  )
  assert.deepEqual(
    closeTabsBatch(tabs, 'pc:2', 'unpinned', unread).remaining.map(t => t.threadId),
    [1],
  )

  // 3. Abrir no site contextual fica indisponível em telas locais sem equivalente remoto
  assert.equal(officialTargetForView('settings', { board: 'pc', threadId: 10 }, 'b'), null)
  assert.deepEqual(officialTargetForView(undefined, { board: 'pc', threadId: 10 }, 'b'), { board: 'pc', threadId: 10 })
  assert.deepEqual(officialTargetForView(undefined, undefined, 'b'), { board: 'b' })

  // O conteúdo do rascunho e a autorização de abrir são independentes.
  assert.equal(hasDraftContent(emptyDraft), false)
  assert.equal(hasDraftContent({ ...emptyDraft, body: 'texto' }), true)
  assert.equal(shouldShowFloatingComposer({ active: true, embeddedVisible: false, requested: false }), false)
  assert.equal(shouldShowFloatingComposer({ active: true, embeddedVisible: false, requested: true }), true)
  assert.equal(shouldShowFloatingComposer({ active: true, embeddedVisible: true, requested: true }), false)
  assert.equal(shouldShowFloatingComposer({ active: false, embeddedVisible: false, requested: true }), false)
})

const pageJson = {
  threads: [
    { posts: [
      { no: 200, resto: 0, sub: 'Primeiro', com: '<b>OP</b> completo', time: 1710000000, tim: '17100000001', ext: '.png', filename: 'a', fsize: 10, w: 10, h: 10, tn_w: 5, tn_h: 5, omitted_posts: 7, omitted_images: 1 },
      { no: 205, resto: 200, com: '<a href="/pc/res/200.html#200">&gt;&gt;200</a> recente', time: 1710000100 },
      { no: 206, resto: 200, com: 'outra', time: 1710000200, tim: '17100002', ext: '.jpg', filename: 'b' },
    ] },
    { posts: [{ no: 150, resto: 0, com: 'sem omitidas informadas', time: 1709000000 }] },
  ],
}

test('página nativa da board: prévia real com OP, respostas recentes, omitidas e total desconhecido', () => {
  const { parseBoardPage } = require('../dist-electron/electron/vichan.js')
  const result = parseBoardPage(pageJson, 'pc', 0, true)
  assert.equal(result.page, 0)
  assert.equal(result.hasNext, true)
  assert.deepEqual(result.threads.map(item => item.thread.id), [200, 150])
  assert.deepEqual(result.threads[0].thread.replies.map(post => post.id), [205, 206])
  assert.equal(result.threads[0].totalReplies, 9) // 7 omitidas + 2 exibidas
  assert.equal(result.threads[0].omittedImages, 1)
  assert.equal(result.threads[1].omittedImages, undefined)
  assert.equal(result.threads[1].totalReplies, null) // nunca inferido
  assert.equal(result.threads[0].thread.op.attachments.length, 1)
  assert.equal(result.threads[0].thread.op.comment[0].styles[0], 'bold')
  assert.equal(result.threads[0].thread.replies[0].comment[0].quote.postId, 200)
})

test('página nativa da board rejeita respostas malformadas, fios repetidos e página inválida', () => {
  const { parseBoardPage } = require('../dist-electron/electron/vichan.js')
  assert.throws(() => parseBoardPage(pageJson, 'pc', -1, false), /Página inválida/)
  assert.throws(() => parseBoardPage({}, 'pc', 0, false), /Formato/)
  assert.throws(() => parseBoardPage({ threads: [{ posts: [] }] }, 'pc', 0, false), /sem post inicial/)
  assert.throws(() => parseBoardPage({ threads: [{ posts: [{ no: 1, resto: 5 }] }] }, 'pc', 0, false), /não é o post inicial/)
  assert.throws(() => parseBoardPage({ threads: [{ posts: [{ no: 1 }, { no: 2, resto: 9 }] }] }, 'pc', 0, false), /inconsistentes/)
  assert.throws(() => parseBoardPage({ threads: [{ posts: [{ no: 1 }] }, { posts: [{ no: 1 }] }] }, 'pc', 0, false), /repete/)
})

test('página nativa aceita índice vazio e mantém o total informado pelo site', () => {
  const { parseBoardPage } = require('../dist-electron/electron/vichan.js')
  assert.deepEqual(parseBoardPage([], 'pc', 0, false).threads, [])
  assert.throws(() => parseBoardPage([{ no: 1 }], 'pc', 0, false), /Formato/)
  const input = { threads: [{ posts: [{ no: 1, replies: '12' }, { no: 2, resto: 1 }] }] }
  assert.equal(parseBoardPage(input, 'pc', 0, false).threads[0].totalReplies, 12)
})

test('adapter.boardPage usa uma página e threads.json, sem requisitar fios completos, e reporta restrição', async () => {
  const urls = []
  const adapter = createAdapter(async url => {
    urls.push(new URL(url).pathname)
    const path = new URL(url).pathname
    if (path === '/pc/1.json' || path === '/pc/2.json') return Response.json(pageJson)
    if (path === '/pc/threads.json') return Response.json([{ page: 0, threads: [] }, { page: 1, threads: [] }, { page: 2, threads: [] }])
    throw new Error('endpoint inesperado ' + path)
  })
  const page = await adapter.boardPage('pc', 1)
  assert.equal(page.hasNext, true)
  assert.deepEqual([...urls].sort(), ['/pc/1.json', '/pc/threads.json'])
  assert.equal((await adapter.boardPage('pc', 2)).hasNext, false)
  await assert.rejects(adapter.boardPage('pc', 1000), /inválida/)
  for (const index of [null, '0', false, 0.5]) await assert.rejects(adapter.boardPage('pc', index), /inválida/)

  // Sem threads.json: confirma a próxima página com uma requisição real.
  const fallback = createAdapter(async url => {
    const path = new URL(url).pathname
    if (path === '/pc/0.json') return Response.json(pageJson)
    if (path === '/pc/1.json') return Response.json({ threads: [] })
    return new Response('', { status: 404 })
  })
  assert.equal((await fallback.boardPage('pc', 0)).hasNext, false)

  // Restrição: HTML de verificação notifica o coordenador e não vira dado.
  const notified = []
  const restricted = createAdapter(async () => new Response(verificationHtml,
    { headers: { 'Content-Type': 'text/html' } }), context => notified.push(context.board))
  await assert.rejects(restricted.boardPage('pc', 0), { message: /HTML/, verificationRequired: true })
  assert.deepEqual(notified, ['pc'])
  const offline = createAdapter(async () => { throw new TypeError('offline') })
  await assert.rejects(offline.boardPage('pc', 0), /Falha de conexão/)
})

test('paginação consulta os índices nativos e distingue página ausente de falha temporária', async () => {
  const read = entries => createAdapter(async url => entries(new URL(url).pathname))
  const byIndex = read(path => path.endsWith('threads.json')
    ? Response.json([{ page: 2, threads: [] }, { page: 3, threads: [] }]) : Response.json(pageJson))
  assert.equal((await byIndex.boardPage('pc', 2)).hasNext, true)
  const withHtml = next => read(path => path.endsWith('threads.json')
    ? new Response('<h1>Indisponível</h1>', { headers: { 'Content-Type': 'text/html' } })
    : path.endsWith('/0.json') ? Response.json(pageJson) : next())
  assert.equal((await withHtml(() => Response.json(pageJson)).boardPage('pc', 0)).hasNext, true)
  assert.equal((await withHtml(() => new Response(null, { status: 404 })).boardPage('pc', 0)).hasNext, false)
  await assert.rejects(withHtml(() => new Response(null, { status: 500 })).boardPage('pc', 0), /HTTP 500/)
  await assert.rejects(withHtml(() => new Response(null, { status: 429 })).boardPage('pc', 0), {
    retryAfterMs: 60000, verificationRequired: false,
  })
})

test('Abrir no site corresponde à página tradicional da board', () => {
  const { officialPage } = require('../dist-electron/shared/site.js')
  assert.equal(officialPage('pc', undefined, 0), 'https://1500chan.org/pc/')
  assert.equal(officialPage('pc', undefined, 2), 'https://1500chan.org/pc/3.html')
  assert.equal(officialPage('pc', undefined, 'catalog'), 'https://1500chan.org/pc/catalog.html')
  assert.equal(officialPage('pc', 100, 2), 'https://1500chan.org/pc/res/100.html')
  assert.throws(() => officialPage('pc', undefined, '../post.php'), /inválida/)
})

test('registro manual exige índice nativo no mesmo código e propaga restrição oficial', async () => {
  const calls = []
  const restricted = []
  const adapter = createAdapter(async url => {
    const path = new URL(url).pathname
    calls.push(path)
    if (path === '/joao109/0.json') return Response.json({ threads: [] })
    if (path === '/teste/0.json') return new Response(null, { status: 302, headers: { location: '/404.html' } })
    if (path === '/404.html') return new Response(verificationHtml, { status: 404 })
    if (path === '/alias/0.json') return new Response(null, { status: 302, headers: { location: '/joao109/0.json' } })
    return Response.json({ error: 'indisponível' })
  }, value => restricted.push(value))
  assert.equal((await adapter.validateBoard('joao109')).code, 'joao109')
  await assert.rejects(adapter.validateBoard('teste'), error => error.verificationRequired)
  await assert.rejects(adapter.validateBoard('alias'), /outra página/)
  await assert.rejects(adapter.validateBoard('fake'), /Formato Vichan/)
  await assert.rejects(adapter.validateBoard('../outro'), /Código/)
  assert.deepEqual(restricted, [{ board: 'teste', page: 'https://1500chan.org/404.html' }])
  assert.deepEqual(calls, ['/joao109/0.json', '/teste/0.json', '/404.html', '/alias/0.json', '/joao109/0.json', '/fake/0.json'])
})

test('embeds nativos extraem somente IDs permitidos e o envio usa um modo de mídia', () => {
  const { embeddedMedia } = require('../dist-electron/electron/html.js')
  const { embedPlayer } = require('../dist-electron/shared/embed.js')
  const { emptyDraft, submissionMedia } = require('../dist-electron/shared/composer.js')
  const file = { id: 'cache', original: 'foto.png' }
  const draft = { ...emptyDraft, files: [file], embed: 'https://youtu.be/dQw4w9WgXcQ?si=exemplo', spoiler: true }
  assert.deepEqual(submissionMedia({ ...draft, mediaMode: 'embed' }), {
    embed: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', files: [], spoiler: false,
  })
  assert.deepEqual(submissionMedia({ ...draft, mediaMode: 'file' }), { embed: '', files: [file], spoiler: true })
  assert.equal(draft.files.length, 1)
  assert.throws(() => submissionMedia({ ...draft, mediaMode: 'embed', embed: 'https://voca.ro.exemplo/abc' }), /link válido/)
  assert.deepEqual(embeddedMedia('<div class="video-container" data-video="dQw4w9WgXcQ"></div>'),
    { provider: 'youtube', id: 'dQw4w9WgXcQ' })
  const audio = embeddedMedia('<iframe src="//vocaroo.com/embed/abc123?autoplay=1" onload="x"></iframe>')
  assert.equal(embedPlayer(audio), 'https://vocaroo.com/embed/abc123')
  assert.equal(embeddedMedia('<iframe src="https://www.youtube.com.evil/embed/dQw4w9WgXcQ"></iframe>'), undefined)
})

test('formulário distingue no_country, escolha de bandeira, nonoko e controles desativados', () => {
  const { parseFormOptions } = require('../dist-electron/electron/posting.js')
  const form = fields => parseFormOptions('<form name="post" action="/post.php">' + fields + '</form>')
  const config = form('<input type=checkbox name=no_country checked><select name=user_flag><option value="">Padrão</option><option value=sp>São Paulo</option></select><select name=email><option value=sage>Sage</option><option value=nonoko>Nonoko</option></select><input name=embed disabled>')
  assert.deepEqual(config.noCountry, { checked: true })
  assert.deepEqual(config.flags, [{ value: 'sp', label: 'São Paulo' }])
  assert.deepEqual(config.email, ['sage', 'nonoko'])
  assert.equal(config.embed, false)
  assert.equal(form('<input type=hidden name=no_country value=1>').noCountry, undefined)
})

test('formatação do compositor e citações multilinha seguem os delimitadores nativos', () => {
  const { defaultRules, insertText, previewPieces, quoteText, wrapText } = require('../src/renderer/composer-tools.ts')
  assert.deepEqual(defaultRules.filter(rule => rule.toolbar === false).map(rule => rule.label), ['Greentext', 'Redtext'])
  for (const [label, kind] of [['Greentext', 'greentext'], ['Redtext', 'redtext']]) {
    const rule = defaultRules.find(item => item.label === label)
    const { body } = wrapText('primeira\nsegunda', 0, 16, rule)
    assert.deepEqual(previewPieces(body).filter(part => part.kind).map(part => part.kind), [kind, kind])
  }
  assert.equal(defaultRules.some(rule => rule.key === 'g'), false)
  const selection = 'uma linha\r\noutra\n\nfim'
  const quote = quoteText(122, selection)
  assert.equal(quote, '>>122\n>uma linha\n>outra\n>\n>fim\n')
  assert.equal(insertText('a\nb', 2, 2, quote).body, 'a\n' + quote + 'b')
  const preview = previewPieces(`>>122\n>'''texto'''\n[code]>>122[/code]`).filter(part => part.kind)
  assert.deepEqual(preview.map(part => part.kind), ['reference', 'greentext', 'code'])
  assert.equal(preview[1].parts.find(part => part.kind)?.kind, 'bold')
})

test('cores de IDs reproduzem as amostras oficiais do índice /pc/ e a exceção STAFF', () => {
  const { authorIdColors } = require('../dist-electron/shared/author-id.js')
  const examples = [
    ['51e41', 'rgb(81, 228, 1)', '#000'],
    ['ad179', 'rgb(173, 23, 9)', '#fff'],
    ['afec6', 'rgb(175, 236, 6)', '#000'],
    ['5d899', 'rgb(93, 137, 9)', '#fff'],
    ['STAFF', undefined, '#fff'],
  ]
  for (const [id, backgroundColor, color] of examples) assert.deepEqual(authorIdColors(id), { backgroundColor, color })
})

test('a consulta do formulário separa nova publicação, resposta e board mesmo após redirecionamento', async () => {
  const { createPosting } = require('../dist-electron/electron/posting.js')
  const target = { board: 'teste', threadId: 5188 }
  const form = '<form name="post" action="/post.php"><input type=hidden name=board value=teste>' +
    '<input type=hidden name=thread value=5188><input type=checkbox name=sage></form>'
  const posting = createPosting('', createAdapter(async () => new Response(form)).formOptions, () => assert.fail('Janela inesperada'))
  assert.deepEqual((await posting.options(target)).email, ['sage'])
  await assert.rejects(posting.options({ board: 'teste' }), /destino/)
  await assert.rejects(posting.options({ board: 'pc', threadId: 5188 }), /destino/)
  await assert.rejects(posting.options({ board: 'teste', threadId: 9225 }), /destino/)
})

test('estadobola vem apenas do cabeçalho nativo e mantém caixa da URL, entidades e dimensões', async () => {
  const {parsePostFlags} = require('../dist-electron/electron/html')
  const {mediaUrl} = require('../dist-electron/electron/media-origin')
  const intro = (id, img) => '<p class="intro"><label for="delete_'+id+'"><span class="name">Anônimo</span> '+img+'</label></p>'
  const flag = '<img class="flag" src="/static/bolas/9.PNG" style="width:auto;height:auto;vertical-align: top;" alt="Goi&#x00E1;s" title="Goi&#x00E1;s">'
  const html = '<div class="post op" id="op_100">' + intro(100, '') + '<div class="body">'+intro(100,flag)+'</div></div>' +
    '<div class="post reply" id="reply_101">' + intro(100,flag) + intro(101,flag) + '</div>' +
    intro(102,flag.replace('flag','avatar')) + intro(103,flag.replace('/static/', 'https://example.org/static/')) +
    intro(104,flag.replace('style=', 'width="17" height="18" style=')) + intro(105,flag.replace('9.PNG','9.svg'))
  const flags = parsePostFlags(html)
  assert.deepEqual(Object.keys(flags),['101','104'])
  assert.equal(flags[104].height,18)
  assert.equal(flags[104].width,17)
  assert.equal(flags[101].title,'Goiás')
  assert.equal(flags[101].alt,'Goiás')
  assert.equal(mediaUrl(flags[101].url).pathname, '/static/bolas/9.PNG')
  for (const path of ['9.svg','9.PNG?bad','9.PNG#x','foo.png','sub/9.PNG'])
    assert.throws(()=>mediaUrl('chan-media://1500chan/static/bolas/'+path))
  const paths = []
  const adapter = createAdapter(async url=>{
    const path = new URL(url).pathname
    paths.push(path)
    if (path.endsWith('.json')) return Response.json({posts:[{no:100},{no:101,resto:100}]})
    return new Response(html)
  })
  for (let i=0;i<2;i++) {
    const thread = await adapter.thread('b',100)
    assert.equal(thread.op.estadobola,undefined)
    assert.deepEqual(thread.replies[0].estadobola,flags[101])
    assert.equal(thread.replies[0].attachments.length,0)
  }
  assert.deepEqual(await adapter.boardFlags('b',1),flags)
  assert.deepEqual(paths,['/b/res/100.json','/b/res/100.html','/b/res/100.json','/b/2.html'])
})

test('a ausência do HTML não descarta o fio JSON e a privacidade ignora o padrão do formulário', async () => {
  const {parseFormOptions} = require('../dist-electron/electron/posting')
  const {emptyDraft,draftWithFormOptions} = require('../dist-electron/shared/composer')
  const adapter = createAdapter(async url=>url.endsWith('.html') ? new Response('',{status:403}) : Response.json({posts:[{no:100}]}))
  assert.equal((await adapter.thread('pc',100)).op.id,100)
  for (const checked of ['', 'checked']) {
    const options = parseFormOptions('<form name="post" action="/post.php"><input id="no_country" name="no_country" type="checkbox" '+checked+'><label for="no_country">Estadobolas</label></form>')
    assert.equal(draftWithFormOptions(emptyDraft, options).noCountry,true)
    assert.equal(draftWithFormOptions({...emptyDraft,noCountry:undefined}, options).noCountry,true)
    assert.equal(draftWithFormOptions({...emptyDraft,noCountry:false}, options).noCountry,false)
  }
})

test('recupera estadobola após falha temporária do HTML mesmo com JSON inalterado', async () => {
  let attempts = 0
  const adapter = createAdapter(async (url, options) => {
    if (url.endsWith('.json')) return options.headers.has('If-None-Match')
      ? new Response(null, {status:304})
      : Response.json({posts:[{no:100}]}, {headers:{ETag:'"v1"'}})
    if (++attempts === 1) throw Error('offline')
    return new Response('<p class="intro"><label for="delete_100"><img class="flag" src="/static/bolas/9.PNG"></label></p>')
  })
  const first = await adapter.thread('b',100)
  const next = await adapter.thread('b',100)
  assert.equal(first.op.estadobola,undefined)
  assert.equal(next.op.estadobola.url,'chan-media://1500chan/static/bolas/9.PNG')
  assert.equal(await adapter.thread('b',100),next)
  assert.equal(attempts,2)
})

function nativePage(board, threadId, ids) {
  return '<form name="post" action="/post.php"><input name="board" value="'+board+'">' +
    '<input name="thread" value="'+(threadId ?? '')+'"><input type="checkbox" name="no_country"></form>' +
    ids.map(id => '<p class="intro"><label for="delete_'+id+'">'+
      (id % 2 ? '<img class="flag" src="/static/bolas/9.PNG">' : '')+'</label></p>').join('')
}

test('estadobolas compartilham HTML com o compositor e mantêm o polling JSON de cada fio', async t => {
  t.mock.timers.enable({apis:['Date'],now:1000000})
  const counts = {json:0,html:0}
  let added = false
  const adapter = createAdapter(async url => {
    const id = Number(url.match(/res\/(\d+)/)[1])
    const ids = [id,id+1]
    if (added && id === 100) ids.push(id+3)
    if (url.endsWith('.json')) {
      counts.json++
      return Response.json({posts:ids.map(no=>({no,resto:no===id?0:id}))},
        {headers:{ETag:'"v'+counts.json+'"'}})
    }
    counts.html++
    return new Response(nativePage('b',id,ids))
  })
  const read = () => Promise.all([adapter.thread('b',100),adapter.thread('b',200)])
  const target = {board:'b',threadId:100}
  await Promise.all([read(),adapter.formOptions(target)])
  await adapter.formOptions({board:'b',threadId:200})
  t.mock.timers.tick(360000)
  await read()
  assert.deepEqual(counts,{json:4,html:2})
  added = true
  const [updated] = await read()
  assert.equal(updated.replies.at(-1).id,103)
  assert.ok(updated.replies.at(-1).estadobola)
  assert.deepEqual(counts,{json:6,html:3})
  await adapter.formOptions(target,true)
  assert.equal(counts.html,4)
})

test('Overboard reutiliza recortes, inclusive sem ícone, e separa boards e páginas', async t => {
  t.mock.timers.enable({apis:['Date'],now:1000000})
  const paths = []
  const adapter = createAdapter(async url => {
    const path = new URL(url).pathname
    paths.push(path)
    return new Response(nativePage(path.split('/')[1],undefined,[100,101,102]))
  })
  await Promise.all([adapter.boardFlags('b',0,[100]),adapter.boardFlags('b',0,[101]),adapter.formOptions({board:'b'})])
  await adapter.boardFlags('pc',0,[100])
  await adapter.boardFlags('b',1,[101])
  t.mock.timers.tick(60000)
  await adapter.boardFlags('b',0,[102,100])
  assert.deepEqual(paths,['/b/','/pc/','/b/2.html'])
  await adapter.boardFlags('b',0,[102,103])
  await adapter.boardFlags('b',0,[103])
  assert.equal(paths.length,4)
  adapter.invalidate('b',100)
  await adapter.boardFlags('b',0,[100])
  assert.equal(paths.length,5)
})

test('HTML lento não retém resposta nova e o ícone chega com o próximo 304', async t => {
  t.mock.timers.enable({apis:['setTimeout'],now:1000000})
  let html = 0, json = 0, release
  const adapter = createAdapter(async url => {
    if (url.endsWith('.json')) {
      if (++json > 2) return new Response(null,{status:304})
      const posts = json === 1 ? [{no:100}] : [{no:100},{no:101,resto:100}]
      return Response.json({posts},{headers:{ETag:'"v'+json+'"'}})
    }
    if (++html === 2) await new Promise(resolve=>{release=resolve})
    return new Response(nativePage('b',100,[100,...(html===2?[101]:[])]))
  })
  await adapter.thread('b',100)
  const update = adapter.thread('b',100)
  await new Promise(resolve=>setImmediate(resolve))
  t.mock.timers.tick(250)
  assert.equal((await update).replies[0].id,101)
  release()
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok((await adapter.thread('b',100)).replies[0].estadobola)
  assert.equal(html,2)
})

test('Overboard não repete HTML indisponível ao trocar filtros e permite nova tentativa', async t => {
  t.mock.timers.enable({apis:['Date'],now:1000000})
  let attempts = 0
  const adapter = createAdapter(async () => ++attempts === 1
    ? new Response('',{status:403}) : new Response(nativePage('b',undefined,[101])))
  await adapter.boardFlags('b',0,[100])
  await adapter.boardFlags('b',0,[101])
  assert.equal(attempts,1)
  t.mock.timers.tick(15001)
  assert.ok((await adapter.boardFlags('b',0,[101]))[101])
  assert.equal(attempts,2)
})
