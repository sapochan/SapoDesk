const assert = require('node:assert/strict')
const { spawn, execFileSync } = require('node:child_process')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const electron = require('electron')

if (typeof electron === 'string') {
  const root = mkdtempSync(join(tmpdir(), 'sapo-profiles-'))
  const args = [...(process.env.SAPO_TEST_SAFE_STORAGE ? ['--password-store=gnome-libsecret'] : []), '--headless', '--ozone-platform=headless', '--ozone-override-screen-size=1440,900', __filename, root]
  const run = (...mode) => execFileSync(electron, [...args, ...mode], { stdio: 'inherit', timeout: 20000 })
  ;(async () => {
    try {
      mkdirSync(join(root, 'principal'))
      mkdirSync(join(root, 'biblioteca'))
      writeFileSync(join(root, 'renderer.html'), '<!doctype html><title>Perfil local</title>')
      run('legacy')
      run('seed', '--profile=teste')
      run('check')
      const principal = spawn(electron, [...args, 'hold', '--profile=principal'], { stdio: 'inherit' })
      const exited = once(principal, 'exit')
      try {
        for (let i = 0; i < 100 && !existsSync(join(root, 'locked')); i++) await wait(100)
        assert.equal(readFileSync(join(root, 'locked'), 'utf8'), 'principal')
        run('contender', '--profile=teste')
      } finally {
        writeFileSync(join(root, 'stop'), '')
        assert.deepEqual(await exited, [0, null])
      }
      mkdirSync(join(root, 'ui-data'))
      run('ui')
      for (let i = 0; i < 150 && !existsSync(join(root, 'ui-done')) && !existsSync(join(root, 'ui-error')); i++) await wait(100)
      if (existsSync(join(root, 'ui-error'))) assert.fail(readFileSync(join(root, 'ui-error'), 'utf8'))
      assert.ok(existsSync(join(root, 'ui-done')), 'O reinício real não concluiu o teste da interface.')
      console.log('Criação, renomeação, alternância, exclusão confirmada e restauração dos dados pessoais verificadas na interface.')
      console.log('Principal protegido, perfis isolados, acervo compartilhado e Máscara de Ferro com envio manual.')
      console.log('Redefinição com confirmação, sessão autorizada e acervo sintético preservados.')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })().catch(error => { console.error(error); process.exitCode = 1 })
} else {
  run().then(() => electron.app.quit(), error => {
    console.error(error)
    electron.app.exit(1)
  })
}

async function run() {
  const { app, BrowserWindow, dialog, session } = electron
  const [root, mode] = process.argv.slice(process.argv.indexOf(__filename) + 1)
  if (mode === 'ui') return require('./profile-management.cjs')(electron, root)
  const principal = join(root, 'principal')
  const folder = join(root, 'biblioteca')
  const { profileFromArgs, startProfile } = require('../dist-electron/electron/profiles')
  const { createLocalMedia } = require('../dist-electron/electron/library')
  const { PARTITION } = require('../dist-electron/shared/site')
  app.setPath('userData', principal)
  const profile = mode === 'legacy' ? { id: 'principal', base: principal, data: principal } : startProfile(app, process.argv)
  if (mode === 'contender') {
    assert.equal(profile, undefined)
    return
  }
  for (const args of [['--profile'], ['--profile=../principal'], ['--profile=TESTE'], ['--profile=a', '--profile=b']]) {
    assert.throws(() => profileFromArgs(args))
  }
  const marker = profile.id
  if (mode === 'check') assert.equal(marker, 'teste')
  await app.whenReady()
  const site = session.fromPartition(PARTITION)
  const origin = 'https://1500chan.org'
  site.protocol.handle('https', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }))
  const renderer = new BrowserWindow({ show: false })
  const official = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION } })
  assert.equal(official.webContents.session, site)
  assert.equal(renderer.webContents.session.storagePath, profile.data)
  assert.ok(site.storagePath.startsWith(profile.data + '/'))
  await Promise.all([renderer.loadFile(join(root, 'renderer.html')), official.loadURL(origin)])
  const keys = ['drafts', 'personal-posts', 'tabs', 'positions', 'notifications', 'favorites', 'hidden', 'theme', 'read']
  const contents = renderer.webContents
  const prefs = () => contents.executeJavaScript(`(${JSON.stringify(keys)}).map(key => localStorage.getItem('chan.v2.' + key))`)
  const browserValue = value => official.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const db = indexedDB.open('synthetic')
    db.onupgradeneeded = () => db.result.createObjectStore('values')
    db.onerror = reject
    db.onsuccess = () => {
      const transaction = db.result.transaction('values', ${value ? "'readwrite'" : "'readonly'"})
      const store = transaction.objectStore('values')
      const request = ${value ? 'store.put(' + JSON.stringify(value) + ', 1)' : 'store.get(1)'}
      transaction.oncomplete = () => { db.result.close(); resolve(request.result) }
      transaction.onerror = reject
    }
  })`)
  const cookies = () => site.cookies.get({ url: origin, name: 'synthetic' })
  const library = createLocalMedia(profile.data, () => null, async () => assert.fail('Download inesperado'), profile.base)
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  if (mode === 'legacy' || mode === 'seed') {
    assert.deepEqual(await prefs(), keys.map(() => null))
    assert.deepEqual(await cookies(), [])
    assert.equal(await browserValue(), undefined)
    assert.equal((await library.status()).configured, false)
    await contents.executeJavaScript(`(${JSON.stringify(keys)}).forEach(key => localStorage.setItem('chan.v2.' + key, '${marker}'))`)
    await browserValue(marker)
    await site.cookies.set({ url: origin, name: 'synthetic', value: marker, expirationDate: Date.now() / 1000 + 3600 })
    await site.cookies.flushStore()
    session.defaultSession.flushStorageData()
    await library.chooseLibrary()
    assert.equal(JSON.parse(readFileSync(join(profile.data, 'pasta-midia.json'), 'utf8')), folder)
    // Dados existentes em disco conservam a mesma raiz usada pelos respectivos serviços.
    mkdirSync(join(profile.data, 'salvos'))
    writeFileSync(join(profile.data, 'salvos', 'synthetic.json'), marker)
    mkdirSync(join(profile.data, 'senhas-exclusao'))
    writeFileSync(join(profile.data, 'senhas-exclusao', 'synthetic.bin'), marker)
  } else {
    assert.deepEqual(await prefs(), keys.map(() => marker))
    assert.deepEqual((await cookies()).map(cookie => cookie.value), [marker])
    assert.equal(await browserValue(), marker)
    assert.equal((await library.status()).configured, true)
    assert.equal(readFileSync(join(profile.data, 'salvos', 'synthetic.json'), 'utf8'), marker)
    assert.equal(readFileSync(join(profile.data, 'senhas-exclusao', 'synthetic.bin'), 'utf8'), marker)
  }
  if (mode === 'hold') {
    writeFileSync(join(root, 'locked'), marker)
    for (let i = 0; i < 300; i++) {
      if (existsSync(join(root, 'stop'))) return
      await wait(100)
    }
    assert.fail('Tempo de espera pela segunda instância esgotado.')
  }
}
