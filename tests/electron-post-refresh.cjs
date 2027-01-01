// Após o build, executar com Electron headless. As confirmações são eventos IPC sintéticos.
const { app, BrowserWindow, ipcMain, session } = require('electron')
const { mkdtempSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const root = join(__dirname, '..')
const { emptyDraft } = require(join(root, 'dist-electron/shared/composer'))
app.setPath('userData', mkdtempSync('/tmp/sapo-post-read-'))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
const board = 'b', threadId = 100, postId = 102
const target = { board, threadId }
const post = id => ({ id, author: 'Teste', timestamp: Date.now(), subject: '', comment: [{ text: 'Teste' }], attachments: [] })
const op = post(threadId)
let scenario
function respond(name, get) {
  ipcMain.handle('chan:' + name, async () => ({ ok: true, value: await get() }))
}
respond('discover', () => ({ boards: [{ code: board, name: 'Teste' }], source: 'navigation' }))
respond('archive-list', () => ({ entries: [], bytes: 0 }))
respond('archive-covers', () => {})
respond('profiles', () => ({active:'principal', profiles:[{id:'principal',name:'Principal'}], archived:[]}))
respond('session-state', () => ({ state: 'ok', revision: 0 }))
respond('deletion-password-settings', () => ({ secure: false, defaultPassword: 'none' }))
respond('library-status', () => ({ configured:false }))
respond('download-folder', () => '')
respond('form-options', () => ({ email: [], files: 0, flags: [], formats: [] }))
respond('catalog', async () => {
  const s = scenario
  const count = s.confirmed ? ++s.catalog : 0
  if (count) await wait(s.catalogDelay)
  return [{ board, id: threadId, op, replies: Number(count > (s.staleCatalog || 0)), attachmentCount: 0 }]
})
respond('thread', async () => {
  const s = scenario
  const count = s.confirmed ? ++s.thread : 0
  if (count) {
    s.joinedOld = s.finished
    await wait(s.delay)
  } else if (s.slow) {
    s.started = true
    await wait(s.releaseAfter)
    s.finished = true
  }
  return { board, id: threadId, op, replies: count > s.stale ? [post(postId)] : [] }
})
async function run(s) {
  scenario = s
  const win = new BrowserWindow({ width: 1250, height: 800, webPreferences: {
    preload: join(root,'dist-electron/electron/preload.js'), sandbox: true, contextIsolation: true } })
  const wc = win.webContents
  const js = code => wc.executeJavaScript(code)
  async function until(expr) {
    for (let i = 0; i < 200; i++) {
      if (await js(expr)) return
      await wait(35)
    }
    throw Error('Tempo esgotado em ' + s.name + ' ' + expr)
  }
  await win.loadFile(join(root, 'dist/index.html'))
  await until("!!document.querySelector('.quick-settings')")
  await js(`localStorage.clear()
    for (const [key, value] of Object.entries(${JSON.stringify({
      tabs: s.newTab ? [{ board }] : [target], active: s.newTab ? 'b:' : 'b:' + threadId, interval:s.auto ? 15 : 0, 'catalog-interval': s.auto ? 30 : 0, 'catalog-collapsed':false
    })})) localStorage.setItem('chan.v2.'+key,JSON.stringify(value))`)
  await win.loadFile(join(root, 'dist/index.html'))
  await until("!!document.querySelector('.catalog-pane .card')")
  if (!s.newTab) await until("!!document.querySelector('#post-100')")
  assert.equal(await js("document.querySelector('.panel:not([hidden]) .auto-update').ariaPressed"), String(!!s.auto))
  await js(`window.earlyWarning = false
    new MutationObserver(() => {
      if (document.body.innerText.includes('indisponível nesta leitura')) window.earlyWarning = true
    }).observe(document.body, { subtree: true, childList: true })`)
  if (s.releaseAfter) {
    s.slow = true
    s.finished = false
    await js("document.querySelector('.panel:not([hidden]) [aria-label=Atualizar]').click()")
    for (let n = 0; n < 40 && !s.started; n++) await wait(10)
    assert.ok(s.started)
  }
  s.confirmed = true
  s.thread = s.catalog = 0
  wc.send('chan:posting-event', { state: 'confirmed', target, draft: emptyDraft, passwordSaved: true,
    post: { ...target, postId, created: false, date: Date.now(), excerpt: '' } })
  if (s.newTab) {
    await wait(150)
    assert.equal(await js("!!document.querySelector('#post-100')"), false)
  }
  if (s.leave) {
    await js("document.querySelector('[aria-label=Configurações]').click()")
    await until("!!document.querySelector('.settings-group')")
  }
  if (s.exhausted) {
    await until('window.earlyWarning')
    assert.equal(s.thread, 4)
    assert.equal(await js("!!document.querySelector('#post-102')"), false)
  } else {
    if (s.leave) {
      await until("!!document.querySelector('#post-102')")
      assert.equal(await js("!!document.querySelector('.settings-group')"), true)
    } else {
      await until("document.activeElement.id === 'post-102'")
    }
    await until("document.querySelector('.catalog-pane .card').innerText.includes('1 resposta')")
    if (s.releaseAfter) {
      assert.equal(s.joinedOld, false)
      await wait(s.releaseAfter + 50)
    }
    assert.equal(await js("window.earlyWarning"), false)
    assert.equal(s.thread, s.stale + 1)
    assert.equal(s.catalog, (s.staleCatalog || 0) + 1)
    if (!s.leave) assert.equal(await js("document.activeElement.id"), 'post-102')
  }
  console.log(s.name, 'GETs de fio e catálogo', s.thread, s.catalog)
  win.destroy()
}
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']}, (_,done)=>done({cancel:true}))
  for (const entry of [
    { name: 'fio primeiro', delay: 15, catalogDelay: 230, stale: 0 },
    { name: 'catálogo primeiro', delay: 180, catalogDelay: 15, stale: 0, auto: true },
    { name: 'primeiro JSON antigo', delay: 30, catalogDelay: 10, stale: 1 },
    { name: 'leitura em curso', delay: 20, catalogDelay: 10, stale: 0, releaseAfter: 600 },
    { name: 'aba nova', delay: 35, catalogDelay: 30, stale: 1, newTab: true },
    { name: 'catálogo antigo', delay: 20, catalogDelay: 15, stale: 0, staleCatalog: 1 },
    { name: 'duas leituras antigas', delay: 50, catalogDelay: 100, stale: 2, auto: true },
    { name: 'mudança de tela', delay: 95, catalogDelay: 10, stale: 1, leave: true },
    { name: 'ausência persistente', delay: 15, catalogDelay: 10, stale: 5, exhausted: true },
  ]) await run(entry)
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
