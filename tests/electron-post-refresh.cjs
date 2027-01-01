// Após o build, executar com Electron headless. As confirmações são eventos IPC sintéticos.
const { app, BrowserWindow, ipcMain, session } = require('electron')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const root = join(__dirname, '..')
const { emptyDraft } = require(join(root, 'dist-electron/shared/composer'))
const { createPosting } = require(join(root, 'dist-electron/electron/posting'))
const { evaluateSiteRequest } = require(join(root, 'dist-electron/electron/adapter'))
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
const formOptions = () => ({ email: [], files: 1, flags: [], formats: [], spoiler: true })
respond('form-options', formOptions)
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

async function runFlood() {
  scenario = { confirmed: false, stale: 0 }
  const win = new BrowserWindow({ width: 690, height: 650, webPreferences: {
    preload: join(root, 'dist-electron/electron/preload.js'), sandbox: true, contextIsolation: true } })
  const wc = win.webContents
  const js = code => wc.executeJavaScript(code)
  async function until(expr) {
    for (let i = 0; i < 100; i++) {
      if (await js(expr)) return
      await wait(35)
    }
    throw Error('Tempo esgotado no teste de flood: ' + expr)
  }
  const file = { id: 'synthetic', original: 'amostra.png', mime: 'image/png', size: 8 }
  const draft = { ...emptyDraft, body: 'Rascunho preservado', spoiler: true, mediaMode: 'file', files: [file] }
  const filePath = join(app.getPath('userData'), file.original)
  writeFileSync(filePath, 'simulado')
  const isolated = session.fromPartition('posting-fixture')
  const origin = 'https://1500chan.org'
  let official, shown = 0, opened = 0, submissions = 0, attempts = 0
  let mode = 'flood'
  const posting = createPosting(app.getPath('userData'), async () => formOptions(), (url, hidden) => {
    opened++
    official = new BrowserWindow({ show: !hidden, webPreferences: { session: isolated } })
    official.on('show', () => shown++)
    return { window: official, loaded: official.loadURL(url) }
  }, async () => ({ info: file, path: filePath }), event => wc.send('chan:posting-event', event))
  ipcMain.handle('chan:publish', async (_event, target, draft, password) => {
    attempts++
    await posting.review(target, draft, password, true)
    return { ok: true }
  })
  isolated.webRequest.onBeforeRequest((details, callback) => callback({
    cancel: new URL(details.url).origin !== origin || !!evaluateSiteRequest(details, posting.allowPostRequest).cancel,
  }))
  await isolated.protocol.handle('https', async request => {
    if (request.method === 'POST') {
      submissions++
      const fields = await request.formData()
      assert.equal(fields.get('body'), draft.body)
      assert.equal(fields.get('file').name, file.original)
      assert.equal(await fields.get('file').text(), 'simulado')
      assert.equal(fields.get('spoiler'), 'on')
      return Response.json({ error: mode === 'flood'
        ? '<h2>N&atilde;o Floode!</h2><p>Aguarde <b>30 segundos</b> &amp; tente novamente.</p><script>alert(1)</script><img src="/externo.png">'
        : '<p>Arquivo <b>inválido</b>.</p><div>Use outro formato.</div>' })
    }
    assert.equal(new URL(request.url).pathname, '/b/res/100.html')
    return new Response(`<form name="post" action="/post.php" method="post">
      <input name="board" type="hidden" value="b"><input name="thread" type="hidden" value="100">
      <textarea name="body"></textarea><input name="file" type="file">
      <input name="spoiler" type="checkbox"><input name="password" type="password">
      ${mode === 'verify' ? '<input name="captcha">' : ''}
      <button name="post" type="submit">Enviar</button>
    </form><script>
    const handlers = {}
    window.jQuery = () => ({ on(name, handler) { handlers[name.split('.')[0]] = handler } })
    document.forms.post.addEventListener('submit', async event => {
      event.preventDefault()
      const settings = { type: 'POST', url: '/post.php', data: new FormData(event.target) }
      const xhr = {}
      handlers.ajaxSend(null, xhr, settings)
      const response = await fetch(settings.url, { method: 'POST', body: settings.data })
      Object.assign(xhr, { status: response.status, responseJSON: await response.json(),
        getResponseHeader: name => response.headers.get(name) })
      handlers.ajaxComplete(null, xhr, settings)
    })
    </script>`, { headers: { 'Content-Type': 'text/html' } })
  })
  const publish = '.composer-inline .composer-footer .primary'
  const saved = "JSON.parse(localStorage.getItem('chan.v2.drafts'))['b:100']"
  await win.webContents.session.clearStorageData({ storages: ['localstorage'] })
  await win.loadFile(join(root, 'dist/index.html'))
  await until("localStorage.getItem('chan.v2.theme') !== null")
  await js(`for (const [key, value] of Object.entries(${JSON.stringify({
    tabs: [target], active: 'b:100', drafts: { 'b:100': draft }, interval: 0, 'catalog-interval': 0,
    theme: 'yotsuba', 'theme-entire': true,
  })})) localStorage.setItem('chan.v2.' + key, JSON.stringify(value))`)
  await win.loadFile(join(root, 'dist/index.html'))
  await until(`document.querySelector('${publish}')?.disabled === false`)
  for (const close of ['button', 'Escape', 'backdrop']) {
    await js(`document.querySelector('${publish}').click()`)
    await until("document.querySelector('.flood-dialog[open] img')?.naturalWidth === 1902")
    assert.equal(await js("document.querySelector('.flood-dialog h2').textContent"), 'Não Floode')
    assert.equal(await js("document.documentElement.dataset.theme"), 'yotsuba')
    assert.match(await js("getComputedStyle(document.querySelector('.flood-dialog')).backgroundColor"), /^color\(srgb /)
    assert.equal(await js("document.querySelector('.flood-dialog img').getBoundingClientRect().width"), 220)
    assert.match(await js("document.querySelector('.flood-dialog').innerText"), /Aguarde 30 segundos & tente novamente\./)
    assert.equal(await js("document.querySelectorAll('.flood-dialog > p').length"), 1)
    assert.equal(await js("document.querySelector('.flood-dialog').innerText.includes('alert(1)')"), false)
    assert.equal(await js("!![...document.querySelectorAll('.composer-inline, .app-toast-stack')].find(node => /Não Floode|30 segundos/.test(node.textContent))"), false)
    assert.equal(official.isDestroyed(), true)
    assert.equal(shown, 0)
    assert.deepEqual(await js(saved), draft)
    assert.equal(await js("document.querySelector('.composer-inline .draft-file strong').innerText"), file.original)
    if (close === 'button') await js("document.querySelector('.flood-dialog button').click()")
    else if (close === 'Escape') {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    } else {
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 4, y: 4, button: 'left', clickCount: 1 })
    }
    await until("!document.querySelector('.flood-dialog')")
    if (close === 'button') win.setSize(1250, 800)
  }
  await wait(2600) // Inclui a janela de fallback do envio direto.
  assert.deepEqual([attempts, opened, submissions, shown], [3, 3, 3, 0])
  mode = 'error'
  await js(`document.querySelector('${publish}').click()`)
  await until("document.querySelector('.composer-inline').innerText.includes('Arquivo inválido.')")
  assert.equal(await js("document.querySelector('.composer-inline').innerText.includes('Use outro formato.')"), true)
  assert.equal(official.isVisible(), true)
  official.close()
  await until("document.querySelector('.composer-inline').innerText.includes('janela fechou')")
  mode = 'verify'
  await js(`document.querySelector('${publish}').click()`)
  await until("document.querySelector('.composer-inline').innerText.includes('exige revisão ou verificação')")
  assert.equal(official.isVisible(), true)
  assert.equal(submissions, 4)
  official.close()
  win.destroy()
  console.log('Flood, X/Escape/clique externo, rascunho, anexos, erro comum e revisão oficial')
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
  await runFlood()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
