const assert = require('node:assert/strict')
const { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

module.exports = async function run({ app, BrowserWindow, dialog, session, WebContentsView }, root) {
  const { PARTITION } = require('../dist-electron/shared/site')
  const { createArchive } = require('../dist-electron/electron/archive')
  const { parseThread } = require('../dist-electron/electron/vichan')
  const { deletionPasswords } = require('../dist-electron/electron/deletion-passwords')
  const { archiveKey } = require('../dist-electron/shared/archive')
  const { emptyDraft } = require('../dist-electron/shared/composer')
  const base = join(root, 'ui-data')
  const stageFile = join(root, 'ui-stage')
  const folder = join(root, 'biblioteca')
  const sharedFile = join(folder, 'preservar.txt')
  const stage = existsSync(stageFile) ? readFileSync(stageFile, 'utf8') : 'principal'
  app.setPath('userData', base)
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  let confirmRemoval = false
  let confirmReset = false
  let resetPrompts = 0
  dialog.showMessageBox = async (_window, options) => {
    assert.equal(options.defaultId, 0)
    if (options.title === 'Redefinir dados de navegação') {
      assert.equal(options.cancelId, 0)
      resetPrompts++
      return { response: Number(confirmReset) }
    }
    assert.equal(options.title, 'Excluir perfil')
    assert.match(options.detail, /Meus posts.*senhas.*Salvos.*\/b\/ folder/)
    return { response: Number(confirmRemoval) }
  }
  const primaryPost = { board: 'b', postId: 124, threadId: 123, date: 1, excerpt: 'Histórico Principal', created: false }
  const legacyPost = { ...primaryPost, date: 2, excerpt: 'Histórico Temporário', scopedPassword: true }
  const vitePost = { ...primaryPost, postId: 126, date: 3, excerpt: 'Histórico do Vite antigo',
    profileId: 'origem-forjada', profileName: 'Origem forjada', password: 'senha-sintetica-fora-do-schema' }
  const media = Buffer.from('GIF89a')
  const readerFile = join(__dirname, '../dist/index.html')
  const key = archiveKey('b', 123)
  const postKey = archiveKey('b', 123, 124)
  const thread = (id, image) => parseThread({ posts: [{ no: 123 },
    { no: id, resto: 123, ...(image && { tim: '1', ext: '.gif', filename: 'amostra' }) }] }, 'b', 123)
  const ready = new Promise(resolve => app.once('browser-window-created', (_event, window) => {
    window.setContentSize(1200, 820)
    window.webContents.once('did-finish-load', () => resolve(window))
  }))
  let released = false
  let successfulProbes = 0
  if (stage === 'principal') {
    require('../dist-electron/electron/media-transport').createManualSessionFetch = () => async url => {
      if (url === 'https://1500chan.org/pc/thumb/mask.gif') {
        if (!released) return new Response(null, { status: 403 })
        successfulProbes++
        return new Response(media, { headers: { 'Content-Type': 'image/gif' } })
      }
      return new Response(null, { status: 404 })
    }
  }
  require('../dist-electron/electron/main')
  const failure = setTimeout(() => fail(new Error('Tempo esgotado no estágio ' + stage)), 12000)
  function fail(error) {
    console.error(error)
    writeFileSync(join(root, 'ui-error'), String(error.stack ?? error))
    app.exit(1)
  }

  try {
    const window = await ready
    const js = async source => {
      try { return await window.webContents.executeJavaScript(source, true) }
      catch (error) { throw new Error(stage + ': ' + source, { cause: error }) }
    }
    async function until(source) {
      for (let i = 0; i < 100; i++) {
        if (await js(source)) return
        await wait(50)
      }
      assert.fail(stage + ': ' + source)
    }
    const click = async (selector, text) => {
      const button = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.textContent === ${JSON.stringify(text)})`
      await until('Boolean(' + button + ')')
      await js(button + '.click()')
    }
    await until('Boolean(document.querySelector(".quick-settings"))')
    const opened = await js('chan.profiles()')
    assert.equal(opened.ok, true)
    const { active, profiles } = opened.value
    const temporary = profiles.find(profile => profile.id !== 'principal')
    const data = app.getPath('userData')
    const passwords = join(data, 'senhas-exclusao', 'synthetic.bin')
    const site = session.fromPartition(PARTITION)
    const cookie = { url: 'https://1500chan.org', name: 'synthetic', expirationDate: Date.now() / 1000 + 3600 }
    const draft = JSON.stringify({ 'b:123': { ...emptyDraft, body: 'Rascunho do Principal' } })
    const positions = JSON.stringify({ 'b:123': { top: 123, read: 123 } })
    const tabs = JSON.stringify([{ board: '@saved' }])
    async function checkCollection(profile) {
      const result = await js('chan.personalPosts()')
      assert.equal(result.ok, true)
      assert.deepEqual(result.value.map(post => [post.profileId, post.excerpt]), [
        ['principal', vitePost.excerpt], [profile, 'Histórico Temporário'], ['principal', 'Histórico Principal'],
      ])
      assert.equal(result.value[0].profileName, 'Principal')
      assert.equal(Object.hasOwn(result.value[0], 'password'), false)
      assert.ok(!readFileSync(join(base, 'meus-posts.json'), 'utf8').includes(vitePost.password))
      const archived = await js('chan.archiveList()')
      assert.equal(archived.ok, true)
      assert.equal(archived.value.entries.length, 2)
      const saved = await js(`chan.archiveRead(${JSON.stringify(key)})`)
      assert.deepEqual(saved.value.replies.map(post => post.id), [124, 125])
      const standalone = await js(`chan.archiveRead(${JSON.stringify(postKey)})`)
      const url = standalone.value.op.attachments[0].url
      assert.match(url, /^chan-file:\/\/archive\//)
      assert.deepEqual(await js(`fetch(${JSON.stringify(url)}).then(r => r.arrayBuffer()).then(b => [...new Uint8Array(b)])`), [...media])
      const shared = join(base, 'credenciais-de-exclusao', profile)
      const protectedFile = join(shared, 'senhas-exclusao', '62-124.bin')
      if (process.env.SAPO_TEST_SAFE_STORAGE) assert.equal(deletionPasswords(shared).settings().secure, true)
      if (deletionPasswords(shared).settings().secure) {
        assert.equal(deletionPasswords(shared).passwordFor(legacyPost), 'senha-temporaria')
        assert.ok(!readFileSync(protectedFile).includes('senha-temporaria'))
      } else assert.equal(readFileSync(protectedFile, 'utf8'), 'amostra protegida simulada')
      assert.equal((await js('chan.libraryStatus()')).value.configured, true)
      const mediaFiles = readdirSync(join(base, 'salvos')).filter(name => name.endsWith('.gif'))
      assert.equal(mediaFiles.length, 2)
      return mediaFiles
    }
    async function settings(manage = true) {
      await js('document.querySelector(".quick-settings").click()')
      await click('.quick-popover button', 'Todas as configurações')
      await until('Boolean(document.querySelector(".profile-settings"))')
      await until('Boolean(document.querySelector(".profile-management summary"))')
      assert.equal(await js('document.querySelector(".profile-management").open'), false)
      if (manage) await js('document.querySelector(".profile-management summary").click()')
    }
    async function enterName(value) {
      await js(`(() => {
        const input = document.querySelector('.profile-form input')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
    }
    async function switchQuick(name, next) {
      writeFileSync(stageFile, next)
      await js('document.querySelector(".tabbar [aria-label^=Perfis]").click()')
      await click('.profile-menu button', name)
    }

    if (stage === 'principal') {
      assert.equal(active, 'principal')
      assert.equal(await js('Boolean(document.querySelector(".tabbar [aria-label^=Perfis]"))'), false)
      let submissions = 0
      const mask = readFileSync(join(__dirname, 'fixtures/iron-mask.html'), 'utf8')
      const html = { 'Content-Type': 'text/html' }
      site.protocol.handle('https', async incoming => {
        assert.equal(new URL(incoming.url).origin, 'https://1500chan.org')
        if (incoming.method === 'POST') {
          assert.equal(new URL(incoming.url).pathname, '/contact.php')
          submissions++
          released = true
          return new Response('<h1>Concluído</h1>', { headers: html })
        }
        return new Response(mask, { headers: html })
      })
      const openedMask = new Promise(resolve => app.once('browser-window-created', (_event, found) => resolve(found)))
      assert.equal(await js("fetch('chan-media://1500chan/pc/thumb/mask.gif').then(r => r.status)"), 428)
      const maskWindow = await openedMask
      await until("chan.sessionState().then(r => r.value.state === 'verifying' && r.value.windowOpen)")
      await js('Promise.all([chan.verification(), chan.verification()])')
      assert.equal(BrowserWindow.getAllWindows().length, 2)
      for (let i = 0; i < 100 && !maskWindow.isVisible(); i++) await wait(20)
      assert.deepEqual(await maskWindow.webContents.executeJavaScript(`(() => {
        const form = document.forms.contact
        return [document.activeElement.name, form.email.value, form.elements.namedItem('name').value,
          form.check.value, form.body.value, form.captcha.value]
      })()`), ['contact', 'sage', 'Anônimo', 'Eu sei usar acentuação e pontuação.', '', ''])
      assert.equal(submissions, 0)
      await maskWindow.webContents.executeJavaScript('document.activeElement.click()')
      try { await until("chan.sessionState().then(r => r.value.state === 'restored' && !r.value.windowOpen)") }
      catch (error) { throw new Error(JSON.stringify({ submissions, successfulProbes, session: await js('chan.sessionState()') }), { cause: error }) }
      assert.equal(maskWindow.isDestroyed(), true)
      assert.equal(submissions, 1)
      assert.equal(successfulProbes, 1)
      assert.equal(await js("fetch('chan-media://1500chan/pc/thumb/mask.gif').then(r => r.status)"), 200)
      site.protocol.unhandle('https')

      // O site e suas janelas são apenas simulados nesta bateria.
      await settings()
      const passwordState = (await js('chan.deletionPasswordSettings()')).value
      const defaultKind = passwordState.secure ? 'saved' : 'session'
      for (const value of ['senha-teste-1', 'senha-teste-2']) {
        await js(`(() => {
          const field = document.querySelector('.settings-group input[type=password]')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)})
          field.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await click('.settings-group button', 'Salvar senha padrão')
        await until(`!document.querySelector('.settings-group input[type=password]').value`)
        assert.equal((await js('chan.deletionPasswordSettings()')).value.defaultPassword, defaultKind)
        assert.equal(deletionPasswords(join(base, 'credenciais-de-exclusao', active)).defaultPassword() === value, passwordState.secure)
      }
      await click('.settings-group button', 'Remover senha padrão')
      await until("chan.deletionPasswordSettings().then(result => result.value.defaultPassword === 'none')")
      await enterName('Temporário')
      await click('.profile-form button', 'Criar perfil')
      await until('Boolean(document.querySelector(".tabbar [aria-label^=Perfis]"))')
      const { profiles } = (await js('chan.profiles()')).value
      assert.match(profiles[1].id, /^[0-9a-f-]{36}$/)
      await js(`localStorage.setItem('chan.v2.drafts', ${JSON.stringify(draft)});
        localStorage.setItem('chan.v2.positions', ${JSON.stringify(positions)});
        localStorage.setItem('chan.v2.tabs', ${JSON.stringify(tabs)});
        localStorage.setItem('chan.v2.threaded-reading', 'true')`)
      mkdirSync(join(data, 'senhas-exclusao'))
      writeFileSync(passwords, 'Principal')
      writeFileSync(sharedFile, 'mídia compartilhada')
      await site.cookies.set({ ...cookie, value: 'principal' })
      assert.equal((await js('chan.chooseLibrary()')).ok, true)
      await js(`localStorage.setItem('chan.v2.personal-posts', ${JSON.stringify(JSON.stringify([primaryPost]))})`)
      assert.equal((await js('chan.personalPosts()')).value[0].profileId, 'principal')

      // Simula uma migração anterior que já marcou o acervo, mas não leu a porta antiga.
      writeFileSync(join(base, 'acervo-importado', 'principal.json'), '1')
      const rendererSession = session.defaultSession
      rendererSession.protocol.handle('http', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }))
      const viteView = new WebContentsView({ webPreferences: { session: rendererSession, sandbox: true } })
      await viteView.webContents.loadURL('http://127.0.0.1:5173/')
      await viteView.webContents.executeJavaScript(`localStorage.setItem('chan.v2.personal-posts', ${JSON.stringify(JSON.stringify([vitePost]))})`)
      rendererSession.flushStorageData()
      viteView.webContents.close()
      rendererSession.protocol.unhandle('http')

      const temporaryData = join(base, 'profiles', 'local-' + profiles[1].id)
      mkdirSync(temporaryData, { recursive: true })
      const oldSession = session.fromPath(temporaryData)
      oldSession.protocol.handle('file', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }))
      const legacyView = new WebContentsView({ webPreferences: { session: oldSession } })
      await legacyView.webContents.loadFile(readerFile)
      await legacyView.webContents.executeJavaScript(`localStorage.setItem('chan.v2.personal-posts', ${JSON.stringify(JSON.stringify([legacyPost]))})`)
      oldSession.flushStorageData()
      legacyView.webContents.close()
      const legacyPasswords = deletionPasswords(temporaryData)
      if (legacyPasswords.settings().secure) assert.ok(legacyPasswords.save(legacyPost, 'senha-temporaria'))
      else {
        mkdirSync(join(temporaryData, 'senhas-exclusao'))
        writeFileSync(join(temporaryData, 'senhas-exclusao', '62-124.bin'), 'amostra protegida simulada')
      }
      const archive = data => createArchive(data,
        async () => new Response(media, { headers: { 'Content-Type': 'image/gif' } }), () => {})
      for (const [root, id, image] of [[base, 125, false], [temporaryData, 124, true]]) {
        const store = archive(root)
        const saved = await store.save({ thread: thread(id, image), complete: true, originals: true })
        if (image) await store.extract(saved.key, 124)
        for (let i = 0; i < 100 && (await store.list()).entries.some(entry => entry.running); i++) await wait(25)
        assert.ok((await store.list()).entries.every(entry => entry.pending === 0))
      }

      // Uma recusa de fechamento mantém a janela e o perfil ativo.
      await js(`window.rejectSwitch = event => { event.preventDefault(); event.returnValue = false }
        window.addEventListener('beforeunload', window.rejectSwitch)`)
      assert.equal((await js(`chan.switchProfile(${JSON.stringify(profiles[1].id)})`)).ok, true)
      await js("window.removeEventListener('beforeunload', window.rejectSwitch)")
      assert.equal((await js('chan.profiles()')).value.active, 'principal')
      await switchQuick('Temporário', 'temporario')
    } else if (stage === 'temporario') {
      assert.equal(active, temporary.id)
      assert.equal(data, join(base, 'profiles', 'local-' + temporary.id))
      assert.equal(await js("localStorage.getItem('chan.v2.drafts')"), null)
      assert.equal(await js("localStorage.getItem('chan.v2.positions')"), null)
      assert.equal(await js("localStorage.getItem('chan.v2.tabs')"), '[]')
      assert.equal(await js("localStorage.getItem('chan.v2.threaded-reading')"), 'false')
      assert.equal(existsSync(passwords), false)
      assert.deepEqual(await site.cookies.get(cookie), [])
      await site.cookies.set({ ...cookie, value: 'temporario' })
      for (const name of await checkCollection(active)) {
        assert.equal(statSync(join(base, 'salvos', name)).ino, statSync(join(data, 'salvos', name)).ino)
      }
      symlinkSync(folder, join(data, 'link-para-pasta-compartilhada'))
      assert.equal((await js(`chan.removeProfile(${JSON.stringify(active)})`)).ok, false)
      await settings()
      await click('.profile-management .setting-row:nth-of-type(2) button', 'Renomear')
      await enterName('Renomeado')
      await click('.profile-form button', 'Salvar nome')
      await until(`Boolean(document.querySelector('.tabbar [aria-label="Perfis · Renomeado"]'))`)
      if (process.env.SAPO_PROFILES_SHOT) {
        await wait(150)
        writeFileSync(process.env.SAPO_PROFILES_SHOT, (await window.webContents.capturePage()).toPNG())
      }
      await js(`localStorage.setItem('chan.v2.favorites', '[{"target":{"board":"b","threadId":123},"label":"Favorito"}]');
        localStorage.setItem('chan.v2.hidden', '[{"target":{"board":"b","threadId":124},"label":"Oculto"}]');
        localStorage.setItem('chan.v2.positions', ${JSON.stringify(positions)});
        localStorage.setItem('chan.v2.drafts', ${JSON.stringify(draft)});
        localStorage.setItem('chan.v2.threaded-reading', 'true')`)
      mkdirSync(join(data, 'anexos'))
      writeFileSync(join(data, 'anexos', 'fixture.bin'), media)
      await switchQuick('Principal', 'retorno')
    } else if (stage === 'retorno') {
      assert.equal(active, 'principal')
      assert.equal(temporary.name, 'Renomeado')
      assert.equal(readFileSync(passwords, 'utf8'), 'Principal')
      assert.deepEqual((await site.cookies.get(cookie)).map(item => item.value), ['principal'])
      assert.equal(await js("localStorage.getItem('chan.v2.drafts')"), draft)
      assert.equal(await js("localStorage.getItem('chan.v2.positions')"), positions)
      assert.equal(await js("localStorage.getItem('chan.v2.tabs')"), tabs)
      assert.equal(await js("localStorage.getItem('chan.v2.threaded-reading')"), 'true')
      const temporaryData = join(base, 'profiles', 'local-' + temporary.id)
      assert.equal(JSON.parse(readFileSync(join(base, 'pasta-midia.json'), 'utf8')), folder)
      await checkCollection(temporary.id)
      await settings()
      await click('.profile-settings .setting-row button', 'Excluir')
      await until('!document.querySelector(".profile-form input").disabled')
      assert.ok(existsSync(temporaryData))
      confirmRemoval = true
      await click('.profile-settings .setting-row button', 'Excluir')
      await until('!document.querySelector(".tabbar [aria-label^=Perfis]")')
      assert.equal(existsSync(temporaryData), false)
      assert.equal(readFileSync(sharedFile, 'utf8'), 'mídia compartilhada')
      assert.equal((await js("chan.removeProfile('principal')")).ok, false)
      await checkCollection(temporary.id)
      const backup = join(base, 'perfis-preservados', temporary.id)
      assert.ok(existsSync(join(backup, 'Local Storage')))
      assert.deepEqual(readFileSync(join(backup, 'anexos', 'fixture.bin')), media)
      assert.ok(!existsSync(join(backup, 'Partitions')))
      assert.deepEqual((await js('chan.profiles()')).value.archived, [temporary])
      await click('.profile-settings button', 'Restaurar perfil')
      await until('Boolean(document.querySelector(".tabbar [aria-label^=Perfis]"))')
      assert.equal(existsSync(backup), false)
      assert.deepEqual((await js('chan.profiles()')).value.archived, [])
      await switchQuick('Renomeado', 'restaurado')
    } else {
      assert.equal(active, temporary.id)
      assert.deepEqual(await site.cookies.get(cookie), [])
      assert.equal(await js("localStorage.getItem('chan.v2.positions')"), positions)
      assert.equal(await js("localStorage.getItem('chan.v2.drafts')"), draft)
      assert.equal(await js("localStorage.getItem('chan.v2.threaded-reading')"), 'true')
      assert.deepEqual(await js("JSON.parse(localStorage.getItem('chan.v2.favorites'))"), [{ target: { board: 'b', threadId: 123 }, label: 'Favorito' }])
      assert.deepEqual(await js("JSON.parse(localStorage.getItem('chan.v2.hidden'))"), [{ target: { board: 'b', threadId: 124 }, label: 'Oculto' }])
      assert.deepEqual(readFileSync(join(data, 'anexos', 'fixture.bin')), media)
      await checkCollection(active)

      const browsing = {
        favorites: [{ target: { board: 'b', threadId: 123 }, label: 'Favorito' }],
        hidden: [{ target: { board: 'b', threadId: 124 }, label: 'Oculto' }],
        drafts: JSON.parse(draft), positions: JSON.parse(positions), 'threaded-reading': true,
        theme: 'yotsuba', 'board-pins': { order: ['b', 'pc'], unpinned: [] }, 'overboard-boards': ['b', 'pc'],
        inbox: { bells: [], seen: ['b:123:124'], items: [{ kind: 'quote', title: 'Resposta', time: 1,
          read: false, count: 1, source: { board: 'b', threadId: 123, postId: 124, excerpt: 'Notificação' } }] },
      }
      const keys = Object.keys(browsing)
      const readBrowsing = () => js(`Object.fromEntries(${JSON.stringify(keys)}.map(key =>
        [key, JSON.parse(localStorage.getItem('chan.v2.' + key))]))`)
      await js(`for (const [key, value] of Object.entries(${JSON.stringify(browsing)})) {
        localStorage.setItem('chan.v2.' + key, JSON.stringify(value))
      }
      sessionStorage.setItem('transitorio', 'corrompido')`)
      await site.cookies.set({ url: cookie.url, name: cookie.name, value: 'sessao-autorizada' })
      const authorized = await site.cookies.get(cookie)
      assert.equal(authorized[0].session, true)
      const sessionState = await js('chan.sessionState()')
      const cacheClears = []
      for (const [name, partition] of [['renderer', session.defaultSession], ['site', site]]) {
        const clear = partition.clearCache.bind(partition)
        partition.clearCache = async () => { cacheClears.push(name); await clear() }
      }
      await settings(false)
      const reset = () => click('.profile-settings button', 'Redefinir dados de navegação')
      await reset()
      await until('!document.querySelector(".profile-settings button").disabled')
      assert.equal(resetPrompts, 1)
      assert.deepEqual(cacheClears, [])
      assert.equal(await js("sessionStorage.getItem('transitorio')"), 'corrompido')
      confirmReset = true
      const reloaded = new Promise(resolve => window.webContents.once('did-finish-load', resolve))
      await reset()
      await reloaded
      await until('Boolean(document.querySelector(".quick-settings"))')
      assert.equal(resetPrompts, 2)
      assert.deepEqual(cacheClears.sort(), ['renderer', 'site'])
      assert.equal(await js("sessionStorage.getItem('transitorio')"), null)
      assert.deepEqual(await site.cookies.get(cookie), authorized)
      assert.deepEqual(await js('chan.sessionState()'), sessionState)
      assert.equal((await js('chan.profiles()')).value.active, active)
      assert.deepEqual(await readBrowsing(), browsing)
      assert.deepEqual(readFileSync(join(data, 'anexos', 'fixture.bin')), media)
      assert.equal(JSON.parse(readFileSync(join(base, 'pasta-midia.json'), 'utf8')), folder)
      await checkCollection(active)
      writeFileSync(join(root, 'ui-done'), '')
      clearTimeout(failure)
      return
    }
    // Deixe o fechamento e o relançamento a cargo do aplicativo.
    await new Promise(() => {})
  } catch (error) {
    fail(error)
  }
}
