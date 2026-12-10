import { app, BrowserWindow, clipboard, dialog, Menu, shell, ipcMain, protocol, session, type IpcMainInvokeEvent } from 'electron'
import { constants } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Result } from '../shared/domain'
import { boardCode, officialPage, PARTITION, postNumber, siteUrl } from '../shared/site'
import { createAdapter, SiteError } from './adapter'
import { compatibleMediaType, imageTypes, videoTypes } from './vichan'
import { extension, mimeByExtension, validFilename } from '../shared/composer'
import { createLocalMedia } from './library'
import { createDeletion } from './deletion'
import { createPosting } from './posting'
import { createMediaAccess, mediaUrl, verificationUrl } from './media-origin'

const mediaScheme = 'chan-media'
protocol.registerSchemesAsPrivileged([mediaScheme, 'chan-file'].map(scheme => ({
  scheme, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
})))

const development = process.argv.includes('--vite-dev')
const rendererFile = join(__dirname, '../../dist/index.html')
const rendererUrl = development ? 'http://127.0.0.1:5173/' : pathToFileURL(rendererFile).href
const isolated = { sandbox: true, contextIsolation: true, nodeIntegration: false }
let mainWindow: BrowserWindow | null = null
const officialWindows = new Map<string, BrowserWindow>()

function createOfficialWindow(target: string, review = false, hidden = false) {
  const key = (review ? 'review:' : '') + target
  const existing = officialWindows.get(key)
  if (existing) {
    existing.focus()
    return { window: existing, loaded: Promise.resolve() }
  }
  const window = new BrowserWindow({
    width: 1080, height: 800, show: !hidden, title: '1500chan · Site oficial',
    webPreferences: { ...isolated, partition: PARTITION },
  })
  officialWindows.set(key, window)
  window.webContents.setWindowOpenHandler(({ url, postBody }) => {
    try {
      if (!postBody) void window.loadURL(siteUrl(url).href).catch(() => {})
    } catch { /* Links externos não ganham uma janela privilegiada. */ }
    return { action: 'deny' }
  })
  const guard = (event: Electron.Event, url: string) => {
    try { siteUrl(url) } catch { event.preventDefault() }
  }
  window.webContents.on('will-navigate', event => guard(event, event.url))
  window.webContents.on('will-redirect', event => {
    if (event.isMainFrame) guard(event, event.url)
  })
  window.on('closed', () => officialWindows.delete(key))
  return { window, loaded: navigateOfficial(window, target) }
}

function navigateOfficial(window: BrowserWindow, target: string) {
  return window.loadURL(target).catch(() => {
    if (!window.isDestroyed()) window.close()
    throw new Error('Não foi possível abrir o site oficial.')
  })
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1200, height: 820, minWidth: 680, backgroundColor: '#12151c',
    webPreferences: { ...isolated, preload: join(__dirname, 'preload.js') },
  })
  mainWindow = window
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.on('will-redirect', event => event.preventDefault())
  window.on('closed', () => { mainWindow = null })
  void (development ? window.loadURL(rendererUrl) : window.loadFile(rendererFile)).catch(console.error)
}

function register<T>(channel: string, handle: (...args: unknown[]) => Promise<T>) {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<Result<T>> => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame
        || event.senderFrame?.url !== rendererUrl) {
      return { ok: false, error: 'Origem da operação inválida.' }
    }
    try {
      return { ok: true, value: await handle(...args) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Operação indisponível.',
        retryAfterMs: error instanceof SiteError ? error.retryAfterMs : undefined }
    }
  })
}

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const siteSession = session.fromPartition(PARTITION)
  siteSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  siteSession.setPermissionCheckHandler(() => false)
  siteSession.on('will-download', event => event.preventDefault())

  siteSession.setSpellCheckerLanguages(['pt-BR'].filter(language => siteSession.availableSpellCheckerLanguages.includes(language)))
  const fetch = siteSession.fetch.bind(siteSession)
  const media = createMediaAccess(fetch)
  const downloadOriginal = async (value: unknown) => {
    const url = mediaUrl(value)
    if (!url.pathname.includes('/src/')) throw new Error('Informe o endereço do arquivo original.')
    const response = await media.get(url, AbortSignal.timeout(60000))
    const filename = decodeURIComponent(url.pathname.split('/').at(-1)!)
    const mime = mimeByExtension[extension(filename)]
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (!response.ok || !response.body || !compatibleMediaType(type, mime)) {
      await response.body?.cancel()
      throw new Error(response.status === 428 ? 'O site solicita verificação para este arquivo.' : 'O original não está disponível para importar.')
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 64 * 1024 * 1024) throw new Error('O arquivo excede 64 MiB.')
        chunks.push(chunk.value)
      }
    } finally { await reader.cancel().catch(() => {}) }
    return { bytes: Buffer.concat(chunks), filename }
  }
  const library = createLocalMedia(app.getPath('userData'), () => mainWindow, downloadOriginal)
  siteSession.cookies.on('changed', (_event, cookie) => {
    if (/^(?:\.)?(?:www\.)?1500chan\.org$/i.test(cookie.domain ?? '')) media.resetVerification()
  })
  register('chan:copy-media-text', async value => {
    if (typeof value !== 'string' || value.length > 1000) throw new Error('Texto inválido.')
    clipboard.writeText(value)
  })
  register('chan:open-media', async (value, reverse) => {
    const target = mediaUrl(value)
    if (!target.pathname.includes('/src/')) throw new Error('Original inválido.')
    if (reverse === 'iqdb' || reverse === 'imgops') {
      const external = reverse === 'iqdb' ? 'https://iqdb.org/?url=' + encodeURIComponent(target.href)
        : 'https://imgops.com/' + target.host + target.pathname
      await shell.openExternal(external)
      return
    }
    await createOfficialWindow(target.href).loaded
  })
  register('chan:download-media', async (value, name) => {
    const filename = validFilename(name)
    const window = mainWindow
    if (!window) return false
    const selected = await dialog.showSaveDialog(window, { title: 'Salvar mídia', defaultPath: filename })
    if (selected.canceled || !selected.filePath) return false
    const { bytes } = await downloadOriginal(value)
    await writeFile(selected.filePath, bytes, { flag: 'wx' }).catch(error => {
      if (error?.code === 'EEXIST') throw new Error('Já existe um arquivo nesse destino.')
      throw error
    })
    return true
  })
  const adapter = createAdapter(fetch)
  const posting = createPosting(app.getPath('userData'), siteSession, fetch, (url, hidden) => createOfficialWindow(url, true, hidden),
    library.cached, event => {
      if (event.state === 'confirmed') adapter.invalidate(event.post.board, event.post.threadId)
      mainWindow?.webContents.send('chan:posting-event', event)
    })
  const removeOwn = createDeletion(fetch, async () => {
    const contents = mainWindow?.webContents
    if (!contents || contents.getURL() !== rendererUrl) return []
    const value: unknown = await contents.executeJavaScript("JSON.parse(localStorage.getItem('chan.v2.personal-posts') || '[]')")
    return Array.isArray(value) ? value : []
  }, posting.storedPassword)
  register('chan:delete-own', async (target, password) => {
    const deleted = await removeOwn(target, password)
    adapter.invalidate(deleted.board, deleted.threadId)
    return deleted
  })
  register('chan:verify', () => createOfficialWindow(verificationUrl).loaded)
  register('chan:retry-media', async () => media.resetVerification())
  register('chan:media-status', async url => media.status(url))
  register('chan:form-options', posting.options)
  register('chan:review', (target, draft, password, remember) => posting.review(target, draft, password, remember))
  register('chan:publish', (target, draft, password, remember) => posting.review(target, draft, password, remember, true))
  register('chan:forget-password', posting.forgetPassword)
  register('chan:password-available', async () => posting.encryption())
  register('chan:choose-attachments', library.chooseAttachments)
  register('chan:add-attachment', library.addAttachment)
  register('chan:import-attachment', library.importAttachment)
  register('chan:choose-library', library.chooseLibrary)
  register('chan:list-library', library.list)
  register('chan:library-duplicates', library.duplicates)
  register('chan:attach-library', library.attach)
  register('chan:save-library', library.save)
  register('chan:mkdir-library', library.createFolder)
  register('chan:rename-library', library.rename)
  register('chan:open-library', library.open)
  register('chan:discover', () => adapter.discover())
  register('chan:catalog', board => adapter.catalog(boardCode(board)))
  register('chan:thread', (board, id) => adapter.thread(boardCode(board), postNumber(id)))
  register('chan:open-site', (board, id) => createOfficialWindow(officialPage(board, id)).loaded)

  protocol.handle(mediaScheme, async request => {
    try {
      const url = new URL(request.url)
      if (request.method !== 'GET' || url.protocol !== 'chan-media:') return new Response(null, { status: 400 })
      const target = mediaUrl(url.href)
      const fileName = target.pathname.split('/').at(-1) ?? ''
      const lower = extension(fileName)
      const audio = Object.fromEntries(Object.entries(mimeByExtension).filter(([, type]) => type.startsWith('audio/')))
      const types = /\/(?:thumb|static)\//.test(target.pathname) ? imageTypes : { ...imageTypes, ...videoTypes, ...audio }
      if (!Object.hasOwn(types, lower)) {
        media.unsupported(target)
        return new Response(null, { status: 415, headers: { 'Cache-Control': 'no-store' } })
      }
      const range = request.headers.get('range')
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120000)])
      const headersToSend = range && /^bytes=(?:\d+-\d*|-\d+)$/.test(range) ? { Range: range } : undefined
      let response = await media.get(target, signal, headersToSend)
      if (response.status === 404 && /\/thumb\/.*\.jpg$/i.test(target.pathname)) {
        await response.body?.cancel()
        const alternate = new URL(target)
        alternate.pathname = target.pathname.slice(0, -4) + '.jpeg'
        const candidate = await media.get(alternate, signal, headersToSend)
        if (candidate.ok) response = candidate
        else await candidate.body?.cancel()
      }
      const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if (!response.ok || !compatibleMediaType(contentType, types[lower])) {
        await response.body?.cancel()
        if (response.ok) media.unsupported(target)
        return new Response(null, { status: response.ok ? 415 : response.status >= 400 ? response.status : 502,
          headers: { 'Cache-Control': 'no-store' } })
      }
      const headers = new Headers({ 'Content-Type': types[lower], 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' })
      for (const name of ['Content-Range', 'Accept-Ranges', 'Content-Length']) {
        const value = response.headers.get(name)
        if (value && (name !== 'Content-Length' || !response.headers.has('content-encoding'))) headers.set(name, value)
      }
      return new Response(response.body, { status: response.status, headers })
    } catch {
      return new Response(null, { status: 502 })
    }
  })

  session.defaultSession.setSpellCheckerLanguages(['pt-BR'].filter(language =>
    session.defaultSession.availableSpellCheckerLanguages.includes(language)))
  protocol.handle('chan-file', async request => {
    try {
      const url = new URL(request.url)
      if (request.method !== 'GET' || url.username || url.password || url.search || url.hash) return new Response(null, { status: 400 })
      const parts = url.pathname.slice(1).split('/').map(decodeURIComponent)
      let path: string
      let mime: string
      if (url.host === 'draft' && parts.length === 1) {
        const saved = await library.cached(parts[0])
        path = saved.path
        mime = saved.info.mime
      } else if (url.host === 'library' && parts.every(part => !part.includes('/'))) {
        path = await library.filePath(parts.join('/'))
        mime = mimeByExtension[extension(path)] ?? ''
      } else return new Response(null, { status: 404 })
      if (!/^(?:image\/(?!svg)|video\/|audio\/)/.test(mime)) return new Response(null, { status: 415 })
      const input = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      const { size } = await input.stat().catch(async error => { await input.close(); throw error })
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
      const start = range ? Number(range[1]) : 0
      const end = range?.[2] ? Math.min(size - 1, Number(range[2])) : size - 1
      if (start > end) {
        await input.close()
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
      }
      const headers = new Headers({ 'Content-Type': mime, 'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' })
      if (range) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
      return new Response(Readable.toWeb(input.createReadStream({ start, end })) as ReadableStream, {
        status: range ? 206 : 200, headers,
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  createWindow()
  app.on('activate', () => { if (!mainWindow) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
