import { BrowserWindow, clipboard, ipcMain, Menu, session, shell, WebContentsView } from 'electron'
import { join } from 'node:path'
import type { Control, Destination, SearchState, Transfer } from '../shared/internet'
import { imageSource, publicHost, searchUrl, webUrl } from './image-source'

export type ImageAction = 'attach' | 'continue' | 'save' | 'saveAs' | 'edit'
type Run = (destination: Destination, urls: string[], action: ImageAction) => void

function privateSession() {
  const isolated = session.fromPartition('internet-images', { cache: false })
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_wc, _permission, answer) => answer(false))
  isolated.setDevicePermissionHandler(() => false)
  isolated.on('will-download', event => event.preventDefault())
  const checks = new Map<string, Promise<boolean>>()
  isolated.webRequest.onBeforeRequest((details, done) => {
    const url = webUrl(details.url)
    if (!url) return done({ cancel: true })
    const host = url.hostname
    let check = checks.get(host)
    if (!check) {
      check = publicHost(host).then(() => true, () => false)
      checks.set(host, check)
      setTimeout(() => checks.delete(host), 30000).unref()
    }
    void check.then(ok => done({ cancel: !ok }))
  })
  return isolated
}

export function createImageSearch(renderer: string, run: Run, cancel: () => void) {
  const barUrl = renderer + '#images'
  let isolated: Electron.Session | undefined
  let active: { win: BrowserWindow; destination: Destination; update: (value?: Transfer) => void; clear: () => void } | undefined

  function open(destination: Destination) {
    if (active) {
      active.destination = destination
      active.clear()
      active.win.show()
      active.win.focus()
      return
    }
    const win = new BrowserWindow({
      width: 1060, height: 760, minWidth: 630, minHeight: 380, backgroundColor: '#181b21',
      title: 'Buscar na internet · SapoDesk',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false,
        preload: join(__dirname, 'search-preload.js') },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.webContents.on('will-redirect', event => event.preventDefault())
    isolated ??= privateSession()
    const view = new WebContentsView({ webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      navigateOnDragDrop: false, spellcheck: false, disableDialogs: true, webviewTag: false, backgroundThrottling: true,
    } })
    const web = view.webContents
    web.setAudioMuted(true)
    const history = web.navigationHistory
    win.contentView.addChildView(view)
    view.setVisible(false)
    function bounds() {
      const [width, height] = win.getContentSize()
      view.setBounds({ x: 0, y: 76, width, height: Math.max(1, height - 76) })
    }
    win.on('resize', bounds)
    bounds()
    const selected = new Set<string>()
    let transfer: Transfer | undefined, error = ''
    function update(value?: Transfer) {
      if (web.isDestroyed() || win.isDestroyed() || active?.win !== win) return
      if (value) transfer = value
      const { target, folder } = active.destination
      const state: SearchState = {
        destination: [target && '/' + target.board + '/ ' + (target.threadId ? '#' + target.threadId : '· Novo fio'),
          folder !== undefined && '/b/ folder' + (folder ? ' › ' + folder : '')].filter(Boolean).join(' · '),
        attach: !!target, host: webUrl(web.getURL())?.hostname ?? '', loading: web.isLoading(),
        back: history.canGoBack(), forward: history.canGoForward(), selected: selected.size, transfer, error,
      }
      win.webContents.send('search:state', state)
    }
    active = { win, destination, update, clear() { selected.clear(); if (!transfer?.active) transfer = undefined; update() } }

    function navigate(value: string) {
      const url = webUrl(value)
      if (!url || web.isDestroyed()) return
      error = ''
      if (!transfer?.active) transfer = undefined
      view.setVisible(true)
      void web.loadURL(url.href).catch(() => { /* did-fail-load mostra a falha. */ })
    }
    web.setWindowOpenHandler(({ url, postBody }) => {
      if (!postBody) navigate(url)
      return { action: 'deny' }
    })
    web.on('will-frame-navigate', event => { if (!webUrl(event.url)) event.preventDefault() })
    web.on('will-redirect', event => { if (!webUrl(event.url)) event.preventDefault() })
    web.on('login', (event, _details, _auth, done) => { event.preventDefault(); done() })
    web.on('will-prevent-unload', event => event.preventDefault())
    web.on('did-start-navigation', event => {
      if (event.isMainFrame && webUrl(event.url)) { error = ''; update() }
    })
    web.on('did-start-loading', () => update())
    web.on('did-stop-loading', () => update())
    web.on('did-navigate-in-page', (_, _url, main) => { if (main) update() })
    web.on('did-fail-load', (_, code, _description, _url, main) => {
      if (main && code !== -3) { error = 'Falha ao abrir a página (' + code + ').'; update() }
    })

    web.on('context-menu', (_, params) => {
      if (params.mediaType !== 'image' || !active) return
      const { url, original, origin, thumbnail } = imageSource(params.srcURL, params.linkURL, params.pageURL)
      const dest = active.destination
      const available = !transfer?.active
      const act = (label: string, action: ImageAction, enabled = true) => ({
        label, enabled: available && enabled && !!url, click: () => { if (url) run(dest, [url], action) },
      })
      const direct = url && webUrl(url)?.href
      const picked = !!url && selected.has(url)
      Menu.buildFromTemplate([
        { label: thumbnail ? 'Miniatura · original não identificado' : original ? 'Link para a imagem' : 'Imagem exibida · resolução original não confirmada', enabled: false },
        act('Anexar ao post', 'attach', !!dest.target),
        act('Anexar e continuar pesquisando', 'continue', !!dest.target),
        { label: picked ? 'Remover da seleção' : 'Selecionar imagem', enabled: available && !!url && (picked || selected.size < 24),
          click: () => { if (url) { if (picked) selected.delete(url); else selected.add(url); update() } } },
        act('Editar', 'edit'),
        act('Salvar na /b/ folder', 'save'),
        act('Salvar como…', 'saveAs'),
        { type: 'separator' },
        { label: 'Copiar imagem', enabled: params.hasImageContents, click: () => web.copyImageAt(params.x, params.y) },
        { label: 'Copiar endereço da imagem', enabled: !!direct, click: () => { if (direct) void clipboard.writeText(direct).catch(() => { error = 'Falha ao copiar.'; update() }) } },
        { label: 'Abrir imagem original', enabled: !!direct && !thumbnail, click: () => { if (direct) navigate(direct) } },
        { label: 'Abrir página de origem', enabled: !!origin, click: () => { if (origin) navigate(origin) } },
      ]).popup({ window: win, x: params.x, y: params.y + view.getBounds().y })
    })

    function control(event: Electron.IpcMainEvent, action: Control) {
      if (!active || event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame ||
          event.senderFrame.url !== barUrl || web.isDestroyed()) return
      try {
        switch (action) {
          case 'ready': update(); break
          case 'back': if (history.canGoBack()) history.goBack(); break
          case 'forward': if (history.canGoForward()) history.goForward(); break
          case 'reload': web.reload(); break
          case 'stop': web.stop(); break
          case 'external': {
            const url = webUrl(web.getURL())
            if (url) void publicHost(url.hostname).then(() => shell.openExternal(url.href)).catch(() => { error = 'Não foi possível abrir o navegador.'; update() })
            break
          }
          case 'cancel': cancel(); break
          case 'clear': active.clear(); break
          case 'attach': case 'save':
            if (selected.size && !transfer?.active) { run(active.destination, [...selected], action); selected.clear(); update() }
            break
          default:
            if (action && typeof action === 'object') navigate(searchUrl(action.engine, action.query, action.gif))
        }
      } catch { error = 'Não foi possível iniciar a pesquisa.'; update() }
    }
    ipcMain.on('search:control', control)
    win.on('closed', () => {
      active = undefined
      ipcMain.removeListener('search:control', control)
      if (!web.isDestroyed()) web.close()
      void isolated?.clearStorageData()
    })
    void win.loadURL(barUrl).catch(() => { if (!win.isDestroyed()) win.close() })
  }
  return {
    configure(token: string) {
      if (active && active.destination.folder === undefined) active.destination.token = token
    },
    open, status: (value: Transfer) => active?.update(value),
    close: () => active?.win.close(), window: () => active?.win,
  }
}
