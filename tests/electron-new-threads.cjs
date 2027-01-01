// npm run build && node_modules/.bin/electron --headless --ozone-platform=headless tests/electron-new-threads.cjs
const { app, BrowserWindow, ipcMain, session } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const profile = mkdtempSync(join(tmpdir(), 'sapo-new-'))
app.setPath('userData', profile)
app.disableHardwareAcceleration()

const respond = (channel, get) => ipcMain.handle('chan:' + channel, (_, ...args) => ({ ok: true, value: get(...args) }))
const row = (id, timestamp = Date.now()) => ({
  board: 'b', id, op: { id, timestamp, author: 'Anon', subject: 'Fio ' + id, comment: [], attachments: [] },
  activity: id, replies: 0, attachmentCount: 0,
})
const rows = Array.from({ length: 24 }, (_, i) => row(i + 1))
respond('discover', () => ({ boards: [{ code: 'b', name: 'Teste' }], source: 'navigation' }))
respond('session-state', () => ({ state: 'ok', revision: 0 }))
respond('download-folder', () => profile)
respond('library-status', () => ({ configured: false }))
respond('archive-list', () => ({ entries: [], bytes: 0 }))
respond('archive-covers', () => {})
respond('deletion-password-settings', () => ({ secure: false, defaultPassword: 'none' }))
respond('catalog', () => rows)
respond('board-page', () => ({ board: 'b', page: 0, hasNext: false,
  threads: rows.map(item => ({ thread: { ...item, replies: [] }, totalReplies: 0 })) }))
respond('thread', (_, id) => ({ ...rows.find(item => item.id === id), replies: [] }))
ipcMain.handle('chan:form-options', () => ({ ok: false, error: 'Offline' }))

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }))
  const win = new BrowserWindow({ width: 1250, height: 800, frame: false, useContentSize: true,
    webPreferences: { preload: join(__dirname, '../dist-electron/electron/preload.js'), sandbox: true, contextIsolation: true } })
  win.setContentSize(1250, 800)
  win.show()
  const wc = win.webContents
  const js = expr => wc.executeJavaScript(`(() => {
    const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)]
    return ${expr}
  })()`)
  const click = async selector => { await js(`$(${JSON.stringify(selector)}).click()`); await wait(100) }
  const until = async expr => {
    for (let i = 0; i < 80; i++) { if (await js(`Boolean(${expr})`)) return; await wait(60) }
    throw Error('Ausente: ' + expr)
  }
  await win.loadFile(join(__dirname, '../dist/index.html'))
  await until("$('.card')")
  assert.equal(await js("$('.new-card')"), null)
  await js(`Object.entries({
    tabs: [{board:'b'}, {board:'@overboard'}], active:'b:', 'overboard-boards':['b'],
    'new-threads':{'b:':[1,2,3]}, known:{'b:':[1,2,3]}, 'catalog-collapsed':true
  }).forEach(([key,value]) => localStorage.setItem('chan.v2.' + key, JSON.stringify(value)))`)
  wc.reload()
  await until("$('.panel .card') && !$('.catalog-pane') && document.hasFocus() && !document.hidden && innerWidth === 1250")
  assert.equal(await js("$('.new-card') || localStorage.getItem('chan.v2.new-threads')"), null)
  rows.unshift(row(99))
  const refresh = '.panel:not([hidden]) [aria-label="Atualizar"]'
  await click(refresh)
  await until("$('.new-card') && all('.tab .unread-count').length === 2")
  const counts = () => js("all('.tab .unread-count').map(el => el.textContent)")
  await click('.quick-settings')
  await click('.theme-trigger')
  await js("$('.theme-list [data-theme-id=miku]').dispatchEvent(new PointerEvent('pointermove',{bubbles:true}))")
  await wait(2150)
  assert.deepEqual(await counts(), ['1', '1'])
  await click('.quick-settings')
  assert.equal(await js('document.documentElement.dataset.theme'), 'sapodesk')
  const settings = '[aria-label="Configurações"]'
  await wait(950)
  await click(settings)
  await wait(2150)
  assert.deepEqual(await counts(), ['1', '1'])
  const duration = "all('.settings-group:first-child select').at(-1)"
  assert.equal(await js(duration + '.value'), '30')
  assert.deepEqual(await js(`Array.from(${duration}.options, option => option.value)`), ['15', '30', '60', '120', '0'])
  const setDuration = value => js(`(() => {
    const select = ${duration}
    select.value = '${value}'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await setDuration(0)
  await until("!$('.new-card') && !$('.tab .unread-count')")
  await setDuration(60)
  await until("$('.new-card')")
  await click(settings)
  // Deixar 40% do cartão abaixo do cabeçalho fixo. O intervalo anterior não se acumula.
  await js(`(() => {
    const panel = $('.panel:not([hidden])'), card = $('.new-card').getBoundingClientRect()
    panel.scrollTop += card.top - panel.querySelector('.toolbar').getBoundingClientRect().bottom + card.height * 0.6
  })()`)
  await wait(2150)
  assert.deepEqual(await counts(), ['1', '1'])
  await js("$('.panel:not([hidden])').scrollTop = 0")
  await wait(1050)
  win.minimize()
  await until("document.hidden")
  await wait(2150)
  assert.deepEqual(await counts(), ['1', '1'])
  win.restore()
  win.focus()
  await until("!document.hidden && document.hasFocus()")
  await wait(1200)
  assert.deepEqual(await counts(), ['1', '1'])
  await until("!$('.new-card') && !$('.tab .unread-count')")
  rows.unshift(row(100), row(101))
  await click(refresh)
  await click('[aria-label="Mostrar catálogo lateral"]')
  await until("all('.catalog-pane .new-card').length === 2")
  await click('.tab:nth-child(2) .tab-label')
  await until("all('.overboard .new-card').length === 2")
  await click('.overboard .board-view-switch button')
  await until("all('.overboard .board-thread-heading .state-label').length === 2")
  await click('.catalog-pane [data-thread="101"]')
  assert.deepEqual(await counts(), ['1', '1'])
  await click('.tab:first-child .tab-label')
  await click('.panel:not([hidden]) .board-view-switch button')
  await until("$('.panel:not([hidden]) .board-thread-heading .state-label')")
  await js("$('.tab.selected').dispatchEvent(new MouseEvent('contextmenu',{ bubbles:true }))")
  await until("$('.context-popup')")
  await js("all('.context-popup button').find(el => el.textContent.includes('Marcar todos como vistos')).click()")
  await until("!$('.new-card') && !$('.board-thread-heading .state-label') && !$('.tab .unread-count')")
  wc.reload()
  await until("$('.catalog-pane [data-thread=\"101\"]') && $('.board-reading')")
  assert.equal(await js("localStorage.getItem('chan.v2.new-thread-minutes')"), '60')
  assert.deepEqual(await counts(), [])
  assert.equal(await js("$('.new-card')"), null)
  console.log('Novidades no Electron OK')
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
