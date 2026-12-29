// Electron headless após build. Main, guarda de origem, parser e preload reais.
// Nenhum pedido à rede ou ao navegador do sistema.
const { app, ipcMain, session, shell } = require('electron')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const { PARTITION } = require('../dist-electron/shared/site')

const profile = mkdtempSync(join(tmpdir(), 'sapo-links-'))
app.setPath('userData', profile)
app.setPath('sessionData', profile)
const opened = []
const browser = async url => { opened.push(url) }
shell.openExternal = browser
assert.equal(shell.openExternal, browser)
const address = 'https://example.org/guia?area=foto&modo=lua#inicio'
const http = 'http://example.org:8080/luz'
const op = { no: 5188, name: 'Anônimo', sub: 'Fotografia noturna', time: 1798560000, replies: 3,
  com: 'Alguma dica para fotografar o céu à noite? Achei este <a href="' +
    address.replace('&', '&amp;') + '">guia de exposição</a> para começar.' }
const posts = [op,
  { no: 7467, name: 'Lua', time: 1798560120, com:
    '<a href="#5188">&gt;&gt;5188</a><br>Use um tripé e confira a <a href="' + http + '">tabela de luz</a>.' },
  { no: 7541, name: 'Anônimo', time: 1798560180, com:
    '<span class="quote">&gt;&gt;13875434</span><br>Esse número aparece como texto.' },
  { no: 9225, name: 'Lua', time: 1798560240, com:
    '<a href="#7467">&gt;&gt;7467</a><br>Também encontrei uma <a href="javascript:alert(1)">referência antiga</a>.' },
]
require('../dist-electron/electron/media-transport').createManualSessionFetch = () => async address => {
  const path = new URL(address).pathname
  if (path === '/') return new Response('<a href="/teste/">Testes</a>')
  if (path === '/teste/catalog.json') return Response.json([{ threads: [op] }])
  if (path === '/teste/res/5188.json') return Response.json({ posts })
  return new Response('Indisponível', { status: 404 })
}
require('../dist-electron/electron/posting').createPosting = () => ({
  encryption: () => false, options: async () => ({ email: [], files: 0, flags: [], formats: [] }),
})

let handler
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, callback) => {
  if (channel === 'chan:open-comment-link') handler = callback
  handle(channel, callback)
}
app.once('browser-window-created', (_, window) => {
  for (const partition of [session.defaultSession, session.fromPartition(PARTITION)]) {
    partition.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }))
  }
  window.setContentSize(1250, 800)
  const wc = window.webContents
  wc.once('did-finish-load', () => {
    verify(wc).then(() => { console.log('Electron links OK', opened); app.exit(0) })
      .catch(error => { console.error(error); app.exit(1) })
  })
})
require('../dist-electron/electron/main')

async function verify(wc) {
  const js = expr => wc.executeJavaScript('(() => { const $ = s => document.querySelector(s); return ' + expr + ' })()')
  async function until(expr) {
    for (let i = 0; i < 100; i++) {
      if (await js('Boolean(' + expr + ')')) return
      await wait(50)
    }
    throw Error('Não apareceu ' + expr)
  }
  const position = selector => js(`(() => {
    const rect = $('${selector}').getBoundingClientRect()
    return { x: Math.round(rect.left + 4), y: Math.round(rect.top + rect.height / 2), end: Math.floor(rect.right - 2) }
  })()`)
  const mouse = (type, { x, y }) => wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
  const active = wc.getURL()
  const first = '#post-5188 .fmt-link', second = '#post-7467 .fmt-link'
  await until("$('.card .fmt-link')")
  await js("$('.card').click()")
  await until(`$('${first}') && $('${second}')`)
  assert.equal(await js("window.chan.openCommentLink || window.chan.openExternal || null"), null)
  assert.deepEqual(await js(`[...document.querySelectorAll('.post .comment [role=link]')].map(el => [el.textContent, el.title])`),
    [['guia de exposição', address], ['tabela de luz', http]])
  assert.equal(await js("$('#post-7541 .comment').querySelector('[role=link],.quote')"), null)
  const point = await position(first)
  mouse('mouseMove', point)
  await js(`$('${first}').focus()`)
  await js(`$('${first}').click()`)
  await js(`$('${second}').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
  await wait(100)
  assert.deepEqual(opened, [])
  if (process.env.SAPO_LINK_SHOT) writeFileSync(process.env.SAPO_LINK_SHOT, (await wc.capturePage()).toPNG())

  // Arrastar dentro do rótulo não dispara a abertura. O clique do número pode citar a seleção.
  mouse('mouseDown', point)
  for (let x = point.x + 4; x < point.end; x += 4) mouse('mouseMove', { x, y: point.y })
  mouse('mouseUp', { x: point.end, y: point.y })
  await wait(80)
  const selected = await js('getSelection().toString()')
  assert.match(selected, /de expos/)
  await js("$('#post-5188 .post-number').click()")
  await until("$('.composer-float .compose-text') || $('.composer-inline .compose-text')")
  assert.equal(await js('document.activeElement.value'), '>>5188\n>' + selected + '\n')
  assert.deepEqual(opened, [])
  await js("getSelection().removeAllRanges()")

  const proof = await js(`$('${first}').dataset.commentLink`)
  assert.ok(proof)
  for (const event of [{ sender: {}, senderFrame: wc.mainFrame }, { sender: wc, senderFrame: { url: active } }]) {
    assert.match((await handler(event, address, proof)).error, /Origem/)
  }
  const reader = { sender: wc, senderFrame: wc.mainFrame }
  await js("history.replaceState(null, '', '#origem-invalida')")
  assert.match((await handler(reader, address, proof)).error, /Origem/)
  await js(`history.replaceState(null, '', ${JSON.stringify(active)})`)
  assert.equal((await handler(reader, 'https://outro.example/', proof)).ok, false)
  assert.equal((await handler(reader, address, 'inválido')).ok, false)
  assert.deepEqual(opened, [])

  const click = await position(first)
  mouse('mouseMove', click)
  mouse('mouseDown', click)
  mouse('mouseUp', click)
  await wait(100)
  assert.deepEqual(opened, [address])
  await js(`$('${second}').focus()`)
  for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'Enter' })
  await wait(100)
  assert.deepEqual(opened, [address, http])
  await js("$('#post-9225 .comment .quote').click()")
  await until("document.activeElement.id === 'post-7467'")
  assert.equal(wc.getURL(), active)
  assert.deepEqual(opened, [address, http])
}
