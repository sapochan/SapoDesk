const assert = require('node:assert/strict')
const { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

module.exports = async function run({ app, dialog, session }, root) {
  const { PARTITION } = require('../dist-electron/shared/site')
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
  dialog.showMessageBox = async (_window, options) => {
    assert.equal(options.title, 'Excluir perfil')
    assert.equal(options.defaultId, 0)
    return { response: Number(confirmRemoval) }
  }
  const ready = new Promise(resolve => app.once('browser-window-created', (_event, window) => {
    window.setContentSize(1200, 820)
    window.webContents.once('did-finish-load', () => resolve(window))
  }))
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
      assert.fail(source)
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
    async function settings() {
      await js('document.querySelector(".quick-settings").click()')
      await click('.quick-popover button', 'Todas as configurações')
      await until('Boolean(document.querySelector(".profile-settings"))')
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
      // O site e suas janelas são apenas simulados nesta bateria.
      await settings()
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
      assert.equal((await js('chan.chooseLibrary()')).ok, true)
      symlinkSync(folder, join(data, 'link-para-pasta-compartilhada'))
      assert.equal((await js(`chan.removeProfile(${JSON.stringify(active)})`)).ok, false)
      await settings()
      await click('.profile-settings .setting-row:nth-of-type(2) button', 'Renomear')
      await enterName('Renomeado')
      await click('.profile-form button', 'Salvar nome')
      await until(`Boolean(document.querySelector('.tabbar [aria-label="Perfis · Renomeado"]'))`)
      if (process.env.SAPO_PROFILES_SHOT) {
        await wait(150)
        writeFileSync(process.env.SAPO_PROFILES_SHOT, (await window.webContents.capturePage()).toPNG())
      }
      await switchQuick('Principal', 'retorno')
    } else {
      assert.equal(active, 'principal')
      assert.equal(temporary.name, 'Renomeado')
      assert.equal(readFileSync(passwords, 'utf8'), 'Principal')
      assert.deepEqual((await site.cookies.get(cookie)).map(item => item.value), ['principal'])
      assert.equal(await js("localStorage.getItem('chan.v2.drafts')"), draft)
      assert.equal(await js("localStorage.getItem('chan.v2.positions')"), positions)
      assert.equal(await js("localStorage.getItem('chan.v2.tabs')"), tabs)
      assert.equal(await js("localStorage.getItem('chan.v2.threaded-reading')"), 'true')
      const temporaryData = join(base, 'profiles', 'local-' + temporary.id)
      assert.equal(JSON.parse(readFileSync(join(temporaryData, 'pasta-midia.json'), 'utf8')), folder)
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
