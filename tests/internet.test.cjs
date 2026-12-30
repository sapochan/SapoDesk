const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Readable } = require('node:stream')
const { searchUrl, webUrl, publicAddress, imageSource, imageName, fetchImage, maxImage } = require('../dist-electron/electron/image-source')
const { attachmentLimit, transferredLinks } = require('../dist-electron/shared/internet')
const url = 'https://media.example.org/serra.gif'

test('mecanismos codificam a consulta e alternam o filtro animado', () => {
  for (const [engine, host, filter] of [['google','www.google.com','tbs'], ['bing','www.bing.com','qft'], ['duckduckgo','duckduckgo.com','iaf']]) {
    const term = 'água & neblina #2'
    const normal = new URL(searchUrl(engine, term, false))
    assert.equal(normal.host, host)
    assert.equal(normal.searchParams.get('q'), term)
    assert(!normal.searchParams.has(filter))
    assert(new URL(searchUrl(engine, term, true)).searchParams.has(filter))
  }
  assert.throws(() => searchUrl('other','teste', false))
})

test('nega destinos locais, privados, oficiais, com credenciais ou esquemas não web', () => {
  for (const input of ['file:///etc/passwd', 'chan-file://library/a', 'javascript:alert(1)', 'https://localhost/',
    'http://127.1/', 'https://[::1]/', 'https://0x7f000001/', 'http://10.1.1.1/', 'https://office.local/',
    'https://user:pass@media.example.org/', 'http://@media.example.org/', 'https://1500chan.org./',
    'https://a.1500chan.org/', 'https://media.example.org:9000/', 'https://a.b\\@localhost']) assert(!webUrl(input), input)
  for (const ip of ['10.0.0.1', '169.254.169.254', '100.64.1.2', '127.0.0.1', '::1', 'fc00::1', '::ffff:127.0.0.1']) assert(!publicAddress(ip))
  assert(publicAddress('1.1.1.1'))
  assert(publicAddress('2606:4700:4700::1111'))
  assert.equal(webUrl(url).href, url)
})

test('menu reconhece originais vinculados e sinaliza miniaturas sem inventar origem', () => {
  const thumb = 'https://encrypted-tbn0.gstatic.com/images?q=x'
  assert(imageSource(thumb).thumbnail)
  assert.equal(imageSource(thumb).original, undefined)
  assert.equal(imageSource(thumb, url).url, url)
  const encoded = encodeURIComponent(url)
  const google = imageSource(thumb, 'https://www.google.com/imgres?imgurl=' + encoded + '&imgrefurl=https://example.org/')
  assert.equal(google.original, url)
  assert.equal(google.origin, 'https://example.org/')
  assert.equal(imageSource(thumb, 'https://www.bing.com/images/search?mediaurl=' + encoded).original, url)
  assert.equal(imageSource('https://external-content.duckduckgo.com/iu/?u=' + encoded).original, url)
  assert.equal(imageSource(thumb, 'https://example.org/?imgurl=' + encoded).original, undefined)
  const grid = imageSource('https://external-content.duckduckgo.com/iu/?u=https%3A%2F%2Ftse4.mm.bing.net%2Fth')
  assert(grid.thumbnail)
  assert.equal(grid.original, undefined)
  assert.equal(imageSource('blob:https://example.org/1').url, undefined)
})

test('colagem mantém texto normal e arraste aproveita URLs de imagem e listas', () => {
  assert.deepEqual(transferredLinks('', 'Veja ' + url, false), [])
  assert.deepEqual(transferredLinks('<img src="' + url + '">', 'Comentário com emoji', false), [])
  assert.deepEqual(transferredLinks('', 'https://example.org/', false), [])
  assert.deepEqual(transferredLinks('<img src="' + url + '">', 'https://example.org/', true), [url])
  assert.deepEqual(transferredLinks('', '# comentário\r\n' + url + '\n' + url + '?v=2', true), [url, url + '?v=2'])
})

function response(statusCode, headers, ...chunks) {
  return Object.assign(Readable.from(chunks), { statusCode, headers })
}
const signal = new AbortController().signal
test('cada salto é validado antes da conexão, inclusive downgrade e laços', async () => {
  for (const location of ['http://media.example.org/', 'https://localhost/', 'file:///a', 'https://1500chan.org/', url]) {
    let n = 0
    await assert.rejects(fetchImage(url, signal, () => {}, async () => {
      n++
      return response(302, { location })
    }))
    assert.equal(n, location === url ? 6 : 1)
  }
})

test('download preserva bytes e usa a assinatura em vez do MIME ou sufixo informado', async () => {
  const data = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
  const reports = []
  const file = await fetchImage(url, signal, size => reports.push(size), async current => current.href === url
    ? response(302, { location: '/foto.png' })
    : response(200, { 'content-type': 'text/plain' }, data))
  assert.deepEqual(file.bytes, data)
  assert.equal(imageName(file.name, data), 'foto.gif')
  assert.equal(reports[0], data.length)
  assert.throws(() => imageName('fake.gif', Buffer.from('<html>login</html>')))
  assert.throws(() => imageName('truncado.gif', data.subarray(0, -1)))
  assert.match(imageName('../x.png', data), /^imagem-\d+\.gif$/)
})

test('interrupção, tamanho excessivo e corpo incompleto não retornam dados parciais', async () => {
  for (const size of [maxImage + 1, 128]) {
    await assert.rejects(fetchImage(url, signal, () => {}, async () => response(200, { 'content-length': size }, Buffer.from('x'))))
  }
  const job = new AbortController()
  await assert.rejects(fetchImage(url, job.signal, () => job.abort(), async () => response(200, {}, Buffer.of(1), Buffer.of(2))), /abort/i)
})

test('a decisão de anexar considera arquivos presentes, formato, tamanho e resolução reais', () => {
  const file = { format: 'gif', original: 'imagem.png', size: 900, width: 300, height: 100 }
  const options = { files: 2, formats: ['gif'], maxBytes: 900, maxWidth: 300, maxHeight: 100 }
  assert.equal(attachmentLimit(file, [file], options), undefined)
  assert.match(attachmentLimit(file, [file, file], options), /Limite/)
  for (const [k, value, pattern] of [['formats',['png'], /Formato/], ['maxBytes',899,/excede/],
    ['maxWidth',299,/Largura/], ['maxHeight',99,/Altura/]]) {
    assert.match(attachmentLimit(file, [], { ...options, [k]: value }), pattern)
  }
})

test('a página File do Wikimedia é origem e a imagem integral está no proxy do DuckDuckGo', () => {
  const origin = 'https://commons.wikimedia.org/wiki/File:Sunset.jpg'
  const source = 'https://external-content.duckduckgo.com/iu/?u=' + encodeURIComponent(url)
  assert.deepEqual(imageSource(source, origin), { original: url, url, origin, thumbnail: false })
  assert.deepEqual(transferredLinks('<img src="' + source + '">', origin, true), [source])
  assert.deepEqual(transferredLinks('<a href="' + url + '"><img src="' + source + '"></a>', '', true), [url])
  assert.deepEqual(transferredLinks('<img src="' + source + '">', 'https://bing.com/images/search?mediaurl=' + encodeURIComponent(url), true), [url])
  assert.deepEqual(transferredLinks('', origin, false), [])
})

test('título respeita o controle subject da board sem apagar o rascunho', () => {
  const { parseFormOptions } = require('../dist-electron/electron/posting')
  const { emptyDraft, draftWithFormOptions } = require('../dist-electron/shared/composer')
  const parse = input => parseFormOptions('<form name="post" action="/post.php">'+input+'</form>')
  const draft = {...emptyDraft, subject:'Título', body:'Texto'}
  const enabled = parse('<input name=subject type=text maxlength=48>')
  assert.equal(enabled.subjectLimit,48)
  assert.equal(draftWithFormOptions(draft,enabled).subject,'Título')
  for (const field of ['', 'type=hidden', 'disabled', 'readonly','hidden']) {
    const options = parse(field ? '<input name=subject '+field+'>' : '')
    assert.equal(options.subject,false)
    assert.equal(draftWithFormOptions(draft,options).subject,'')
    assert.equal(draft.subject,'Título')
  }
})

const {bingResult,bingThumb,BingThumbnails} = require('../dist-electron/electron/bing-results')
const link = {href:'https://www.bing.com/images/search?view=detail&expw=420&exph=310',
  thumb:'https://th.bing.com/th/id/amostra',text:'GIF · 248 KiB',title:'Amostra'}
test('grade usa somente links públicos, identifica GIF, tamanho e resolução disponíveis', () => {
  const hit = bingResult({...link,href:link.href+'&mediaurl='+encodeURIComponent(url)+'&rurl=https%3A%2F%2Fsite.example.org%2F'})
  assert.deepEqual([hit.original,hit.origin,hit.format,hit.animated,hit.size,hit.width,hit.height],
    [url,'https://site.example.org/','gif',true,'248 KiB',420,310])
  assert.equal(bingResult({...link,href:link.href.replace('bing.com','bing.com.exemplo.org')}),undefined)
  assert.equal(bingResult({...link,href:'http://www.bing.com/images/search?view=detail'}),undefined)
})
test('miniatura sem original, link de CDN e URL bloqueada não são promovidos a original', () => {
  for (const value of ['',link.thumb,'https://1500chan.org/post.php','file:///tmp/foto.jpg','https://localhost.net@host.com/']) {
    const hit = bingResult({...link,href:link.href+'&mediaurl='+encodeURIComponent(value)})
    assert.equal(hit.original,undefined)
  }
  const proxied = 'https://th.bing.com/th/id/abc?riu='+encodeURIComponent(url)
  assert.equal(bingResult({...link,href:link.href+'&mediaurl='+encodeURIComponent(proxied)}).original,url)
  for (const thumb of ['https://imagens.example/arquivo.png','data:image/svg+xml;base64,QQ==',
    'data:image/png;base64,'+'A'.repeat(256*1024),'https://th.bing.com/th/?pid=ImgRaw']) {
    assert.equal(bingResult({...link,thumb}).thumb,'')
  }
})
test('miniaturas restringem também redirecionamentos, bytes e validade do identificador local', async () => {
  let calls = 0
  await assert.rejects(fetchImage(link.thumb,signal,()=>{},async()=>{
    calls++
    return response(302,{location:url})
  },bingThumb))
  assert.equal(calls,1)
  await assert.rejects(fetchImage(link.thumb,signal,()=>{},async()=>response(200,{},Buffer.alloc(384*1024+1)),bingThumb))
  const cache = new BingThumbnails('sessao')
  const key = cache.add(link.thumb)
  assert(!key.includes('bing.com'))
  cache.close()
  assert.equal((await cache.get(key)).status,404)
})
