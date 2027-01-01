// npm run build && node_modules/.bin/electron --headless --ozone-platform=headless tests/electron-updates.cjs
const { app, BrowserWindow, ipcMain, protocol, session } = require('electron')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const profile = mkdtempSync(join(tmpdir(), 'sapodesk-042c2-'))
app.setPath('userData', profile)
app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'chan-media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

const post = id => ({ id, author: 'Anônimo', subject: id === 100 ? 'Árvore de Natal' : '',
  ...(id === 110 ? { embedded: true, embed: { provider: 'youtube', id: 'ABcdefgh123' } } : {}),
  timestamp: Date.now(), comment: [{ text: 'Papai Noel', styles: ['bold'] }, { text: ' elfo', href: 'https://example.org/elfo' }],
  attachments: id === 100 ? [{ kind: 'image', url: 'chan-media://1500chan/pc/src/test.png',
    thumbnail: 'chan-media://1500chan/pc/thumb/test.png', name: 'elfo.png', width: 52, height: 52 },
    { kind: 'image', url: 'chan-media://1500chan/pc/src/test-1.png',
      thumbnail: 'chan-media://1500chan/pc/thumb/test-1.png', name: 'segunda.png' }] : [] })
let total = 25
let catalogCalls = 0
let threadCalls = 0
let extra = false
let fail = false
function respond(channel, get) {
  ipcMain.handle('chan:' + channel, (_, ...args) => ({ ok: true, value: get(...args) }))
}
respond('archive-list', () => ({ entries: [], bytes: 0 }))
respond('archive-covers', () => {})
respond('discover', () => ({ boards: [{ code: 'pc', name: 'Informática' }], source: 'navigation' }))
respond('session-state', () => ({ state: 'ok', revision: 0 }))
respond('profiles', () => ({ active: 'principal', profiles: [{ id: 'principal', name: 'Principal' }], archived: [] }))
respond('deletion-password-settings', () => ({ secure: false, defaultPassword: 'none' }))
respond('download-folder', () => profile)
respond('library-status', () => ({ configured: false }))
ipcMain.handle('chan:form-options', () => ({ ok: false, error: 'Offline' }))
respond('catalog', board => {
  catalogCalls++
  return Array.from({ length: extra ? 22 : 21 }, (_, i) => {
    const id = extra && !i ? 500 : 100 + (extra ? i - 1 : i) * 10
    return { board, id, op: post(id), replies: total, attachmentCount: 1, activity: 1000 - i }
  })
})
ipcMain.handle('chan:thread', (_, board, id) => {
  threadCalls++
  if (fail) return { ok: false, error: 'Falha temporária' }
  const replies = Array.from({ length: total }, (_, i) => post(id + i + 1))
  if (id === 100 && total > 26) replies[26].attachments = [{kind:'image', name:'amostra.gif',
    url:'chan-media://1500chan/pc/src/test.gif', thumbnail:'chan-media://1500chan/pc/thumb/test.gif'}]
  if (id === 100 && total > 26) replies[26].comment = [
    { text: '>>101', quote: { board, threadId: id, postId: 101 } }, { text: ' guirlanda que enfeitou' }]
  return { ok: true, value: { board, id, op: post(id), replies } }
})

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }))
  let restricted = true
  let originals = 0
  let covers = 0
  respond('media-status', address => restricted && address.endsWith('test-1.png') ? 'verification' : undefined)
  protocol.handle('chan-media', request => {
    if (request.url.startsWith('chan-media://youtube/')) covers++
    if (request.url.includes('/src/')) originals++
    if (request.url.endsWith('.gif')) return new Response(Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAAKAAAALAAAAAABAAEAAAIBRAAh+QQACgAAACwAAAAAAQABAAACAUwAOw==','base64'),
      { headers: { 'Content-Type': 'image/gif', 'Access-Control-Allow-Origin': '*' } })
    if (restricted && request.url.endsWith('/src/test-1.png')) return new Response(null, { status: 428 })
    return new Response(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    { headers: { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' } })
  })
  const win = new BrowserWindow({ width: 1250, height: 800, useContentSize: true, frame: false,
    webPreferences: { preload: join(__dirname, '../dist-electron/electron/preload.js'), sandbox: true, contextIsolation: true } })
  win.setContentSize(1250, 800)
  const wc = win.webContents
  const js = code => wc.executeJavaScript('(() => {const $ = s => document.querySelector(s); return ' + code + '})()')
  const click = async selector => { await js('$(' + JSON.stringify(selector) + ').click()'); await wait(110) }
  const until = async expr => {
    for (let i = 0; i < 350; i++) { if (await js('Boolean(' + expr + ')')) return; await wait(100) }
    throw Error('Ausente: ' + expr)
  }
  const check = async (width, height, name) => {
    win.setContentSize(width, height)
    await wait(240)
    assert.deepEqual(await js('[innerWidth,innerHeight]'), [width, height])
    writeFileSync(join(profile, name + '.png'), (await wc.capturePage()).toPNG())
    assert.deepEqual(await js(`[...document.querySelectorAll('.manager,.panel:not([hidden]),.toolbar,.catalog-pane-scroll,.toolbar-actions,.event-row')].filter(el=>el.scrollWidth > el.clientWidth+1).map(el=>el.className)`), [])
  }
  await win.loadFile(join(__dirname, '../dist/index.html'))
  await until("$('.card')")
  await until("$('.catalog-pane [data-thread=\"110\"] img')?.naturalWidth")
  await js(`localStorage.setItem('chan.v2.youtube-covers','false')`)
  await js(`localStorage.setItem('chan.v2.personal-posts', JSON.stringify([{board:'pc', threadId:100,postId:101,date:1,excerpt:'meu post'}]))`)
  await js(`localStorage.setItem('chan.v2.tabs', JSON.stringify([{board:'pc'}, {board:'pc',threadId:100}]))`)
  await js(`localStorage.setItem('chan.v2.active', JSON.stringify('pc:100'))`)
  catalogCalls = 0
  covers = 0
  wc.reload()
  await until("$('.post') && $('.card')")
  assert.equal(catalogCalls, 1)
  assert.equal(covers, 0)
  await click('.catalog-pane .youtube-cover .cover-request')
  await until(`$('.catalog-pane [data-thread="110"] img')?.naturalWidth`)
  assert.equal(covers, 1)
  assert.equal(await js("$('.tab.selected').innerText.includes('Catálogo')"), false)
  assert.equal(await js("$('.post .comment').textContent"), 'Papai Noel elfo')
  await click('.tab:first-child .tab-label')
  await click('.panel:not([hidden]) .contextual-bell')
  await click('.tab:nth-child(2) .tab-label')
  await click('[aria-label="Configurações"]')
  await click('[aria-label="Exibir Código na barra"]')
  await js(`[...document.querySelectorAll('label')].find(el=>el.innerText.includes('Animar GIFs')).querySelector('input').click()`)
  await js(`[...document.querySelectorAll('label')].find(el=>el.innerText.includes('Carregar capas do YouTube')).querySelector('input').click()`)
  await js(`[...document.querySelectorAll('label')].find(el=>el.innerText.includes('Remover filtros natalinos')).querySelector('input').click()`)
  await js(`(() => {
    const selects = [...document.querySelectorAll('.settings-group label')]
      .filter(label => label.textContent.includes('Atualização automática de'))
      .map(label => label.querySelector('select'))
    for (const [i, el] of [...selects].entries()) {
      el.value = i === 0 ? '15' : '30'
      el.dispatchEvent(new Event('change',{ bubbles: true }))
    }
  })()`)
  await click('[aria-label="Configurações"]')
  assert.ok(await js(`$('.panel:not([hidden]) .format-buttons [aria-label="Código"]') !== null`))
  assert.equal(await js("$('.post .comment').textContent"), 'admin elfo')
  assert.equal(await js("$('.card h2').textContent"), 'thread')
  await js(`getSelection().selectAllChildren($('.post .comment .fmt-bold'))`)
  await click('[aria-label="Citar post #100"]')
  assert.match(await js("$('.panel:not([hidden]) .compose-text').value"), /Papai Noel/)
  assert.equal(originals, 0)
  await click('.post .media-button')
  await until("$('.expanded .original-image')")
  await click('[aria-label="Abrir segunda.png"]')
  await until("$('.media-status')?.textContent.includes('Verificação necessária')")
  assert.ok(await js("$('.attachment:nth-child(2) img').naturalWidth > 0"))
  restricted = false
  wc.send('chan:session-event', { state: 'restored', revision: 1, windowOpen: false })
  await until("document.querySelectorAll('.expanded .original-image').length === 2")
  assert.equal(originals, 3)
  await click('.panel:not([hidden]) .toolbar .primary')
  await js(`(() => {const el = $('.panel:not([hidden]) .compose-text'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Papai Noel'); el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait(150)
  await js("$('.panel:not([hidden])').scrollTop=800")
  await wait(200)
  const top = await js("$('.panel:not([hidden])').scrollTop")
  total++
  await until("$('#post-126')")
  assert.equal(threadCalls, 2)
  assert.equal(await js("$('.panel:not([hidden])').scrollTop"), top)
  assert.equal(await js("$('.panel:not([hidden]) .compose-text').value"), 'Papai Noel')
  assert.equal(await js("document.querySelectorAll('.expanded .original-image').length"), 2)
  assert.equal(originals, 3)
  extra = true
  await js("$('.catalog-pane-scroll').scrollTop=360")
  await wait(120)
  const cardTop = await js("$('.catalog-pane [data-thread=\"150\"]').getBoundingClientRect().top")
  await until("$('.new-card') && $('.bell-count')")
  assert.equal(catalogCalls, 2)
  assert.ok(Math.abs(await js("$('.catalog-pane [data-thread=\"150\"]').getBoundingClientRect().top") - cardTop) < 2)
  assert.ok(await js("JSON.parse(localStorage.getItem('chan.v2.positions'))['pc:100'].seen.includes(109)"))
  if (await js("!!$('.composer-float')")) await click('[aria-label="Minimizar rascunho"]')
  await check(1250, 800, 'leitor')
  await check(690, 650, 'compacto')
  await click('.panel:not([hidden]) .auto-update')
  assert.equal(await js("$('.catalog-pane .auto-update').ariaPressed"), 'true')
  await click('.tab.selected .tab-close')
  total++
  const previous = threadCalls
  wc.reload()
  await until("$('.bell-count')?.textContent === '2'")
  assert.equal(threadCalls, previous + 1)
  await until(`$('.catalog-pane [data-thread="110"] img')?.naturalWidth`)
  assert.equal(await js("localStorage.getItem('chan.v2.catalog-interval')"), '30')
  assert.equal(await js("localStorage.getItem('chan.v2.interval-last')"), '15')
  await click('[aria-label="Notificações"]')
  await click('.notification-all')
  await until("$('.mine') && $('.event-row').textContent.includes('puta que pariu')")
  assert.ok(await js(`$('.mine').textContent.includes('admin elfo')`))
  await until(`$('.event-snippet img')?.src.startsWith('blob:')`)
  assert.equal(await js("$('.event-snippet img').offsetWidth"), 44)
  await check(690, 650, 'central')
  await check(1250, 800, 'central-ampla')
  await click('.notification-tools input')
  await click('.event-row .ghost')
  assert.equal(await js("document.querySelectorAll('.event-row').length"), 1)
  await click('.notification-tools input')
  await click('.event-row .ghost')
  await click('.event-row .text-link')
  await until("document.activeElement.id === 'post-127'")
  assert.equal(await js("$('.bell-count').textContent"), '1')
  assert.equal(await js("$('.panel:not([hidden]) .auto-update').ariaPressed"), 'false')
  assert.equal(await js("$('.panel:not([hidden]) .compose-text').value"), 'Papai Noel')
  fail = true
  await click('.panel:not([hidden]) [aria-label="Atualizar"]')
  assert.ok(await js("!!$('#post-127') && !!$('[role=alert]')"))
  console.log('Electron OK', profile)
  app.exit(0)
}).catch(error => { console.error(error, profile); app.exit(1) })
