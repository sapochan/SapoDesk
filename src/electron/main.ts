import { mediaEditor } from './editor'
import { imageImports } from './image-import'
import { embedLink, parseEmbed } from '../shared/embed'
import { app, BrowserWindow, clipboard, dialog, Menu, shell, ipcMain, protocol, session, type IpcMainInvokeEvent } from 'electron'
import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Result } from '../shared/domain'
import { boardCode, officialPage, PARTITION, postNumber, siteUrl } from '../shared/site'
import { MissingDocument, createAdapter, createSiteFetch, evaluateSiteRequest, SiteError } from './adapter'
import { createManualSessionFetch, isolatedCoverFetch, mediaHandler, youtubeCoverHandler } from './media-transport'
import { installTextMenu } from './text-menu'
import { createDownloads } from './downloads'
import { createArchive, registerArchive } from './archive'
import { legacyCollection } from './legacy-collection'
import { legacyHistoryKey, personalHistory } from './personal-history'
import { openCommentLink } from './comment-links'
import { extension, mimeByExtension } from '../shared/composer'
import { version, noFollow } from './file-tree'
import { createLocalMedia } from './library'
import { createDeletion } from './deletion'
import { configureDeletionPasswordStorage } from './deletion-passwords'
import { createPosting } from './posting'
import { createFlagDiagnostics, type FlagDiagnostics } from './posting-diagnostics'
import { createMediaAccess, mediaUrl, verificationUrl } from './media-origin'
import { isVerificationHtml } from './html'
import { createSessionAccess } from './session-access'
import { profileData } from './profile-data'
import { devProfileRestartCode, profileRestartArgs, startProfile } from './profiles'

configureDeletionPasswordStorage()
const profile = startProfile(app, process.argv)
if (!profile) app.quit()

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
let switchingProfile = false
let mainWindow: BrowserWindow | null = null
const officialWindows = new Map<string, { window: BrowserWindow; loaded: Promise<void> }>()

async function verificationPage(window: BrowserWindow): Promise<string | undefined> {
  if (window.isDestroyed()) return
  try {
    const address = siteUrl(window.webContents.getURL()).href
    const html: unknown = await window.webContents.executeJavaScript('document.documentElement?.outerHTML?.slice(0, 98304) ?? ""')
    if (typeof html === 'string' && !window.isDestroyed() && window.webContents.getURL() === address
        && isVerificationHtml(html, address)) return address
  } catch {
    // A janela pode ter fechado ou navegado durante a inspeção.
  }
}

async function fillVerificationPage(window: BrowserWindow, address: string) {
  await window.webContents.executeJavaScript(`
    (() => {
      if (location.href !== ${JSON.stringify(address)}) return
      const form = document.querySelector('form[name=contact]')
      if (!form || form.method !== 'post' || new URL(form.action).origin !== location.origin
          || new URL(form.action).pathname !== '/contact.php') return
      const entries = Object.entries({ email: 'sage', name: 'Anônimo', check: 'Eu sei usar acentuação e pontuação.' })
      const fields = entries.map(([name]) => form.elements.namedItem(name))
      if (!fields.every(field => field instanceof HTMLInputElement && field.type === 'text'
          && !field.matches(':disabled') && !field.readOnly)) return
      fields.forEach((field, index) => {
        if (field.value === '') field.value = entries[index][1]
      })
      for (const name of ['body', 'captcha']) {
        const field = form.elements.namedItem(name)
        if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement && field.type === 'text') field.value = ''
      }
      const submit = [...form.elements].find(field =>
        (field instanceof HTMLInputElement || field instanceof HTMLButtonElement)
        && field.type === 'submit' && field.name === 'contact' && !field.matches(':disabled'))
      submit?.focus()
    })()
  `)
}

function createOfficialWindow(target: string, review: boolean, prepare: (window: BrowserWindow) => Promise<void>, key = (review ? 'review:' : '') + target) {
  const existing = officialWindows.get(key)
  if (existing && !existing.window.isDestroyed()) {
    if (existing.window.isVisible()) existing.window.focus()
    return existing
  }
  const window = new BrowserWindow({
    width: 1080, height: 800, show: false, title: '1500chan · Site oficial',
    webPreferences: { ...isolated, partition: PARTITION,
      preload: review ? join(__dirname, 'posting-preload.js') : undefined },
  })
  window.webContents.setWindowOpenHandler(({ url, postBody }) => {
    try {
      if (!postBody) void window.loadURL(siteUrl(url).href).catch(() => {})
    } catch { /* Links externos não ganham uma janela privilegiada. */ }
    return { action: 'deny' }
  })
  const guard = (event: Electron.Event, url: string) => {
    try { siteUrl(url) } catch {
      try {
        const parsed = new URL(url)
        // A sessão converte GET/HEAD oficiais para HTTPS antes da requisição.
        if (parsed.protocol === 'http:' && ['1500chan.org', 'www.1500chan.org'].includes(parsed.host)
            && !parsed.username && !parsed.password) return
      } catch { /* Destino fora do site oficial bloqueado. */ }
      event.preventDefault()
    }
  }
  window.webContents.on('will-navigate', event => guard(event, event.url))
  window.webContents.on('will-redirect', event => {
    if (event.isMainFrame) guard(event, event.url)
  })
  window.on('closed', () => officialWindows.delete(key))
  const loaded = prepare(window).catch(error => {
    if (!window.isDestroyed()) window.close()
    throw error
  })
  const result = { window, loaded }
  officialWindows.set(key, result)
  return result
}

function createWindow(onClose: () => void) {
  const window = new BrowserWindow({
    width: 1200, height: 820, minWidth: 680, backgroundColor: '#12151c',
    webPreferences: { ...isolated, preload: join(__dirname, 'preload.js'), additionalArguments: ['--sapodesk-acervo'] },
  })
  mainWindow = window
  installTextMenu(window)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.on('will-redirect', event => event.preventDefault())
  window.webContents.on('did-navigate', onClose)
  window.webContents.on('render-process-gone', onClose)
  window.on('closed', () => {
    mainWindow = null
    if (!switchingProfile) onClose()
  })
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
        unavailable: error instanceof MissingDocument,
        stopMonitoring: error instanceof MissingDocument && error.status === 410,
        globalCooldown: error instanceof SiteError && error.globalCooldown,
        retryAfterMs: error instanceof SiteError ? error.retryAfterMs : undefined,
        verificationRequired: error instanceof SiteError ? error.verificationRequired : undefined }
    }
  })
}

if (profile) void app.whenReady().then(async () => {
  const history = personalHistory(profile.base, profile.get(profile.id))
  const collection = legacyCollection(profile.base, history, [
    pathToFileURL(rendererFile).href, 'http://127.0.0.1:5174/', rendererUrl,
  ])
  const migrationErrors = new Set<string>()
  for (const origin of profile.list().profiles) {
    try { await collection.migrate(origin, profile.pathFor(origin.id)) }
    catch (error) {
      migrationErrors.add(origin.id)
      console.error('Falha na preservação do acervo do perfil %s:', origin.id, error)
    }
  }
  const migrationWarning = 'O acervo de um ou mais perfis precisa de revisão. Os dados antigos foram mantidos.'
  const profileList = () => ({
    ...profile.list(), warning: migrationErrors.size ? migrationWarning : undefined,
  })
  Menu.setApplicationMenu(null)
  const siteSession = session.fromPartition(PARTITION)
  siteSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  siteSession.setPermissionCheckHandler(() => false)
  siteSession.on('will-download', event => event.preventDefault())

  siteSession.setSpellCheckerLanguages(['pt-BR'].filter(language => siteSession.availableSpellCheckerLanguages.includes(language)))
  let blockedExternalCount = 0
  let allowReviewPost: ReturnType<typeof createPosting>['allowPostRequest'] | undefined
  siteSession.webRequest.onBeforeRequest((details, done) => {
    const decision = evaluateSiteRequest(details, id => allowReviewPost?.(id, details) ?? true)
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
  let flagDiagnostics: FlagDiagnostics | undefined
  if (process.env.SAPODESK_FLAG_DIAGNOSTICS === '1') {
    try { flagDiagnostics = createFlagDiagnostics(profile.data, siteSession, development, fetch) }
    catch { console.error('Não foi possível iniciar o diagnóstico de Estadobolas.') }
  }

  let sessionAccess: ReturnType<typeof createSessionAccess> | undefined
  const media = createMediaAccess(fetch, (url, page) => sessionAccess?.reportRestricted({ url, page }))
  const adapter = createAdapter(fetch, context => sessionAccess?.reportRestricted(context))

  const openSitePage = (target: string, review = false, hidden = false) =>
    createOfficialWindow(target, review, async window => {
      const access = sessionAccess!
      const resume = async (page: string, destination: string) => {
        const board = /^\/([^/]+)\//.exec(new URL(destination).pathname)?.[1]
        access.reportRestricted({ page, board, blockedPage: destination })
        if (!(await access.waitForRestore())) throw new Error('A verificação oficial ainda está pendente.')
        await window.loadURL(destination, { extraHeaders: 'Cache-Control: no-cache' })
        if (await verificationPage(window)) throw new Error('O site ainda pede verificação para este endereço.')
      }
      await window.loadURL(target)
      const page = await verificationPage(window)
      if (page) await resume(page, target)
      if (!hidden) window.show()
      if (review) return
      let lastPage = window.webContents.getURL()
      let destination = lastPage
      let resuming = false
      window.webContents.on('will-navigate', event => {
        try {
          const url = siteUrl(event.url)
          destination = /\.php$/i.test(url.pathname) ? lastPage : url.href
        } catch { destination = lastPage }
      })
      window.webContents.on('did-finish-load', () => {
        if (resuming) return
        void verificationPage(window).then(async page => {
          if (window.isDestroyed()) return
          if (!page) {
            access.onOfficialPageLoaded(false)
            lastPage = window.webContents.getURL()
            return
          }
          resuming = true
          window.hide()
          try {
            await resume(page, destination)
            lastPage = window.webContents.getURL()
            window.show()
          } catch {
            if (!window.isDestroyed()) window.close()
          } finally {
            resuming = false
          }
        })
      })
    })

  sessionAccess = createSessionAccess({
    probeMedia: (url, signal) => media.probe(url, signal),
    probePage: adapter.probePage,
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
    async openVerificationWindow(callbacks, address = verificationUrl) {
      const { window, loaded } = createOfficialWindow(siteUrl(address).href, false, async window => {
        const inspect = async () => {
          if (window.isDestroyed()) return
          const page = await verificationPage(window)
          if (window.isDestroyed()) return
          if (page) await fillVerificationPage(window, page)
          callbacks.onFinishLoad(Boolean(page))
        }
        window.once('closed', callbacks.onClosed)
        await window.loadURL(address, { extraHeaders: 'Cache-Control: no-cache' })
        await inspect()
        window.webContents.on('did-finish-load', () => { void inspect().catch(() => {}) })
        window.show()
      }, 'verification')
      await loaded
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
      // Respeita a validade concedida pelo site, inclusive cookies só de sessão.
      void siteSession.cookies.flushStore().catch(() => {})
    },
    onEvent(event) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('chan:session-event', event)
      }
    },
  })

  const nativeMedia = mediaHandler(media)
  const covers = youtubeCoverHandler(isolatedCoverFetch(session.fromPartition('youtube-covers')))
  const serveMedia = (request: Request) => request.url.startsWith('chan-media://youtube/') ? covers(request) : nativeMedia(request)
  protocol.handle(mediaScheme, serveMedia)
  const archive = createArchive(profile.base, request => {
    // Documentos podem ser salvos, mas não servidos pelo protocolo de leitura.
    const mime = mimeByExtension[extension(request.url)]
    return /^(application\/|text\/|image\/svg)/.test(mime)
      ? media.get(mediaUrl(request.url), request.signal) : serveMedia(request)
  }, () => mainWindow?.webContents.send('chan:archive-event'))
  registerArchive(archive, register)
  const downloads = createDownloads(profile.data, app.getPath('downloads'),
    (url, signal) => media.get(url, signal), {
      async choose() {
        if (!mainWindow) return
        const result = await dialog.showOpenDialog(mainWindow, { title: 'Pasta de downloads', properties: ['openDirectory'] })
        if (!result.canceled) return result.filePaths[0]
      },
      async saveAs(defaultPath) {
        if (!mainWindow) return
        const result = await dialog.showSaveDialog(mainWindow, { title: 'Salvar mídia', defaultPath })
        if (!result.canceled) return result.filePath
      },
    }, archive.resolve)
  const { downloadOriginal } = downloads
  const library = createLocalMedia(profile.data, () => mainWindow, downloadOriginal, profile.base, profile.base)
  const editor = mediaEditor(() => mainWindow, library, downloads)
  register('chan:editor-open', editor.open)
  register('chan:editor-open-drop', editor.openDrop)
  register('chan:editor-add-frames', editor.addFrames)
  register('chan:editor-copy-image', editor.copyImage)
  register('chan:editor-copy-png', editor.copyPng)
  register('chan:editor-choose-save', editor.chooseSave)
  register('chan:editor-render', editor.render)
  register('chan:editor-frame-image', editor.frameImage)
  register('chan:editor-publish', editor.publish)
  register('chan:editor-step', editor.step)
  register('chan:editor-thumb', editor.thumb)
  register('chan:editor-cancel', editor.cancel)
  register('chan:editor-close', editor.close)
  register('chan:editor-release', editor.release)
  const images = imageImports(rendererUrl, () => mainWindow, library, downloads)
  register('chan:image-search', images.search)
  register('chan:image-panel', images.panel)
  register('chan:image-copy', images.copy)
  register('chan:image-import', images.start)
  register('chan:image-confirm', images.confirm)
  register('chan:image-cancel', images.cancel)
  register('chan:image-save', images.saveDraft)
  siteSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (/^(?:\.)?(?:www\.)?1500chan\.org$/i.test(cookie.domain ?? '')) {
      sessionAccess?.onCookieChanged(removed)
    }
  })
  register('chan:copy-media-text', async value => {
    if (typeof value !== 'string' || value.length > 1000) throw new Error('Texto inválido.')
    clipboard.writeText(value)
  })
  register('chan:open-comment-link', (url, proof) => openCommentLink(url, proof, href => shell.openExternal(href)))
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
    await openSitePage(target.href).loaded
  })
  register('chan:download-media', downloads.save)
  register('chan:download-folder', downloads.folder)
  const posting = createPosting(profile.data, adapter.formOptions,
    (url, hidden) => openSitePage(url, true, hidden),
    library.cached, event => {
      if (event.state === 'confirmed') {
        adapter.invalidate(event.post.board, event.post.threadId)
        try { event = { ...event, post: history.publish(event.post) } }
        catch {
          event = { target: event.target, state: 'uncertain',
            message: 'Publicação confirmada pelo site. Não foi possível gravá-la em Meus posts.' }
        }
      }
      mainWindow?.webContents.send('chan:posting-event', event)
    }, collection.passwordPath(profile.id), flagDiagnostics)
  allowReviewPost = posting.allowPostRequest
  if (flagDiagnostics) ipcMain.on('chan:official-post-flags', (event, token, stage, automatic, manual, counts) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return
    let origin: string
    try { origin = siteUrl(event.senderFrame.url).origin } catch { return }
    posting.inspectFlags(event.sender.id, origin, token, stage, automatic, manual, counts)
  })
  ipcMain.on('chan:official-post-confirmation', (event, token, result, password) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return
    let origin: string
    try { origin = siteUrl(event.senderFrame.url).origin } catch { return }
    posting.confirm(event.sender.id, origin, token, result, password)
  })
  register('chan:personal-posts', async () => {
    // Também cobre a abertura posterior de uma origem de desenvolvimento.
    const raw = await mainWindow?.webContents.executeJavaScript('localStorage.getItem(' + JSON.stringify(legacyHistoryKey) + ')')
    if (typeof raw === 'string') history.importRecords(raw, profile.get(profile.id))
    return history.list()
  })
  const removeOwn = createDeletion(fetch, history.active, posting.storedPassword)
  register('chan:delete-own', async (target, password) => {
    const deleted = await removeOwn(target, password)
    adapter.invalidate(deleted.board, deleted.threadId)
    history.deleted(deleted)
    return deleted
  })
  register('chan:verify', () => sessionAccess!.openManual())
  register('chan:session-state', async () => sessionAccess!.current())
  register('chan:retry-media', () => sessionAccess!.retryNow())
  register('chan:media-status', async url => media.status(url))
  register('chan:form-options', posting.options)
  register('chan:review', (target, draft, password) => posting.review(target, draft, password))
  register('chan:publish', (target, draft, password) => posting.review(target, draft, password, true))
  register('chan:deletion-password-settings', async () => posting.passwordSettings())
  register('chan:set-default-deletion-password', async password => posting.setDefaultPassword(password))
  register('chan:choose-attachments', library.chooseAttachments)
  register('chan:add-attachment', library.addAttachment)
  register('chan:import-attachment', library.importAttachment)
  register('chan:choose-library', library.chooseLibrary)
  register('chan:library-status', library.status)
  register('chan:clear-library', library.clear)
  register('chan:scan', library.manager.scan)
  register('chan:recover-library', library.manager.recover)
  register('chan:acknowledge-library', library.manager.acknowledge)
  register('chan:release-library', async () => { library.cancelDuplicates(); await library.manager.release() })
  register('chan:cancel-scan', library.manager.cancelScan)
  register('chan:cancel-duplicates', async () => library.cancelDuplicates())
  register('chan:operate', library.manager.operate)
  register('chan:drop-files', library.manager.drop)
  register('chan:cancel-operation', async () => { library.cancelDuplicates(); await library.manager.cancel() })
  register('chan:reveal', library.manager.reveal)
  register('chan:copy-paths', library.manager.copyPaths)
  register('chan:library-duplicates', library.duplicates)
  register('chan:attach-library', library.attach)
  register('chan:save-library', library.save)
  register('chan:open-library', library.open)
  register('chan:validate-board', code => adapter.validateBoard(boardCode(code)))
  register('chan:discover', () => adapter.discover())
  register('chan:catalog', (board, fresh) => adapter.catalog(boardCode(board), fresh === true))
  register('chan:thread', (board, id, fresh) => adapter.thread(boardCode(board), postNumber(id), fresh === true))
  register('chan:board-flags', (board, page, ids) => adapter.boardFlags(boardCode(board), page, ids))
  register('chan:board-page', (board, page) => adapter.boardPage(boardCode(board), page))
  register('chan:open-site', (board, id, view) => openSitePage(officialPage(board, id, view)).loaded)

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
      if (request.method !== 'GET' || url.username || url.password || (url.search && url.host !== 'library') || url.hash) return new Response(null, { status: 400 })
      const parts = url.pathname.slice(1).split('/').map(decodeURIComponent)
      let path: string
      let mime: string
      if (url.host === 'import') return images.preview(request.url) ?? new Response(null, { status: 404 })
      if (url.host === 'editor' && parts.length === 1) {
        const item = editor.resolve(parts[0])
        path = item.path
        mime = item.mime
      } else if (url.host === 'archive') {
        const saved = archive.resolve(request.url)
        path = saved.path
        mime = saved.mime
      } else if (url.host === 'draft' && parts.length === 1) {
        const saved = await library.cached(parts[0])
        path = saved.path
        mime = saved.info.mime
      } else if (url.host === 'library' && parts.every(part => !part.includes('/'))) {
        const revision = url.searchParams.get('v')
        if (!revision?.startsWith(library.manager.current() + '.')) return new Response(null, { status: 404 })
        path = await library.filePath(parts.join('/'))
        mime = mimeByExtension[extension(path)] ?? ''
      } else return new Response(null, { status: 404 })
      if (!/^(?:image\/(?!svg)|video\/|audio\/)/.test(mime)) return new Response(null, { status: 415 })
      const input = await open(path, noFollow)
      const info = await input.stat({ bigint: true }).catch(async error => { await input.close(); throw error })
      const size = Number(info.size)
      if (!info.isFile() || (url.host === 'library' &&
          url.searchParams.get('v') !== library.manager.current() + '.' + version(info))) {
        await input.close()
        return new Response(null, { status: 404 })
      }
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
      const start = range ? Number(range[1]) : 0
      const end = range?.[2] ? Math.min(size - 1, Number(range[2])) : size - 1
      if (start > end) {
        await input.close()
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
      }
      const headers = new Headers({ 'Content-Type': mime, 'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' })
      if (url.host === 'archive' || url.host === 'editor') {
        headers.set('Access-Control-Allow-Origin', development ? new URL(rendererUrl).origin : 'null')
        headers.set('Cache-Control', 'no-store')
      }
      if (range) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
      return new Response(Readable.toWeb(input.createReadStream({ start, end })) as ReadableStream, {
        status: range ? 206 : 200, headers,
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  const close = () => {
    images.close()
    return editor.closeAll()
  }
  let managingProfile = false
  const preservedData = profileData(profile.base)
  register('chan:reset-browsing-data', async () => {
    const window = mainWindow
    if (switchingProfile || managingProfile || !window) throw new Error('Aguarde a operação atual.')
    managingProfile = true
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning', title: 'Redefinir dados de navegação',
        message: 'Redefinir os dados de navegação deste perfil?',
        detail: 'O aplicativo vai limpar os caches e recarregar a interface. Sua sessão no site e seus dados pessoais serão preservados.',
        buttons: ['Cancelar', 'Redefinir dados de navegação'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (response !== 1) return
      // A sessão oficial e os limites do servidor continuam ativos durante a recarga.
      const caches = await Promise.allSettled([session.defaultSession.clearCache(), siteSession.clearCache()])
      if (caches.some(result => result.status === 'rejected')) throw new Error('Não foi possível limpar todos os caches. Tente novamente.')
      adapter.clearCache()
      media.clearCache()
      if (!window.isDestroyed()) {
        await window.webContents.executeJavaScript('sessionStorage.clear()')
        if (!window.isDestroyed()) window.webContents.reloadIgnoringCache()
      }
    } finally { managingProfile = false }
  })
  register('chan:profiles', async () => profileList())
  register('chan:profile-create', async name => { profile.create(name); return profileList() })
  register('chan:profile-rename', async (id, name) => { profile.rename(id, name); return profileList() })
  register('chan:profile-remove', async id => {
    if (switchingProfile || managingProfile) throw new Error('Aguarde a operação atual.')
    const entry = profile.removable(id)
    if (migrationErrors.has(entry.id)) throw new Error(migrationWarning)
    managingProfile = true
    try {
      const { response } = await dialog.showMessageBox(mainWindow!, {
        type: 'warning', title: 'Excluir perfil', message: 'Excluir o perfil “' + entry.name + '”?',
        detail: 'A sessão e o cache do navegador serão removidos. Preferências, abas, histórico de leitura, rascunhos, notificações, favoritos e ocultos ficarão disponíveis para restauração em Perfis. Meus posts, suas senhas de exclusão, Salvos e suas mídias, e a /b/ folder serão preservados.',
        buttons: ['Cancelar', 'Excluir perfil'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (response === 1) {
        await preservedData.preserve(entry.id, profile.pathFor(id))
        profile.remove(id)
      }
      return profileList()
    } finally {
      managingProfile = false
    }
  })
  register('chan:profile-restore', async id => {
    if (switchingProfile || managingProfile) throw new Error('Aguarde a operação atual.')
    const { entry, path } = profile.preserved(id)
    managingProfile = true
    try {
      await preservedData.restore(entry.id, path, () => profile.restore(entry))
      return profileList()
    } finally { managingProfile = false }
  })
  register('chan:profile-switch', async id => {
    const target = profile.get(id)
    const window = mainWindow
    if (target.id === profile.id || !window) return
    if (switchingProfile || managingProfile) throw new Error('Aguarde a operação atual.')
    switchingProfile = true
    // Fechar normalmente executa os salvamentos e respeita os avisos do renderer.
    const closed = await new Promise<boolean>(resolve => {
      const contents = window.webContents
      const prevented = () => {
        window.removeListener('closed', finished)
        resolve(false)
      }
      const finished = () => {
        if (!contents.isDestroyed()) contents.removeListener('will-prevent-unload', prevented)
        resolve(true)
      }
      contents.once('will-prevent-unload', prevented)
      window.once('closed', finished)
      window.close()
    })
    if (!closed) {
      switchingProfile = false
      return
    }
    try {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
      library.cancelDuplicates()
      await close()
      session.defaultSession.flushStorageData()
      siteSession.flushStorageData()
      await Promise.all([siteSession.cookies.flushStore(), session.defaultSession.cookies.flushStore()])
      profile.select(target.id)
      if (development) app.exit(devProfileRestartCode)
      else {
        app.relaunch({ args: profileRestartArgs(process.argv.slice(1)) })
        app.quit()
      }
    } catch {
      switchingProfile = false
      createWindow(close)
      dialog.showErrorBox('Perfis', 'Não foi possível reiniciar no perfil selecionado.')
    }
  })
  createWindow(close)
  app.on('second-instance', () => {
    if (switchingProfile) return
    if (!mainWindow) createWindow(close)
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  app.on('activate', () => { if (!switchingProfile && !mainWindow) createWindow(close) })
}).catch(error => {
  console.error(error)
  dialog.showErrorBox('SapoDesk', 'Não foi possível abrir o armazenamento local. Os dados existentes foram mantidos.')
  app.quit()
})
app.on('window-all-closed', () => { if (!switchingProfile && process.platform !== 'darwin') app.quit() })
