// Após o build, com chaveiro desbloqueado ou --memory para o modo sem chaveiro.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const electron = require('electron')
if (typeof electron === 'string') {
  const profile = mkdtempSync(join(tmpdir(), 'sapo-senhas-'))
  const memory = process.argv.includes('--memory')
  try {
    for (const mode of memory ? ['memory', 'restart-memory'] : ['publish', 'restart']) {
      execFileSync(electron, ['--headless', '--ozone-platform=headless', '--ozone-override-screen-size=1440,900',
        memory ? '--password-store=basic' : '--password-store=gnome-libsecret',
        __filename, mode, profile], { stdio: 'inherit', timeout: 20000 })
    }
  } finally { rmSync(profile, { recursive: true, force: true }) }
  console.log(memory ? 'Senhas temporárias verificadas antes e depois do reinício.' : 'Senhas de exclusão verificadas após reinício completo do Electron.')
} else {
  run().then(() => electron.app.exit(0), error => {
    console.error(error)
    electron.app.exit(1)
  })
}

async function verifyDeletionRedirect() {
  const { createManualSessionFetch } = require('../dist-electron/electron/media-transport.js')
  const { once } = require('node:events')
  const requests = []
  const server = require('node:http').createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    requests.push([request.method, request.url, request.headers['content-type'], body])
    if (request.url === '/post.php') response.writeHead(303, { Location: '/pc/' })
    response.end()
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const fetch = createManualSessionFetch(electron.session.fromPartition('local-redirect'))
    const result = await fetch('http://127.0.0.1:' + server.address().port + '/post.php', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(3000),
      body: new URLSearchParams({ board: 'pc', delete_51: 'on', reason: '' }),
    })
    assert.equal(result.status, 303)
    assert.equal(new URL(result.headers.get('location'), 'http://127.0.0.1').pathname, '/pc/')
    assert.deepEqual(requests, [['POST', '/post.php', 'application/x-www-form-urlencoded', 'board=pc&delete_51=on&reason=']])
  } finally { server.close() }
}

async function run() {
  const { app, BrowserWindow, ipcMain, safeStorage, session } = electron
  const { createPosting } = require('../dist-electron/electron/posting.js')
  const { deletionPasswords } = require('../dist-electron/electron/deletion-passwords.js')
  const { personalHistory } = require('../dist-electron/electron/personal-history.js')
  const { legacyCollection } = require('../dist-electron/electron/legacy-collection.js')
  const { createDeletion } = require('../dist-electron/electron/deletion.js')
  const { evaluateSiteRequest } = require('../dist-electron/electron/adapter.js')
  const { emptyDraft } = require('../dist-electron/shared/composer.js')
  const [mode, profile] = process.argv.slice(-2)
  app.setName('SapoDesk Password Test')
  app.setPath('userData', profile)
  app.on('window-all-closed', () => {})
  await app.whenReady()
  const restart = mode.startsWith('restart')
  const secure = mode === 'publish' || mode === 'restart'
  if (!restart) await verifyDeletionRedirect()
  const principal = { id: 'principal', name: 'Principal' }
  const secondary = { id: 'outro', name: 'Outro' }
  const sharedHistory = personalHistory(profile, principal)
  const collection = legacyCollection(profile, sharedHistory, [])
  const credentials = collection.passwordPath(principal.id)
  const otherCredentials = collection.passwordPath(secondary.id)
  const otherPasswords = deletionPasswords(otherCredentials)
  const origin = 'https://1500chan.org'
  const draft = { ...emptyDraft, body: 'Publicação sintética' }
  const attachment = { id: 'synthetic', original: 'amostra.txt', mime: 'text/plain', size: 8 }
  const attachmentPath = join(profile, 'amostra.txt')
  writeFileSync(attachmentPath, 'simulado')
  const cases = [
    { target: { board: 'pc' }, id: 50, staged: '', expected: 'padrao-inicial', kind: 'thread', resetAjax: true },
    { target: { board: 'pc', threadId: 50 }, id: 51, staged: 'senha-resposta', kind: 'attachments', file: true, enabled: true },
    { target: { board: 'b' }, id: 50, staged: '', edited: 'senha-editada', kind: 'thread', flag: 'sp', file: true, resetAjax: true },
    { target: { board: 'b', threadId: 50 }, id: 54, staged: 'senha-rapida', kind: 'post', quick: true },
    { target: { board: 'b', threadId: 50 }, id: 55, staged: 'senha-rapida-ativa', kind: 'post', quick: true, enabled: true },
    { target: { board: 'b', threadId: 50 }, id: 53, staged: '', kind: 'post', noControl: true },
    { target: { board: 'b', threadId: 50 }, id: 56, staged: '', expected: 'padrao-final', kind: 'post' },
  ]
  const legacy = { board: 'pc', threadId: 50, postId: 52, kind: 'post' }
  const oldPassword = 'senha-legada'
  const digest = password => createHash('sha256').update(password).digest('hex')
  const digestPath = join(profile, 'senha-gerada.digest')
  const isolated = session.fromPartition('mock')
  await isolated.cookies.set({ url: origin, name: 'synthetic_flags', value: 'restore' })
  let active, window, finish
  const sentPasswords = []
  const posting = createPosting(profile, async () => assert.fail('Consulta inesperada'), (url, hidden) => {
    window = new BrowserWindow({ show: !hidden, webPreferences: {
      session: isolated, preload: join(__dirname, '../dist-electron/electron/posting-preload.js'),
    } })
    window.setContentSize(1000, 720)
    return { window, loaded: window.loadURL(url) }
  }, async id => {
    assert.equal(id, attachment.id)
    return { info: attachment, path: attachmentPath }
  }, event => {
    if (event.state === 'confirmed') finish(event)
  }, credentials)
  assert.equal(posting.passwordSettings().secure, secure)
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
      assert.match(request.headers.get('content-type'), /^multipart\/form-data; boundary=/)
      const fields = await request.formData()
      assert.deepEqual(fields.getAll('no_country'), item.enabled ? ['on'] : [])
      assert.deepEqual(fields.getAll('user_flag'), item.flag ? [item.flag] : [])
      assert.equal(fields.get('body'), draft.body)
      assert.equal(fields.get('board'), item.target.board)
      assert.equal(fields.get('thread'), String(item.target.threadId ?? ''))
      assert.equal(fields.get('file').name, item.file ? attachment.original : '')
      assert.equal(await fields.get('file').text(), item.file ? 'simulado' : '')
      sentPasswords.push(fields.get('password'))
      const thread = item.target.threadId ?? item.id
      return Response.json({ id: item.id, redirect: '/' + item.target.board + '/res/' + thread + '.html#' + item.id })
    }
    return new Response(`<form name="post" action="/post.php" method="post" onsubmit="return dopost(this)">
      <input name="board" type="hidden" value="${item.target.board}">
      <input name="thread" type="hidden" value="${item.target.threadId ?? ''}">
      <textarea name="body"></textarea>
      ${item.noControl ? '' : '<input id="no_country" name="no_country" type="checkbox"><label for="no_country">Estadobolas</label>'}
      <select name="user_flag"><option value="">Padrão</option><option value="sp" selected>São Paulo</option></select>
      <input name="file" type="file"><input name="password" type="password" maxlength="18">
      <button name="post" type="submit">Enviar</button>
      </form><script>
      const handlers = {}
      localStorage.password = 'preferencia-nativa'
      function dopost(form) {
        if (form.elements.password) localStorage.password = form.elements.password.value
        return true
      }
      window.jQuery = () => ({ on(name, handler) { handlers[name.split('.')[0]] = handler } })
      document.addEventListener('submit', async event => {
        event.preventDefault()
        // Simula preferências do chan reaplicadas por scripts após preparar a janela.
        if (document.cookie.includes('synthetic_flags=restore')) {
          const country = event.target.elements.no_country
          if (country) country.checked = ${!item.enabled}
          event.target.elements.user_flag.value = 'sp'
        }
        const xhr = {}
        const settings = { type: 'POST', url: '/post.php', data: new FormData(event.target) }
        if (${!!item.resetAjax}) {
          settings.data.delete('no_country')
          settings.data.append('user_flag', 'sp')
        }
        handlers.ajaxSend(null, xhr, settings)
        if (localStorage.password !== 'preferencia-nativa') throw new Error('Senha do site sobrescrita')
        const response = await fetch(settings.url, { method: 'POST', body: settings.data })
        handlers.ajax_after_post(null, await response.json())
      })
      </script>`, { headers: { 'Content-Type': 'text/html' } })
  })

  if (!restart) {
    const defaultKind = secure ? 'saved' : 'session'
    assert.deepEqual(posting.passwordSettings(), { secure, defaultPassword: 'none' })
    assert.deepEqual(posting.setDefaultPassword('padrao-inicial'), { secure, defaultPassword: defaultKind })
    if (secure) writeFileSync(join(credentials, 'senha-exclusao.bin'), safeStorage.encryptString(oldPassword), { mode: 0o600 })
    sharedHistory.importRecords(JSON.stringify([{ ...legacy, date: 0, excerpt: '' }]), principal)
    assert.throws(() => posting.setDefaultPassword('x'.repeat(19)), /18 caracteres/)
    for (const item of cases) {
      if (item.id === 51) posting.setDefaultPassword('padrao-alterado')
      if (item.id === 53) assert.equal(posting.setDefaultPassword('').defaultPassword, 'none')
      if (item.id === 56) posting.setDefaultPassword(item.expected)
      active = item
      const submitted = { ...draft, noCountry: item.quick ? !!item.enabled : !item.enabled, flag: item.flag ?? '', files: item.file ? [attachment] : [] }
      const confirmed = new Promise(resolve => { finish = resolve })
      if (item.quick) {
        await posting.review(item.target, submitted, item.staged)
        const point = await window.webContents.executeJavaScript(`(async () => {
          const quick = document.forms.post.cloneNode(true)
          window.quick = quick
          quick.id = 'quick-reply'
          document.body.append(quick)
          quick.elements.no_country.scrollIntoView({ block: 'center' })
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          const bounds = quick.elements.no_country.getBoundingClientRect()
          return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) }
        })()`)
        // Uma troca real no controle clonado precisa valer para o multipart.
        const devTools = window.webContents.debugger
        devTools.attach('1.3')
        for (const type of ['mousePressed', 'mouseReleased']) {
          await devTools.sendCommand('Input.dispatchMouseEvent', {
            ...point, type, button: 'left', clickCount: 1,
          })
        }
        devTools.detach()
        assert.equal(await window.webContents.executeJavaScript('quick.elements.no_country.checked'), !!item.enabled)
        await window.webContents.executeJavaScript('quick.requestSubmit()')
      } else if (item.edited) {
        await posting.review(item.target, submitted, item.staged)
        assert.equal(await window.webContents.executeJavaScript(
          'document.forms.post.elements.password.value === "padrao-alterado"'), true)
        await window.webContents.executeJavaScript(`
          document.forms.post.elements.password.value = ${JSON.stringify(item.edited)}
          document.forms.post.requestSubmit()
        `)
      } else await posting.review(item.target, submitted, item.staged, true)
      const event = await confirmed
      assert.equal(event.passwordSaved, secure)
      assert.equal(event.passwordInMemory, !secure)
      const sent = sentPasswords.at(-1)
      assert.equal(posting.storedPassword(event.post) === sent, true)
      const expected = item.edited || item.expected || item.staged
      if (expected) assert.equal(sent === expected, true, 'Senha enviada no formulário simulado')
      else {
        assert.equal(/^[\w-]{16}$/.test(sent), true, 'Senha gerada para o formulário vazio')
        writeFileSync(digestPath, digest(sent))
      }
      assert.equal(JSON.stringify(event).includes(sentPasswords.at(-1)), false)
      sharedHistory.publish(event.post)
      const path = join(credentials, 'senhas-exclusao', Buffer.from(item.target.board).toString('hex') + '-' + item.id + '.bin')
      if (!secure) assert.throws(() => readFileSync(path), { code: 'ENOENT' })
      else assert.equal(readFileSync(path).includes(sentPasswords.at(-1)), false)
    }
    const first = (await sharedHistory.active()).find(post => post.board === 'pc' && post.postId === 50)
    assert.equal(posting.storedPassword(first) === 'padrao-inicial', true)
    const otherHistory = personalHistory(profile, secondary)
    const otherPost = otherHistory.publish(first)
    assert.equal(otherPasswords.save(otherPost, 'senha-outro-perfil'), secure)
    assert.equal(otherPasswords.passwordFor(otherPost) === 'senha-outro-perfil', true)
    assert.deepEqual(await otherHistory.active(), [otherPost])
    assert.equal(otherHistory.list().length, cases.length + 2)
    const defaultPath = join(credentials, 'senha-padrao.bin')
    if (secure) assert.equal(readFileSync(defaultPath).includes('padrao-final'), false)
    else assert.throws(() => readFileSync(defaultPath), { code: 'ENOENT' })
    console.log('Multipart interceptado com Estadobolas ligadas e desligadas, com e sem anexos.')
    return
  }

  const history = await sharedHistory.active()
  const otherHistory = personalHistory(profile, secondary)
  const [otherPost] = await otherHistory.active()
  assert.equal(otherHistory.list().length, cases.length + 2)
  assert.equal(otherPasswords.passwordFor(otherPost), secure ? 'senha-outro-perfil' : '')
  if (!secure) {
    assert.equal(posting.passwordSettings().defaultPassword, 'none')
    for (const post of history) assert.equal(posting.storedPassword(post), '')
    return
  }
  assert.equal(deletionPasswords(credentials).defaultPassword() === 'padrao-final', true)
  assert.equal(posting.setDefaultPassword('').defaultPassword, 'none')
  const generatedDigest = readFileSync(digestPath, 'utf8')
  const deletions = [
    ...cases.map(item => ({
      post: history.find(post => post.board === item.target.board && post.postId === item.id),
      kind: item.kind, expected: item.edited || item.expected || item.staged,
    })),
    { post: legacy, kind: 'post', expected: oldPassword },
    { post: history.find(post => post.board === 'pc' && post.postId === 51), kind: 'post', expected: 'senha-manual', manual: 'senha-manual' },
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
        if (!sent && kind === 'attachments') return Response.json({ posts: [{ no: threadId }, { no: postId, tim: '111', ext: '.jpg' }] })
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

}
