import { embedLink, parseEmbed } from '../shared/embed'
import { app, BrowserWindow, clipboard, dialog, Menu, net, shell, ipcMain, protocol, session, type IpcMainInvokeEvent, type Session } from 'electron'
import { constants } from 'node:fs'
import { lstat, open, unlink } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Result } from '../shared/domain'
import { boardCode, officialPage, PARTITION, postNumber, siteUrl } from '../shared/site'
import { createAdapter, createSiteFetch, evaluateSiteRequest, SiteError, type Fetch } from './adapter'
import { compatibleMediaType, imageTypes, videoTypes } from './vichan'
import { extension, mimeByExtension, validFilename } from '../shared/composer'
import { createLocalMedia } from './library'
import { createDeletion } from './deletion'
import { createPosting } from './posting'
import { createMediaAccess, isVerificationHtml, mediaUrl, verificationUrl } from './media-origin'
import { createSessionAccess, type VerificationWindowCallbacks } from './session-access'

const mediaScheme = 'chan-media'
protocol.registerSchemesAsPrivileged([mediaScheme, 'chan-file'].map(scheme => ({
  scheme, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
})))

const development = process.argv.includes('--vite-dev')
const rendererFile = join(__dirname, '../../dist/index.html')
const devPort = Number(process.argv.find(arg => arg.startsWith('--vite-port='))?.slice(12) ?? 5174)
if (development && (!Number.isInteger(devPort) || devPort < 1 || devPort > 65535)) throw new Error('Porta de desenvolvimento inválida.')
const rendererUrl = development ? `http://127.0.0.1:${devPort}/` : pathToFileURL(rendererFile).href
const isolated = { sandbox: true, contextIsolation: true, nodeIntegration: false }
let mainWindow: BrowserWindow | null = null
const officialWindows = new Map<string, BrowserWindow>()
const verificationAttachments = new WeakMap<BrowserWindow, VerificationWindowCallbacks>()

async function pageHasVerificationChallenge(window: BrowserWindow): Promise<boolean> {
  if (window.isDestroyed()) return false
  try {
    siteUrl(window.webContents.getURL())
    const html: unknown = await window.webContents.executeJavaScript('document.documentElement?.outerHTML?.slice(0, 98304) ?? ""')
    return typeof html === 'string' && isVerificationHtml(html)
  } catch {
    return false
  }
}

function createOfficialWindow(target: string, review = false, hidden = false, onNonReviewLoad?: (window: BrowserWindow) => void) {
  const key = (review ? 'review:' : '') + target
  const existing = officialWindows.get(key)
  if (existing && !existing.isDestroyed()) {
    if (!hidden && !existing.isVisible()) existing.show()
    existing.focus()
    return { window: existing, loaded: Promise.resolve(), reused: true }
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
    try { siteUrl(url) } catch {
      event.preventDefault()
      try {
        const parsed = new URL(url)
        if (parsed.protocol === 'http:' && ['1500chan.org', 'www.1500chan.org'].includes(parsed.host)
            && !parsed.username && !parsed.password && (!parsed.port || parsed.port === '80')) {
          parsed.protocol = 'https:'
          parsed.port = ''
          if (!window.isDestroyed()) void window.loadURL(parsed.href).catch(() => {})
        }
      } catch { /* Destino fora do site oficial bloqueado. */ }
    }
  }
  window.webContents.on('will-navigate', event => guard(event, event.url))
  window.webContents.on('will-redirect', event => {
    if (event.isMainFrame) guard(event, event.url)
  })
  if (!review && onNonReviewLoad) {
    window.webContents.on('did-finish-load', () => onNonReviewLoad(window))
  }
  window.on('closed', () => officialWindows.delete(key))
  return { window, loaded: navigateOfficial(window, target), reused: false }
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

function createManualSessionFetch(siteSession: Session): Fetch {
  const fallback = siteSession.fetch.bind(siteSession)
  return async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    if (init.redirect !== 'manual' || (method !== 'GET' && method !== 'HEAD')) {
      return fallback(url, init)
    }
    return new Promise<Response>((resolve, reject) => {
      if (init.signal?.aborted) {
        reject(init.signal.reason ?? new DOMException('Aborted', 'AbortError'))
        return
      }
      const req = net.request({ url, method, session: siteSession, redirect: 'manual', useSessionCookies: true })
      if (init.headers) {
        const entries = init.headers instanceof Headers
          ? init.headers.entries()
          : Array.isArray(init.headers) ? init.headers : Object.entries(init.headers)
        for (const [name, value] of entries) {
          if (value !== undefined) req.setHeader(name, String(value))
        }
      }
      let settled = false
      const onAbort = () => {
        if (settled) return
        settled = true
        req.abort()
        reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      init.signal?.addEventListener('abort', onAbort, { once: true })
      const finish = (action: () => void) => {
        if (settled) return
        settled = true
        init.signal?.removeEventListener('abort', onAbort)
        action()
      }
      const toHeaders = (raw: Record<string, string | string[]> | undefined) => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(raw ?? {})) {
          if (Array.isArray(value)) value.forEach(item => headers.append(name, item))
          else if (typeof value === 'string') headers.set(name, value)
        }
        return headers
      }
      req.on('redirect', (statusCode, _method, redirectUrl, responseHeaders) => {
        const headers = toHeaders(responseHeaders)
        if (redirectUrl && !headers.has('location')) headers.set('location', redirectUrl)
        finish(() => resolve(new Response(null, { status: statusCode, headers })))
        req.abort()
      })
      req.on('response', response => {
        const headers = toHeaders(response.headers)
        const status = response.statusCode ?? 200
        if ([204, 205, 304].includes(status) || method === 'HEAD') {
          response.on('data', () => {})
          finish(() => resolve(new Response(null, { status, headers })))
          return
        }
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            response.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
            response.on('end', () => { try { controller.close() } catch { /* Stream encerrado. */ } })
            response.on('error', error => { try { controller.error(error) } catch { /* Stream encerrado. */ } })
          },
          cancel() {
            req.abort()
          },
        })
        finish(() => resolve(new Response(stream, { status, headers })))
      })
      req.on('error', error => {
        finish(() => reject(new TypeError(error.message)))
      })
      req.end()
    })
  }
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
        retryAfterMs: error instanceof SiteError ? error.retryAfterMs : undefined,
        verificationRequired: error instanceof SiteError ? error.verificationRequired : undefined }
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
  let blockedExternalCount = 0
  let allowReviewPost: ((webContentsId: number) => boolean) | undefined
  siteSession.webRequest.onBeforeRequest((details, done) => {
    const decision = evaluateSiteRequest(details, allowReviewPost)
    if (decision.blockedExternal) blockedExternalCount++
    if (decision.cancel) done({ cancel: true })
    else if (decision.redirectURL) done({ redirectURL: decision.redirectURL })
    else done({})
  })
  const fetch = createSiteFetch(createManualSessionFetch(siteSession), () => {
    if (!blockedExternalCount) return false
    blockedExternalCount--
    return true
  })

  let sessionAccess: ReturnType<typeof createSessionAccess> | undefined
  const media = createMediaAccess(fetch, url => sessionAccess?.reportRestricted({ url }))
  const adapter = createAdapter(fetch, context => sessionAccess?.reportRestricted({ board: context.board }))

  const notifySiteWindowLoad = (window: BrowserWindow) => {
    if (!sessionAccess?.isRestricted() || verificationAttachments.has(window)) return
    void pageHasVerificationChallenge(window).then(stillChallenge => {
      sessionAccess?.onOfficialPageLoaded(stillChallenge)
    })
  }

  sessionAccess = createSessionAccess({
    probeMedia: (url, signal) => media.probe(url, signal),
    async findProbeMedia(board) {
      const candidates = [...new Set([board, 'b', 'pc', 'mod'].filter((code): code is string => Boolean(code)))]
      for (const code of candidates) {
        try {
          const threads = await adapter.catalog(code)
          for (const summary of threads) {
            for (const file of summary.op.attachments) {
              const address = !file.spoiler && file.thumbnail ? file.thumbnail : file.url
              if (address) return mediaUrl(address)
            }
          }
          return mediaUrl('https://1500chan.org/static/spoiler.png')
        } catch { /* Tenta a próxima board candidata se disponível. */ }
      }
      return undefined
    },
    async openVerificationWindow(callbacks) {
      const { window, loaded } = createOfficialWindow(verificationUrl, false, false, notifySiteWindowLoad)
      const firstAttachment = !verificationAttachments.has(window)
      verificationAttachments.set(window, callbacks)
      if (firstAttachment) {
        let initialLoadSettled = false
        window.webContents.on('did-finish-load', () => {
          if (!initialLoadSettled) return
          const active = verificationAttachments.get(window)
          if (!active) return
          void pageHasVerificationChallenge(window).then(stillChallenge => active.onFinishLoad(stillChallenge))
        })
        window.once('closed', () => {
          const active = verificationAttachments.get(window)
          verificationAttachments.delete(window)
          active?.onClosed()
        })
        await loaded
        initialLoadSettled = true
        const stillChallenge = await pageHasVerificationChallenge(window)
        if (!stillChallenge) callbacks.onFinishLoad(false)
      } else {
        await loaded
      }
      return {
        isOpen: () => !window.isDestroyed(),
        focus: () => {
          if (window.isDestroyed()) return
          if (!window.isVisible()) window.show()
          window.focus()
        },
        close: () => {
          if (!window.isDestroyed()) window.close()
        },
      }
    },
    onRestored() {
      media.resetVerification()
      adapter.resetCooldown()
    },
    onEvent(event) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('chan:session-event', event)
      }
    },
  })

  const downloadOriginal = async (value: unknown) => {
    const url = mediaUrl(value)
    if (!url.pathname.includes('/src/')) throw new Error('Informe o endereço do arquivo original.')
    const response = await media.get(url, AbortSignal.timeout(60000))
    const filename = decodeURIComponent(url.pathname.split('/').at(-1)!)
    const mime = mimeByExtension[extension(filename)]
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (!response.ok || !response.body || !compatibleMediaType(type, mime)) {
      await response.body?.cancel()
      throw new Error(response.status === 428 ? 'O site solicita verificação para este arquivo.' : 'O original não está disponível. Abra o anexo no site e tente novamente.')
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
    if (!size) throw new Error('O servidor enviou um arquivo vazio. Tente novamente.')
    return { bytes: Buffer.concat(chunks), filename }
  }
  const library = createLocalMedia(app.getPath('userData'), () => mainWindow, downloadOriginal)
  siteSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (/^(?:\.)?(?:www\.)?1500chan\.org$/i.test(cookie.domain ?? '')) {
      sessionAccess?.onCookieChanged(removed)
    }
  })
  register('chan:copy-media-text', async value => {
    if (typeof value !== 'string' || value.length > 1000) throw new Error('Texto inválido.')
    clipboard.writeText(value)
  })
  register('chan:open-embed', async value => {
    const embed = typeof value === 'string' && parseEmbed(value)
    if (!embed) throw new Error('Link de mídia inválido.')
    await shell.openExternal(embedLink(embed))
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
    await createOfficialWindow(target.href, false, false, notifySiteWindowLoad).loaded
  })
  register('chan:download-media', async (value, name) => {
    const url = mediaUrl(value)
    if (!url.pathname.includes('/src/')) throw new Error('Informe o endereço do arquivo original.')
    let filename: string
    try { filename = validFilename(name) }
    catch {
      filename = validFilename(decodeURIComponent(url.pathname.split('/').at(-1)!))
    }
    const window = mainWindow
    if (!window) return false
    const selected = await dialog.showSaveDialog(window, { title: 'Salvar mídia', defaultPath: join(app.getPath('downloads'), filename) })
    if (selected.canceled || !selected.filePath) return false
    const { bytes } = await downloadOriginal(url.href)
    const path = selected.filePath
    const output = await open(path, 'wx').catch(error => {
      if (error?.code === 'EEXIST') throw new Error('Já existe um arquivo nesse destino. Escolha outro nome.')
      throw new Error('Não foi possível criar o arquivo. Escolha uma pasta com permissão de gravação.')
    })
    try {
      await output.writeFile(bytes)
      await output.sync()
      if ((await output.stat()).size !== bytes.length) throw new Error('Gravação incompleta.')
      await output.close()
    } catch {
      const written = await output.stat().catch(() => undefined)
      const destination = await lstat(path).catch(() => undefined)
      if (written && destination && written.dev === destination.dev && written.ino === destination.ino) {
        await unlink(path).catch(() => {})
      }
      await output.close().catch(() => {})
      throw new Error('Não foi possível concluir a gravação. Verifique o espaço disponível e tente novamente.')
    }
    return true
  })
  const posting = createPosting(app.getPath('userData'), siteSession, fetch,
    (url, hidden) => createOfficialWindow(url, true, hidden),
    library.cached, event => {
      if (event.state === 'confirmed') adapter.invalidate(event.post.board, event.post.threadId)
      mainWindow?.webContents.send('chan:posting-event', event)
    }, board => sessionAccess?.reportRestricted({ board }))
  allowReviewPost = posting.allowPostRequest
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
  register('chan:verify', () => sessionAccess!.openManual())
  register('chan:session-state', async () => sessionAccess!.current())
  register('chan:retry-media', () => sessionAccess!.retryNow())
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
  register('chan:library-status', library.status)
  register('chan:clear-library', library.clear)
  register('chan:list-library', library.list)
  register('chan:library-duplicates', library.duplicates)
  register('chan:attach-library', library.attach)
  register('chan:save-library', library.save)
  register('chan:mkdir-library', library.createFolder)
  register('chan:rename-library', library.rename)
  register('chan:open-library', library.open)
  register('chan:validate-board', code => adapter.validateBoard(boardCode(code)))
  register('chan:discover', () => adapter.discover())
  register('chan:catalog', board => adapter.catalog(boardCode(board)))
  register('chan:thread', (board, id) => adapter.thread(boardCode(board), postNumber(id)))
  register('chan:board-page', (board, page) => adapter.boardPage(boardCode(board), page))
  register('chan:open-site', (board, id, view) => createOfficialWindow(officialPage(board, id, view), false, false, notifySiteWindowLoad).loaded)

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

  // Páginas file: não enviam Referer. Identifique o aplicativo somente na navegação do player.
  const appId = app.getName().toLowerCase()
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(appId)) {
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*'] },
      (details, done) => {
        const headers = details.requestHeaders
        if (details.webContentsId === mainWindow?.webContents.id && details.resourceType === 'subFrame') {
          for (const name of Object.keys(headers)) if (name.toLowerCase() === 'referer') delete headers[name]
          headers.Referer = 'https://' + appId + '/'
        }
        done({ requestHeaders: headers })
      })
  }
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
