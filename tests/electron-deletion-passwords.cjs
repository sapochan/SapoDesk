// Run after building Electron, with an unlocked OS keyring.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const electron = require('electron')
if (typeof electron === 'string') {
  const profile = mkdtempSync(join(tmpdir(), 'sapo-senhas-'))
  try {
    for (const mode of ['publish', 'restart']) {
      execFileSync(electron, ['--headless', '--ozone-platform=headless', '--password-store=gnome-libsecret',
        __filename, mode, profile], { stdio: 'inherit', timeout: 20000 })
    }
  } finally { rmSync(profile, { recursive: true, force: true }) }
  console.log('Senhas de exclusão verificadas após reinício completo do Electron.')
} else {
  run().then(() => electron.app.exit(0), error => {
    console.error(error)
    electron.app.exit(1)
  })
}

async function run() {
  const { app, BrowserWindow, ipcMain, safeStorage, session } = electron
  const { createPosting } = require('../dist-electron/electron/posting.js')
  const { createDeletion } = require('../dist-electron/electron/deletion.js')
  const { evaluateSiteRequest } = require('../dist-electron/electron/adapter.js')
  const { emptyDraft } = require('../dist-electron/shared/composer.js')
  const [mode, profile] = process.argv.slice(-2)
  app.setName('SapoDesk Password Test')
  app.setPath('userData', profile)
  await app.whenReady()
  const origin = 'https://1500chan.org'
  const draft = { ...emptyDraft, body: 'Publicação sintética' }
  const cases = [
    { target: { board: 'pc' }, id: 50, staged: 'senha-inicial', edited: 'senha-editada', kind: 'thread' },
    { target: { board: 'pc', threadId: 50 }, id: 51, staged: 'senha-resposta', kind: 'attachments' },
    { target: { board: 'b' }, id: 50, staged: 'senha-outra-board', kind: 'thread' },
    { target: { board: 'b', threadId: 50 }, id: 53, staged: '', kind: 'post' },
  ]
  const legacy = { board: 'pc', threadId: 50, postId: 52, kind: 'post' }
  const oldPassword = 'senha-legada'
  const digest = password => createHash('sha256').update(password).digest('hex')
  const historyPath = join(profile, 'synthetic-history.json')
  const isolated = session.fromPartition('mock')
  let active, window, finish
  const sentPasswords = []
  const posting = createPosting(profile, async () => assert.fail('Consulta inesperada'), (url, hidden) => {
    window = new BrowserWindow({ show: !hidden, webPreferences: {
      session: isolated, preload: join(__dirname, '../dist-electron/electron/posting-preload.js'),
    } })
    return { window, loaded: window.loadURL(url) }
  }, async () => assert.fail('Anexo inesperado'), event => {
    if (event.state === 'confirmed') finish(event)
  })
  assert.ok(posting.encryption(), 'O teste requer um chaveiro seguro desbloqueado')
  ipcMain.on('chan:official-post-confirmation', (event, token, result, password) => {
    if (event.senderFrame === event.sender.mainFrame &&
        new URL(event.senderFrame.url).origin === origin) posting.confirm(event.sender.id, origin, token, result, password)
  })
  isolated.webRequest.onBeforeRequest((details, callback) => {
    const { cancel } = evaluateSiteRequest(details, posting.allowPostRequest)
    callback({ cancel: !!cancel || new URL(details.url).origin !== origin })
  })
  await isolated.protocol.handle('https', async request => {
    const item = active
    if (request.method === 'POST') {
      const fields = await request.formData()
      sentPasswords.push(fields.get('password'))
      const thread = item.target.threadId ?? item.id
      return Response.json({ id: item.id, redirect: '/' + item.target.board + '/res/' + thread + '.html#' + item.id })
    }
    return new Response(`<form name="post" action="/post.php" method="post">
      <input name="board" type="hidden" value="${item.target.board}">
      <input name="thread" type="hidden" value="${item.target.threadId ?? ''}">
      <textarea name="body"></textarea><input name="no_country" type="checkbox"><input name="password" type="password" maxlength="18">
      <button name="post" type="submit">Enviar</button>
      </form><script>
      const handlers = {}
      window.jQuery = () => ({ on(name, handler) { handlers[name.split('.')[0]] = handler } })
      document.forms.post.addEventListener('submit', async event => {
        event.preventDefault()
        const xhr = {}
        const settings = { type: 'POST', url: '/post.php', data: new FormData(event.target) }
        handlers.ajaxSend(null, xhr, settings)
        const response = await fetch(settings.url, { method: 'POST', body: settings.data })
        handlers.ajax_after_post(null, await response.json())
      })
      </script>`, { headers: { 'Content-Type': 'text/html' } })
  })

  if (mode === 'publish') {
    writeFileSync(join(profile, 'senha-exclusao.bin'), safeStorage.encryptString(oldPassword), { mode: 0o600 })
    const history = []
    for (const item of cases) {
      active = item
      const confirmed = new Promise(resolve => { finish = resolve })
      if (item.edited) {
        await posting.review(item.target, draft, item.staged, true)
        await window.webContents.executeJavaScript(`
          document.forms.post.elements.password.value = ${JSON.stringify(item.edited)}
          document.forms.post.requestSubmit()
        `)
      } else await posting.review(item.target, draft, item.staged, false, true)
      const event = await confirmed
      assert.equal(event.passwordSaved, true)
      const sent = sentPasswords.at(-1)
      if (item.staged) assert.equal(sent === (item.edited ?? item.staged), true, 'Senha enviada no formulário simulado')
      else assert.equal(/^[\w-]{16}$/.test(sent), true, 'Senha gerada para o formulário vazio')
      assert.equal(JSON.stringify(event).includes(sentPasswords.at(-1)), false)
      history.push(event.post)
      const path = join(profile, 'senhas-exclusao', Buffer.from(item.target.board).toString('hex') + '-' + item.id + '.bin')
      assert.equal(readFileSync(path).includes(sentPasswords.at(-1)), false)
    }
    writeFileSync(historyPath, JSON.stringify({ history: [...history, legacy], generatedDigest: digest(sentPasswords.at(-1)) }))
    return
  }

  assert.equal(mode, 'restart')
  const { history, generatedDigest } = JSON.parse(readFileSync(historyPath, 'utf8'))
  const deletions = [
    ...cases.map((item, index) => ({ post: history[index], kind: item.kind, expected: item.edited ?? item.staged })),
    { post: legacy, kind: 'post', expected: oldPassword },
    { post: history[1], kind: 'post', expected: 'senha-manual', manual: 'senha-manual' },
  ]
  for (const { post, kind, expected, manual } of deletions) {
    const { board, threadId, postId } = post
    let sent = false
    const remove = createDeletion(async (url, init) => {
      if (init.method === 'POST') {
        const password = init.body.get('password')
        assert.equal(expected ? password === expected : digest(password) === generatedDigest, true, 'Senha da exclusão simulada')
        assert.equal(init.body.has('file'), kind === 'attachments')
        assert.equal(init.body.has('delete_' + postId), true)
        sent = true
        return new Response(null, { status: 302 })
      }
      if (url.endsWith('.json')) {
        if (sent && kind === 'thread') return new Response(null, { status: 404 })
        return Response.json({ posts: [{ no: threadId }, ...(kind === 'attachments' ? [{ no: postId, filedeleted: 1 }] : [])] })
      }
      return new Response(`<form name="postcontrols" method="post" action="/post.php">
        <input name="board" value="${board}"><input name="delete_${postId}" type="checkbox">
        <input name="file" type="checkbox"><input name="password" type="password"><input name="delete" type="submit">
        </form>`)
    }, async () => history, posting.storedPassword)
    assert.deepEqual(await remove({ board, threadId, postId, kind }, manual ?? ''), { board, threadId, postId, kind })
    assert.equal(sent, true)
  }

  posting.forgetPassword()
  for (const post of history) assert.equal(posting.storedPassword(post), '')
}
