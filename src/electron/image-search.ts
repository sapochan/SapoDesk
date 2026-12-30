import { BrowserWindow, clipboard, ipcMain, Menu, session, shell, WebContentsView } from 'electron'
import { join } from 'node:path'
import type { AdvancedSearch, BrowserStatus, Control, Destination, ImageAction, PanelCommand, SearchState, Transfer } from '../shared/internet'
import { imageSource, publicHost, searchUrl, webUrl } from './image-source'
import { BingThumbnails, readBing } from './bing-results'

type Run = (destination: Destination, urls: string[], action: ImageAction | 'copy', win?: BrowserWindow) => Promise<boolean | undefined>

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
      if (checks.size >= 256) checks.delete(checks.keys().next().value!)
      checks.set(host, check)
      setTimeout(() => checks.delete(host), 30000).unref()
    }
    void check.then(ok => done({ cancel: !ok }))
  })
  return isolated
}

export function createImageSearch(renderer: string, run: Run, cancel: () => void, parent?: () => BrowserWindow | null) {
  const barUrl = renderer + '#images'
  let isolated: Electron.Session | undefined
  type Owner = { win: BrowserWindow; destination: Destination; view: WebContentsView }
  let active: Owner & { update: (value?: Transfer) => void; clear: () => void; busy: () => boolean
    selected: Set<string>; start: (initial?: AdvancedSearch) => void } | undefined
  let panel: Owner & { id: string; query: string; thumbs?: BingThumbnails; status: (attached?: boolean) => void; error?: string } | undefined

  function browser(animate = true) {
    isolated ??= privateSession()
    const view = new WebContentsView({ webPreferences: {
      imageAnimationPolicy: animate ? 'animate' : 'noAnimation',
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      navigateOnDragDrop: false, spellcheck: false, disableDialogs: true, webviewTag: false, backgroundThrottling: true,
    } })
    const web = view.webContents
    web.setAudioMuted(true)
    web.setWindowOpenHandler(({ url, postBody }) => {
      if (!postBody && webUrl(url)) void web.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    web.on('will-frame-navigate', event => { if (!webUrl(event.url)) event.preventDefault() })
    web.on('will-redirect', event => { if (!webUrl(event.url)) event.preventDefault() })
    web.on('login', (event, _details, _auth, done) => { event.preventDefault(); done() })
    web.on('will-prevent-unload', event => event.preventDefault())
    web.on('context-menu', (_, params) => {
      if (params.mediaType !== 'image') return
      const owner = active?.view === view ? active : panel?.view === view ? panel : undefined
      if (!owner) return
      const { destination: dest, win } = owner
      const advanced = owner === active
      const selected = advanced ? active?.selected : undefined
      const navigate = (url: string) => { if (webUrl(url)) void web.loadURL(url).catch(() => {}) }
      const { url, original, origin, thumbnail } = imageSource(params.srcURL, params.linkURL, params.pageURL)
      const available = !advanced || !active?.busy()
      const act = (label: string, action: ImageAction | 'copy', enabled = true) => ({
        label, enabled: available && enabled && !!url, click: async () => {
          if (!url) return
          const attached = await run(dest, [url], action, advanced ? win : undefined)
          if (attached && action === 'attach' && !advanced && panel?.view === view) panel.status(true)
        },
      })
      const direct = url && webUrl(url)?.href
      const picked = !!url && selected?.has(url)
      Menu.buildFromTemplate([
        { label: thumbnail ? 'Miniatura · original não identificado' : original ? 'Link para a imagem' : 'Imagem exibida · resolução original não confirmada', enabled: false },
        act('Anexar ao post', 'attach', !!dest.target),
        act('Anexar e continuar pesquisando', 'continue', !!dest.target),
        ...selected ? [{ label: picked ? 'Remover da seleção' : 'Selecionar imagem', enabled: available && !!url && (picked || selected.size < 24),
          click: () => { if (url) { if (picked) selected.delete(url); else selected.add(url); active?.update() } } }] : [],
        act('Editar', 'edit'),
        act('Salvar na /b/ folder', 'save'),
        act('Salvar como…', 'saveAs'),
        { type: 'separator' },
        url && /^(?:data:image\/(?:gif|webp);)|^[^?#]+\.(?:gif|webp)(?:[?#]|$)/i.test(url)
          ? act('Copiar imagem', 'copy')
          : { label: 'Copiar imagem', enabled: params.hasImageContents, click: () => web.copyImageAt(params.x, params.y) },
        { label: 'Copiar endereço da imagem', enabled: !!direct, click: () => { if (direct) void clipboard.writeText(direct).catch(() => { owner.win.webContents.send('chan:image-progress', {error:true,message:'Falha ao copiar.'}) }) } },
        { label: original ? 'Abrir imagem original' : 'Abrir imagem exibida', enabled: !!direct && !thumbnail, click: () => { if (direct) navigate(direct) } },
        { label: 'Abrir página de origem', enabled: !!origin, click: () => { if (origin) navigate(origin) } },
      ]).popup({ window: win, x: params.x + view.getBounds().x, y: params.y + view.getBounds().y })
    })

    return view
  }

  function disposePanel() {
    const current = panel
    panel = undefined
    current?.thumbs?.close()
    if (!current || current.view === active?.view) return
    if (!current.win.isDestroyed()) current.win.contentView.removeChildView(current.view)
    const web = current.view.webContents
    if (!web.isDestroyed()) { web.stop(); web.close() }
  }

  async function command(id: string, input: PanelCommand, destination?: Destination) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(id)) throw Error('Pesquisa inválida.')
    if (input.action === 'search') {
      const win = parent?.()
      if (!win || !destination) throw Error('Rascunho indisponível.')
      const { engine, query, gif } = input.search
      const url = searchUrl(engine, query, gif)
      disposePanel()
      const view = browser(input.animate)
      view.setVisible(false)
      view.setBounds({ x: 0, y: 0, width: 1080, height: 820 })
      win.contentView.addChildView(view)
      const web = view.webContents
      const status = (attached = false) => {
        if (panel?.view !== view || win.isDestroyed() || web.isDestroyed()) return
        const value: BrowserStatus = {id, attached, host: webUrl(web.getURL())?.hostname ?? '', error: panel.error, back: web.navigationHistory.canGoBack()}
        win.webContents.send('chan:browser-status', value)
      }
      panel = {id, query, view, win, destination, thumbs: engine === 'bing' ? new BingThumbnails(id) : undefined, status}
      web.on('did-navigate', (_, _url, code) => {
        if (panel?.view !== view) return
        if (code===429 || code===403) panel.error = 'Acesso limitado pelo provedor. Confira a página.'
        else if (code>=400) panel.error = 'Página indisponível (HTTP '+code+').'
        status()
      })
      web.on('did-navigate-in-page', (_, _url, main) => { if (main) status() })
      web.on('did-fail-load', (_, code, _description, _url, main) => {
        if (panel?.view === view && main && code !== -3) {
          panel.error = 'Falha ao abrir a página (' + code + ').'
          status()
        }
      })
      web.on('did-start-navigation', event => {
        if (panel?.view === view && event.isMainFrame) { panel.error = undefined; status() }
      })
      // Google e DuckDuckGo permanecem em navegação de primeiro nível.
      const loaded = web.loadURL(url).catch(() => {})
      if (engine !== 'bing') return {items: []}
      // O primeiro carregamento pode terminar durante uma navegação do próprio site.
      // Aguardar a página estabilizar sem repetir a consulta.
      const until = Date.now()+10000
      await Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 10000))])
      do {
        await new Promise(resolve => setTimeout(resolve, 180))
        if (panel?.view !== view || web.isDestroyed()) return
      } while (web.isLoadingMainFrame() && Date.now()<until)
      if (web.isLoadingMainFrame() || panel.error) return {items: []}
    }
    if (!panel || panel.id !== id) {
      if (input.action === 'bounds' || input.action === 'close') return
      throw Error('Abra a pesquisa novamente.')
    }
    const { view, win, thumbs } = panel
    const web = view.webContents
    if (input.action === 'close') { disposePanel(); return }
    if (active?.view === view || web.isDestroyed()) return
    if (input.action === 'bounds') {
      const r = input.rect
      const [width, height] = win.getContentSize()
      if (!r || ![r.x,r.y,r.width,r.height].every(Number.isSafeInteger) || r.x < 0 || r.y < 0 ||
          r.width < 40 || r.height < 36 || r.x + r.width > width || r.y + r.height > height) {
        view.setVisible(false)
        return
      }
      view.setBounds(r)
      web.setZoomFactor(r.width < 420 ? .56 : .65)
      view.setVisible(true)
      return
    }
    if (input.action === 'back') {
      if (web.navigationHistory.canGoBack()) web.navigationHistory.goBack()
      return
    }
    if (panel.error) return {items: [],message:panel.error}
    if (!thumbs || !['search','read','more'].includes(input.action)) return
    view.setVisible(false)
    view.setBounds({ x: 0, y: 0, width: 1080, height: 820 })
    web.setZoomFactor(1)
    try {
      const result = await readBing(web, panel.query, input.action === 'more')
      if (panel?.view !== view || active?.view === view) return
      if (panel.error) return {items: [],message:panel.error}
      for (const item of result.items) if (item.thumb.startsWith('https:')) item.preview = thumbs.add(item.thumb)
      return result
    }
    catch { return {items: [], message: 'Use a página do Bing.'} }
  }

  function open(destination: Destination, initial?: AdvancedSearch) {
    if (initial) {
      if (initial.url !== undefined && !webUrl(initial.url)) throw Error('Endereço inválido.')
      if (initial.query) searchUrl(initial.engine, initial.query, initial.gif)
    }
    if (active) {
      active.destination = destination
      active.clear()
      if (initial) active.start(initial)
      active.win.show()
      active.win.focus()
      return
    }
    const win = new BrowserWindow({
      width: 1060, height: 760, minWidth: 630, minHeight: 380, backgroundColor: '#181b21',
      title: 'Pesquisa avançada · SapoDesk',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false,
        preload: join(__dirname, 'search-preload.js') },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.webContents.on('will-redirect', event => event.preventDefault())
    const shared = initial?.panel && panel?.id === initial.panel ? panel : undefined
    const view = shared?.view ?? browser(initial?.animate)
    if (shared) shared.win.contentView.removeChildView(view)
    const web = view.webContents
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
    let seed = initial
    let transfer: Transfer | undefined, error = ''
    function update(value?: Transfer) {
      if (web.isDestroyed() || win.isDestroyed() || active?.win !== win) return
      if (value) transfer = value
      const { target, folder } = active.destination
      const state: SearchState = {
        initial: seed && {engine:seed.engine, query:seed.query, gif:seed.gif},
        destination: [target && '/' + target.board + '/ ' + (target.threadId ? '#' + target.threadId : '· Novo fio'),
          folder !== undefined && '/b/ folder' + (folder ? ' › ' + folder : '')].filter(Boolean).join(' · '),
        attach: !!target, host: webUrl(web.getURL())?.hostname ?? '', loading: web.isLoading(),
        back: history.canGoBack(), forward: history.canGoForward(), selected: selected.size, transfer, error,
      }
      win.webContents.send('search:state', state)
    }
    function start(value?: AdvancedSearch) {
      seed = value
      update()
      seed = undefined
      if (value?.url) navigate(value.url)
      else if (shared && value?.panel === shared.id) { web.setZoomFactor(1); view.setVisible(true) }
      else if (value?.query) navigate(searchUrl(value.engine, value.query, value.gif))
    }
    active = { win, view, destination, update, selected, start, busy: () => !!transfer?.active, clear() { selected.clear(); if (!transfer?.active) transfer = undefined; update() } }

    function navigate(value: string) {
      const url = webUrl(value)
      if (!url || web.isDestroyed()) return
      error = ''
      if (!transfer?.active) transfer = undefined
      view.setVisible(true)
      void web.loadURL(url.href).catch(() => { /* did-fail-load mostra a falha. */ })
    }
    function navigating(event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) {
      if (event.isMainFrame && webUrl(event.url)) { error = ''; update() }
    }
    function progress() { update() }
    function inPage(_: Electron.Event, _url: string, main: boolean) { if (main) update() }
    function failed(_: Electron.Event, code: number, _description: string, _url: string, main: boolean) {
      if (main && code !== -3) { error = 'Falha ao abrir a página (' + code + ').'; update() }
    }
    web.on('did-start-navigation', navigating)
    web.on('did-start-loading', progress)
    web.on('did-stop-loading', progress)
    web.on('did-navigate-in-page', inPage)
    web.on('did-fail-load', failed)

    function control(event: Electron.IpcMainEvent, action: Control) {
      if (!active || event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame ||
          event.senderFrame.url !== barUrl || web.isDestroyed()) return
      try {
        switch (action) {
          case 'ready': start(initial); break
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
            if (selected.size && !transfer?.active) { run(active.destination, [...selected], action, win); selected.clear(); update() }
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
      web.off('did-start-navigation', navigating)
      web.off('did-start-loading', progress)
      web.off('did-stop-loading', progress)
      web.off('did-navigate-in-page', inPage)
      web.off('did-fail-load', failed)
      if (panel?.view === view && !panel.win.isDestroyed() && !web.isDestroyed()) {
        view.setVisible(false)
        panel.win.contentView.addChildView(view)
        panel.status()
      } else if (!web.isDestroyed()) web.close()
      if (!panel) void isolated?.clearStorageData()
    })
    void win.loadURL(barUrl).catch(() => { if (!win.isDestroyed()) win.close() })
  }
  return {
    configure(token: string) {
      if (panel) panel.destination.token = token
      if (active && active.destination.folder === undefined) active.destination.token = token
    },
    preview: (url: string) => panel?.thumbs?.get(url),
    open, command, status: (value: Transfer) => active?.update(value),
    close() { disposePanel(); active?.win.close() }, window: () => active?.win,
  }
}
