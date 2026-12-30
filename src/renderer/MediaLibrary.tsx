import { editMedia, editable } from './open-editor'
import { transferredLinks } from '../shared/internet'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Toast } from './Toast'
import type { DraftFile, FormOptions, PostingTarget } from '../shared/composer'
import { extension, mimeByExtension } from '../shared/composer'
import type { FileOperation, FileProgress, FileReport } from '../shared/files'
import { MediaViewer, formatBytes } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { useEventCallback, useLocal } from './state'
import { LibraryPane, usePane, type Pane } from './LibraryPane'
import { categories, child, defaultOrder, failureDetails, movedPath, noFilter, parentOf, progressInfo, sortOptions, summarize, supportsCopy, updatePaths,
  type Entry, type Options, type Ordering, type Sort } from '../shared/library-model'
import { useGestures } from './library-gestures'
import { FileDialog, FolderTree, ActionsMenu, type Dialog } from './LibraryDialogs'
import { useLibraryMetadata } from './library-metadata'
import './library.css'

const prefix = 'chan.v2.library-'
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(prefix + key) ?? 'null') ?? fallback }
  catch { return fallback }
}
export function MediaLibrary({ searchTarget, close, add, folder, setFolder, destination, onConfigured, visible, autoGif, chooseTarget, options: board, existingFiles = 0 }: {
  searchTarget?: PostingTarget
  close: () => void; add: (files: DraftFile[]) => void; folder: string; setFolder: (folder: string) => void; destination?: string
  onConfigured?: (name: string) => void; autoGif?: boolean; visible: boolean; chooseTarget?: () => void
  options?: FormOptions; existingFiles?: number
}) {
  const { meta, dirty, persist, recover, detached } = useLibraryMetadata()
  const [revision, revise] = useState(0)
  const [sizes, setSizes] = useState<Record<string, number>>({})
  const [options, preferences] = useLocal<Options>('library-options', {
    ...defaultOrder, sort: read<Sort>('sort', 'name'), hidden: false, group: '',
  })
  const [savedOrder, saveOrder] = useLocal<Ordering | null>('library-default-order', null)
  useEffect(() => {
    if (savedOrder) preferences(value => ({ ...value, ...savedOrder }))
  }, [savedOrder])
  const [details, setDetails] = useLocal('library-details', false)
  const [columns, setColumns] = useLocal<Sort[]>('library-columns', ['name', 'size', 'type', 'date'])
  const [thumb, setThumb] = useLocal('library-thumb-size', 140)
  const [tree, showTree] = useLocal('library-tree', true)
  const [expanded, expand] = useState([''])
  const [split, setSplit] = useState(false)
  const [wide, setWide] = useState(innerWidth >= 888)
  const [index, activate] = useState(0)
  const [notice, message] = useState('')
  const [failures, showFailures] = useState<string[]>([])
  const [expandedFailure, inspect] = useState(false)
  const notify = useEventCallback((text: string, details: string[] = []) => {
    message(text)
    showFailures(details)
    inspect(false)
  })
  const [clip, clipboard] = useState<{ paths: string[]; token: string; cut: boolean; versions: Record<string, string> }>()
  const [dialog, show] = useState<Dialog>()
  const [menu, popup] = useState<{ x: number; y: number }>()
  const [viewer, view] = useState<string>()
  const [address, edit] = useState<string>()
  const [progress, setProgress] = useState<FileProgress>()
  const [job, working] = useState<FileOperation>()
  const [retry, setRetry] = useState<{ op: FileOperation; token: string }>()
  const [closing, interrupted] = useState(false)
  const [busy, setBusy] = useState(false)
  const visibleColumns = details ? columns : []
  const left = usePane('left', folder, visible, revision, meta, options, sizes, visibleColumns)
  const right = usePane('right', folder, visible && split && wide, revision, meta, options, sizes, visibleColumns)
  const panels = split && wide ? [left, right] : [left]
  const pane = panels[index] ?? left
  const other = pane === left ? right : left
  const { picked, listing, paths, rows, view: current, prefix: key } = pane
  const { path, mode, filter } = current
  const token = listing?.token ?? ''
  const canEdit = (row: Entry) => !row.directory && editable(mimeByExtension[extension(row.name)] ?? '')
  function editLibraryFile(row: Entry, gif=false) {
    view(undefined)
    editMedia({ gif, target:searchTarget, folder:parentOf(row.relative), token,
      input:{ kind:'library', path:row.relative, token, version:row.version } })
  }
  const media = useMemo(() => rows.filter(row => row.preview), [rows])
  const position = media.findIndex(row => row.relative === viewer)
  const viewed = media[position]
  const available = Math.max(0, Math.min(24, board?.files ?? 24) - existingFiles)
  const rejection = (row: Entry) => {
    if (row.directory) return 'folder'
    const ext = extension(row.name)
    if (!(board?.formats.length ? board.formats.includes(ext) : Object.hasOwn(mimeByExtension, ext))) return 'format'
    if (!row.size) return 'empty'
    if (row.size > Math.min(64 * 1024 ** 2, board?.maxBytes ?? Infinity)) return 'limit'
  }
  const files = (items: Entry[]) => items.filter(row => !rejection(row))
  const { compatible, ignored } = useMemo(() => {
    const compatible: Entry[] = []
    const counts = { folder: 0, format: 0, limit: 0, empty: 0 }
    for (const row of picked) {
      const reason = rejection(row)
      if (reason) counts[reason]++
      else compatible.push(row)
    }
    const ignored = [
      counts.folder && counts.folder + (counts.folder === 1 ? ' pasta ignorada' : ' pastas ignoradas'),
      counts.format && counts.format + (counts.format === 1 ? ' formato incompatível' : ' formatos incompatíveis'),
      counts.empty && counts.empty + (counts.empty === 1 ? ' vazio' : ' vazios'),
      counts.limit && counts.limit + ' acima do limite de tamanho',
      destination && compatible.length > available && 'Limite restante de anexos ' + available,
    ].filter(Boolean).join(' · ')
    return { compatible, ignored }
  }, [picked, board, available, destination])
  const cut = useMemo(() => clip?.cut && clip.token === token ? new Set(clip.paths) : undefined, [clip, token])
  const summary = useMemo(() => summarize(picked.length ? picked : rows, sizes), [picked, rows, sizes])
  const input = useRef<HTMLInputElement>(null)
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = section.current
    if (!node || !visible) return
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || (event.target as Element)?.closest('dialog')) return
      event.preventDefault()
      zoom(event.deltaY < 0 ? 16 : -16)
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [visible])
  const lastRoot = useRef<string>(undefined)
  const refreshing = useRef(false)
  const currentDestination = useRef({ destination, token, visible, existingFiles, board })
  useLayoutEffect(() => { currentDestination.current = { destination, token, visible, existingFiles, board } })
  const refresh = () => { revise(value => value + 1); setSizes({}) }
  const focus = useEventCallback(() => pane.element.current?.focus({ preventScroll: true }))
  // Uma janela modal ainda aberta deixa a lista inerte durante o próprio onCancel.
  const inDialog = !!dialog || !!viewed?.preview
  const hadDialog = useRef(false)
  useLayoutEffect(() => {
    if (hadDialog.current && !inDialog && visible) focus()
    hadDialog.current = inDialog
  }, [inDialog, visible, focus])
  useEffect(() => {
    if (visible && token) return recover(token, key, notify)
  }, [visible, token, key, recover])
  useLayoutEffect(() => {
    if (!dirty && !busy && !job) { interrupted(false); return }
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
      interrupted(true)
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, busy, job])
  useEffect(() => {
    if (!visible) {
      void request(() => window.chan.releaseLibrary())
      show(undefined); view(undefined); popup(undefined); edit(undefined)
      return
    }
    if (folder !== pane.view.path) pane.navigate(folder)
    focus()
    const resize = () => { setWide(innerWidth >= 888); if (innerWidth < 888) activate(0) }
    resize()
    window.addEventListener('resize', resize)
    const stop = window.chan.onFilesChanged(() => {
      if (!refreshing.current) refresh()
    })
    return () => { stop(); window.removeEventListener('resize', resize) }
  }, [visible])
  const reportProgress = useEventCallback((next: FileProgress) => {
    // Com a pasta fechada o aviso só mostra a contagem do lote.
    setProgress(previous => !visible && previous?.completed === next.completed && previous.total === next.total
      && previous.failures === next.failures ? previous : next)
  })
  useEffect(() => window.chan.onProgress(reportProgress), [reportProgress])
  useEffect(() => {
    if (listing && visible) {
      if (lastRoot.current && lastRoot.current !== listing.token) {
        left.navigate(''); right.navigate(''); clipboard(undefined); setRetry(undefined); expand(['']); notify('')
      } else setFolder(path)
      lastRoot.current = listing.token
    }
  }, [listing, path, visible])
  useEffect(() => { edit(undefined) }, [index, path])
  function update(patch: Partial<Options>) { preferences(previous => ({ ...previous, ...patch })) }
  function sort(by: Sort) { update({ sort: by, descending: by === options.sort ? !options.descending : ['used', 'recent'].includes(by) }) }
  function filterMode(mode?: 'filter' | 'search') {
    pane.update({ mode, filter: noFilter, selection: [] })
    if (mode) requestAnimationFrame(() => input.current?.focus())
    else focus()
  }
  const reconcile = useEventCallback((report: FileReport, prefix: string, owner: string) => {
    if (owner !== (token || lastRoot.current)) {
      if (report.changes.length) persist(updatePaths(meta, prefix, report.changes, detached), report.journalIds, owner)
      return
    }
    if (report.changes.length) {
      persist(updatePaths(meta, prefix, report.changes, detached), report.journalIds, owner)
      const resolve = movedPath(report.changes)
      for (const panel of [left, right]) {
        const { path, back, forward, selection } = panel.view
        const remap = (paths: string[]) => paths.map(resolve).filter((s): s is string => s !== undefined)
        panel.update({ path: resolve(path) ?? '', back: remap(back), forward: remap(forward), selection: remap(selection), versions: undefined })
      }
      expand(old => old.map(resolve).filter((p): p is string => p !== undefined))
      if (clip?.cut) {
        const paths = clip.paths.filter(path => resolve(path) === path)
        clipboard(paths.length ? { ...clip, paths } : undefined)
      }
      refresh()
    }
    if (report.sizes && !report.cancelled) setSizes(previous => ({ ...previous, ...report.sizes }))
  })
  async function operate(op: FileOperation, external?: File[]) {
    if (busy || job || !token) return
    if (op.paths.length && !op.versions) op = { ...op, versions: pane.capture(op.paths) }
    if (op.destination !== undefined && !op.destinationVersion) {
      const target = op.destination
      const folder = panels.find(p => p.view.path === target)
      op = { ...op, destinationVersion: folder?.listing?.version ?? pane.entries.get(target)?.version }
    }
    working(op); setRetry(undefined); notify(''); setProgress(undefined); refreshing.current = true
    const result = await request(() => external ? window.chan.dropFiles(token, op.destination!, op.destinationVersion) : window.chan.operate(token, op))
    working(undefined); refreshing.current = false
    if (!result.ok) {
      notify('Operação anterior · 1 falha', failureDetails(op, [{ path: '', error: result.error }]))
      return
    }
    const report = result.value
    reconcile(report, key, token)
    if (report.failures.length && !external) {
      const failed = new Set(report.failures.map(f => f.path))
      const all = failed.has('') && !report.changes.length && !report.cancelled && !report.skipped.length
      const paths = op.paths.filter(path => all || failed.has(path))
      if ((paths.length || all && op.kind === 'mkdir') && !['undo', 'redo'].includes(op.kind)) {
        setRetry({ token, op: { ...op, paths, names: op.names?.filter((_, i) => all || failed.has(op.paths[i])),
          destinationVersion: report.changes.length ? undefined : op.destinationVersion } })
      }
    }
    notify([report.failures.length > 0 && 'Operação anterior', report.cancelled && 'Cancelado · resultado parcial', report.message,
      report.changes.length > 0 && (report.changes.length === 1 ? '1 alteração' : report.changes.length + ' alterações'),
      report.skipped.length > 0 && report.skipped.length + (report.skipped.length === 1 ? ' ignorado' : ' ignorados'),
      report.failures.length > 0 && report.failures.length + (report.failures.length === 1 ? ' falha' : ' falhas'),
    ].filter(Boolean).join(' · '), failureDetails(op, report.failures))
  }
  const recordUsage = useEventCallback((prefix: string, paths: string[]) => {
    const usage = { ...meta.usage }
    for (const path of paths) usage[prefix + path] = { count: (usage[prefix + path]?.count ?? 0) + 1, date: Date.now() }
    persist({ ...meta, usage })
  })
  async function attach(items: Entry[]) {
    if (!destination) { chooseTarget?.(); return }
    const paths = files(items).map(item => item.relative)
    if (busy || job || !token) return
    if (!paths.length || paths.length > available) {
      view(undefined)
      notify(!paths.length ? 'Selecione arquivos compatíveis.' : 'O rascunho aceita mais ' + available + ' arquivo(s). Reduza a seleção.')
      return
    }
    setBusy(true)
    const result = await request(() => window.chan.attachLibrary(paths, token, pane.capture(paths)))
    setBusy(false)
    if (!result.ok) { notify(result.error); view(undefined); return }
    const now = currentDestination.current
    if (!now.visible || token !== now.token || destination !== now.destination || existingFiles !== now.existingFiles) {
      notify('O destino mudou. Escolha o rascunho novamente.')
      return
    }
    const limits = now.board
    if (result.value.length !== paths.length || now.existingFiles + result.value.length > Math.min(24, limits?.files ?? 24)
      || limits && result.value.some(file => (limits.formats.length && !limits.formats.includes(file.format ?? extension(file.original)))
        || limits.maxWidth && file.width && file.width > limits.maxWidth || limits.maxHeight && file.height && file.height > limits.maxHeight
        || limits.maxBytes && file.size > limits.maxBytes)) {
      view(undefined)
      notify('A cópia não atende ao formato, tamanho ou dimensões aceitos pela board. Nada anexado.')
      return
    }
    recordUsage(key, paths)
    add(result.value)
    close()
  }
  const gesture = useGestures(panels, visible, attach, files,
    (paths, destination, copy, versions, destinationVersion) =>
      void operate({ paths, destination, kind: copy ? 'copy' : 'move', versions, destinationVersion }),
    path => expand(old => old.includes(path) ? old : [...old, path]))
  function open(panel: Pane, row: Entry) {
    if (row.directory) panel.navigate(row.relative)
    else if (row.preview) view(row.relative)
    else show('properties')
  }
  function context(panel: Pane, e: MouseEvent, row?: Entry) {
    e.preventDefault()
    activate(panels.indexOf(panel))
    if (!row) panel.update({ selection: [] })
    else if (!panel.selected.has(row.relative)) panel.choose(row, false, false)
    popup({ x: e.clientX, y: e.clientY })
  }
  function saveClip(cut: boolean) { if (paths.length) clipboard({ token, paths, cut, versions: pane.capture(paths) }) }
  function paste(destination = path) {
    if (clip?.token === token) void operate({ kind: clip.cut ? 'move' : 'copy', destination, paths: clip.paths, versions: clip.versions })
  }
  function history(direction: number) {
    const to = (direction < 0 ? current.back : current.forward).at(-1)
    if (to !== undefined) pane.navigate(to, direction)
  }
  function otherPanel() {
    if (!wide) return
    setSplit(!split)
    activate(0)
    left.element.current?.focus({ preventScroll: true })
  }
  function changeView(details: boolean) {
    setDetails(details)
    focus()
  }
  function zoom(delta: number) { setThumb(value => delta ? Math.max(88, Math.min(248, value + delta)) : 140) }
  const [locate, setLocate] = useState('')
  useEffect(() => {
    if (!locate) return
    const timer = window.setTimeout(() => setLocate(''), 1200)
    return () => window.clearTimeout(timer)
  }, [locate])
  useEffect(() => { setLocate('') }, [visible, path, index, mode, token])
  function revealRow(row: Entry, shift = false) {
    pane.choose(row, false, shift)
    const viewport = pane.element.current!
    const height = details ? 29 : Math.round(thumb * .7) + 58
    const y = (pane.positions.current.get(row.relative) ?? 0) * height
    if (y < viewport.scrollTop || y + height > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = y
  }
  function keyboard(e: KeyboardEvent) {
    if (dialog || viewer || menu || !visible) return
    const k = e.key.toLowerCase()
    if (e.nativeEvent.isComposing) return
    if ((e.target as HTMLElement).closest('.fm-filters') && e.ctrlKey && (k === 'f' || k === 'i')) {
      e.preventDefault()
      e.stopPropagation()
      filterMode(k === 'f' ? 'search' : 'filter')
      return
    }
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) {
      if (k === 'escape') {
        if (address !== undefined) { edit(undefined); focus() }
        else filterMode()
      }
      return
    }
    if (locate && k === 'escape') setLocate('')
    else if (e.target === pane.element.current && !e.ctrlKey && !e.metaKey && !e.altKey
      && (locate && k === 'backspace' || e.key.length === 1 && (k !== ' ' || locate))) {
      const term = k === 'backspace' ? locate.slice(0, -1) : locate + e.key
      setLocate(term)
      if (term) {
        const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
        const prefix = fold(term)
        const match = rows.find(row => fold(row.name).startsWith(prefix))
        if (match) revealRow(match)
        else pane.update({ selection: [] })
      }
    }
    else if (e.altKey && k === 'arrowleft') history(-1)
    else if (e.altKey && k === 'arrowright') history(1)
    else if (e.altKey && k === 'arrowup' && path) pane.navigate(parentOf(path))
    else if (e.altKey && k === 'enter') show('properties')
    else if (e.ctrlKey && k === 'l') edit(path)
    else if (e.ctrlKey && k === 'f') filterMode('search')
    else if (e.ctrlKey && k === 'i') filterMode('filter')
    else if (e.ctrlKey && k === 'h') update({ hidden: !options.hidden })
    else if (e.ctrlKey && k === '0') zoom(0)
    else if (e.ctrlKey && k === 'a') pane.update({ selection: rows.filter(row => !e.shiftKey || !pane.selected.has(row.relative)).map(r => r.relative) })
    else if (e.ctrlKey && k === 'x') saveClip(true)
    else if (e.ctrlKey && k === 'c') saveClip(false)
    else if (e.ctrlKey && k === 'v') {
      if (clip?.token === token) paste()
      else void importClipboard()
    }
    else if (e.ctrlKey && e.shiftKey && k === 'n') show('mkdir')
    else if (e.ctrlKey && k === 'z') void operate({ kind: e.shiftKey ? 'redo' : 'undo', paths: [] })
    else if (e.ctrlKey && e.shiftKey && k === 'm' && paths.length) show('move')
    else if (e.ctrlKey && e.shiftKey && k === 'd' && paths.length) show('copy')
    else if (k === 'f2' && paths.length) show('rename')
    else if (k === 'f3') otherPanel()
    else if (k === 'f5') refresh()
    else if (k === 'delete' && paths.length) show('trash')
    else if (k === 'contextmenu' || k === 'f10' && e.shiftKey) popup({ x: 240, y: 130 })
    else if (k === 'escape') {
      if (job) void window.chan.cancelOperation()
      else if (mode) filterMode()
      else if (clip || paths.length) { clipboard(undefined); pane.update({ selection: [] }) }
      else close()
    } else if (e.target !== pane.element.current) return
    else if ((k === ' ' || k === 'enter') && picked[0]) open(pane, picked[0])
    else if (rows.length && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end'].includes(k)) {
      const index = rows.indexOf(picked.at(-1)!)
      const step = pane.columns.current
      const next = k === 'home' ? 0 : k === 'end' ? rows.length - 1 : index + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : k === 'arrowleft' ? -1 : 1)
      const row = rows[Math.max(0, Math.min(rows.length - 1, next))]
      revealRow(row, e.shiftKey)
    } else return
    e.preventDefault(); e.stopPropagation()
  }
  function pin(path: string) {
    const target = key + path
    persist({ ...meta, pins: meta.pins.includes(target) ? meta.pins.filter(p => p !== target) : [...meta.pins, target] })
  }
  async function chooseRoot() {
    const result = await request(() => window.chan.chooseLibrary())
    if (!result.ok) notify(result.error)
    else if (result.value) { left.navigate(''); right.navigate(''); refresh(); onConfigured?.(result.value) }
  }
  // Um post oferece uma referência de mídia, sem autorização de arquivo local.
  // A negociação de cópia continua obrigatória para qualquer oferta com Files.
  function postMedia(data: DataTransfer) {
    return data.types.includes('application/x-sapo-post') && !data.types.includes('Files')
  }
  function importClipboard() {
    return handle(() => window.chan.importImages({ folder: path, token, version: listing?.version }, 'clipboard'))
  }
  async function drop(e: React.DragEvent) {
    e.preventDefault()
    const raw = postMedia(e.dataTransfer) ? e.dataTransfer.getData('application/x-sapo-post') : ''
    if (!raw && e.dataTransfer.types.includes('Files') && !supportsCopy(e.dataTransfer.effectAllowed)) {
      e.dataTransfer.dropEffect = 'none'
      notify('A origem não permite copiar. Nenhum arquivo importado.')
      return
    }
    e.dataTransfer.dropEffect = raw || supportsCopy(e.dataTransfer.effectAllowed) ? 'copy' : 'link'
    const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-drop]')?.dataset
    const target = hit?.drop ?? path
    const destinationVersion = hit?.version ?? (target === path ? listing?.version : pane.entries.get(target)?.version)
    const links = transferredLinks(e.dataTransfer.getData('text/html'),
      e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'), true)
    // Um navegador também pode oferecer um File em memória, sem caminho
    // do sistema. Arquivos locais continuam sob autorização do preload.
    const files = Array.from(e.dataTransfer.files)
    if (!raw && files.length && !window.chan.hasLocalDrop?.() && (!links.length || files.some(f => f.type === 'image/gif'))
      && files.every(f => f.type.startsWith('image/'))) {
      if (files.length > 24 || files.reduce((n, f) => n + f.size, 0) > 96 * 1024 ** 2) {
        return notify('Selecione até 24 imagens e 96 MiB por vez.')
      }
      const images = await Promise.all(files.map(async file => ({ name: file.name, bytes: await file.arrayBuffer() })))
        .catch(() => undefined)
      if (!images) return notify('Não foi possível ler as imagens.')
      return void handle(() => window.chan.importImages({ folder: target, token, version: destinationVersion }, images))
    }
    if (!raw && links.length) {
      return void handle(() => window.chan.importImages({ folder: target, token, version: destinationVersion }, links))
    }
    if (!raw) return void operate({ kind: 'import', destination: target, destinationVersion, paths: [] }, files)
    try {
      const { url, name } = JSON.parse(raw)
      if (!url) { notify('Somente miniatura disponível.'); return }
      const result = await request(() => window.chan.saveLibrary(target, url, name, token, destinationVersion))
      if (result.ok) { refresh(); notify('Salvo em /' + child(target, result.value)) }
      else notify(result.error)
    } catch { notify('Não foi possível salvar o original.') }
  }
  const handle = async (operation: () => Promise<import('../shared/domain').Result<unknown>>) => {
    const result = await request(operation)
    if (!result.ok) notify(result.error)
  }
  const button = (icon: string, label: string, click: () => void, disabled = false, pressed?: boolean) =>
    <button type="button" aria-label={label} title={label} className="icon-button" onClick={click}
      disabled={disabled} aria-pressed={pressed}><Icon name={icon} /></button>
  // Manter a navegação dos painéis sem reter os controles e ouvintes no leitor.
  if (!visible && !job && !dirty && !busy) return <section hidden className="manager library" />
  const allKeys = Object.keys(sortOptions) as Sort[]
  const segments = path ? path.split('/') : []
  const pickedFolder = picked.length === 1 && picked[0].directory ? paths[0] : undefined
  const transfer = job && progressInfo(job, progress)
  return <section ref={section} hidden={!visible} className="manager library" onKeyDown={keyboard}
    onDragOver={e => {
      e.preventDefault()
      const data = e.dataTransfer
      data.dropEffect = postMedia(data) || supportsCopy(data.effectAllowed) ? 'copy'
        : !data.types.includes('Files') && data.types.includes('text/uri-list') ? 'link' : 'none'
    }} onDrop={drop}>
    <header className="fm-bar">
      <h1>/b/ folder</h1>
      <button className="ghost" onClick={close}>Voltar ao leitor</button>
      {ignored && <small className="muted">{ignored}</small>}
      <button className="library-destination" onClick={() => chooseTarget?.()} title="Solte arquivos para anexar">
        {destination || 'Escolha o rascunho'}</button>
      <button className="primary action" aria-label="Anexar ao rascunho" disabled={!compatible.length || busy || !!job}
        onClick={() => void attach(picked)}><Icon name="attach" />Anexar ({compatible.length})</button>
    </header>
    <div className="fm-bar">
      {button('sidebar', 'Árvore de pastas', () => showTree(!tree), false, tree)}
      {button('back', 'Voltar', () => history(-1), !current.back.length)}
      {button('next', 'Avançar', () => history(1), !current.forward.length)}
      {button('arrow', 'Subir', () => pane.navigate(parentOf(path)), !path)}
      {address !== undefined ? <form className="fm-address" onSubmit={e => {
        e.preventDefault(); pane.navigate(address.replace(/^\/+|\/+$/g, '')); edit(undefined); focus()
      }}><input aria-label="Caminho" autoFocus value={address} onFocus={e => e.target.select()} onChange={e => edit(e.target.value)} /></form>
        : <nav className="breadcrumbs" aria-label="Caminho da pasta" onDoubleClick={() => edit(path)}>
          {[listing?.root ?? 'Raiz', ...segments].map((name, i) => {
            const target = segments.slice(0, i).join('/')
            return <button key={i} data-drop={target} onClick={() => pane.navigate(target)}>{i ? '› ' : ''}{name}</button>
          })}
        </nav>}
      {button('edit', 'Editar caminho', () => edit(path))}
      {button('search', 'Pesquisar em subpastas', () => filterMode(mode === 'search' ? undefined : 'search'), false, mode === 'search')}
      {button('filter', 'Filtrar', () => filterMode(mode === 'filter' ? undefined : 'filter'), false, mode === 'filter')}
      {button('grid', 'Miniaturas', () => changeView(false), false, !details)}
      {button('list', 'Detalhes', () => changeView(true), false, details)}
      {wide && button('panel', 'Dois painéis (F3)', otherPanel, false, split)}
      <Menu label="Ações da pasta">{dismiss => <>
        <MenuAction onClick={() => { dismiss(); show('mkdir') }} icon="plus">Criar subpasta</MenuAction>
        <MenuAction icon="search" onClick={() => { dismiss(); void handle(() => window.chan.searchImages({ folder: path, target: searchTarget, token })) }}>Buscar na internet</MenuAction>
        <MenuAction onClick={() => { dismiss(); void importClipboard() }}>Importar da área de transferência</MenuAction>
        <MenuAction onClick={() => { dismiss(); void operate({ kind: 'import', destination: path, paths: [] }) }}>Importar arquivos…</MenuAction>
        <MenuAction onClick={() => { dismiss(); void operate({ kind: 'import', destination: path, paths: [], directories: true }) }}>Importar pastas…</MenuAction>
        <MenuAction onClick={() => { dismiss(); void chooseRoot() }}>Escolher pasta…</MenuAction>
        <MenuAction onClick={() => { dismiss(); popup({ x: innerWidth - 230, y: 104 }) }}>Ações e atalhos…</MenuAction>
        <div className="menu-fields">
          <label><input type="checkbox" checked={options.hidden} onChange={() => update({ hidden: !options.hidden })} />Mostrar ocultos</label>
          <strong>Colunas dos detalhes</strong>
          {allKeys.slice(1).map(k => <label key={k}><input type="checkbox" checked={columns.includes(k)}
            onChange={() => setColumns(columns.includes(k) ? columns.filter(col => col !== k) : [...columns, k])} />{sortOptions[k]}</label>)}
        </div>
      </>}</Menu>
    </div>
    <div className="fm-bar fm-options">
      <Menu label="Ordenação dos arquivos" icon={options.descending ? 'down' : 'arrow'}
        text={sortOptions[options.sort] + ' ⌄'} className="fm-sort-button" popupClass="fm-sort-menu">
        {dismiss => {
          function apply(patch: Partial<Ordering>) {
            update(patch)
            dismiss()
            focus()
          }
          const { sort: field, descending, foldersFirst, natural = true } = options
          return <div onKeyDown={e => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
            e.preventDefault()
            const items = [...e.currentTarget.querySelectorAll('button')]
            const step = e.key === 'ArrowDown' ? 1 : -1
            const next = (items.indexOf(e.target as HTMLButtonElement) + step + items.length) % items.length
            items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : next].focus()
          }}>
            {allKeys.map(key => <button className="menu-action" key={key} data-sort={key}
              aria-pressed={field === key} onClick={() => apply({ sort: key })}>{sortOptions[key]}</button>)}
            <hr />
            <button className="menu-action" aria-pressed={!descending} onClick={() => apply({ descending: false })}>Crescente</button>
            <button className="menu-action" aria-pressed={descending} onClick={() => apply({ descending: true })}>Decrescente</button>
            <hr />
            <button className="menu-action" aria-pressed={natural} onClick={() => apply({ natural: true })}>Ordem natural</button>
            <button className="menu-action" aria-pressed={!natural} onClick={() => apply({ natural: false })}>Ordem alfabética</button>
            <button className="menu-action" aria-pressed={foldersFirst} onClick={() => apply({ foldersFirst: !foldersFirst })}>Pastas primeiro</button>
            <hr />
            <MenuAction onClick={() => { saveOrder({ sort: field, descending, natural, foldersFirst }); dismiss(); focus() }}>
              Definir como padrão</MenuAction>
            <MenuAction onClick={() => apply(savedOrder ?? defaultOrder)}>Restaurar ordenação padrão</MenuAction>
            {savedOrder && <MenuAction onClick={() => { saveOrder(null); apply(defaultOrder) }}>Voltar ao padrão de fábrica</MenuAction>}
          </div>
        }}
      </Menu>
      <select aria-label="Agrupar" value={options.group} onChange={e => { update({ group: e.target.value }); focus() }}>
        <option value="">Sem grupos</option><option value="type">Por tipo</option><option value="size">Por tamanho</option><option value="date">Por data</option>
      </select>
      {!details && <>{button('minimize', 'Diminuir miniaturas', () => zoom(-16))}{button('plus', 'Aumentar miniaturas', () => zoom(16))}</>}
      <span className="fm-spacer" />
      {button('refresh', 'Atualizar', refresh)}
      {button('folder', 'Criar pasta', () => show('mkdir'))}
      {button('back', 'Desfazer', () => void operate({ kind: 'undo', paths: [] }))}
      {button('next', 'Refazer', () => void operate({ kind: 'redo', paths: [] }))}
    </div>
    {mode && <div className="fm-bar fm-filters">
      <input ref={input} autoFocus aria-label={mode === 'search' ? 'Buscar por nome' : 'Filtrar esta pasta'}
        placeholder={mode === 'search' ? 'Pesquisar em subpastas' : 'Filtrar esta pasta'} value={filter.query}
        onChange={e => pane.update({ filter: { ...filter, query: e.target.value }, selection: [] })} />
      <select aria-label="Categoria" value={filter.category} onChange={e => pane.update({ filter: { ...filter, category: e.target.value }, selection: [] })}>
        <option value="">Todos os tipos</option>{categories.map(type => <option key={type}>{type}</option>)}
      </select>
      <input aria-label="Extensão" placeholder="Extensão" value={filter.ext}
        onChange={e => pane.update({ filter: { ...filter, ext: e.target.value }, selection: [] })} />
      {button('close', 'Cancelar busca', () => filterMode())}
    </div>}
    <div className="fm-body">
      {visible && tree && wide && listing && <FolderTree root={listing.root} pins={meta.pins.filter(p => p.startsWith(key)).map(p => p.slice(key.length))}
        path={path} expanded={expanded} setExpanded={expand} open={pane.navigate} pin={pin} hidden={options.hidden} revision={revision} />}
      {visible && panels.map(panel => <LibraryPane key={panel.id} pane={panel} active={pane === panel} details={details} thumb={thumb}
        columns={columns} order={sort} animate={!!autoGif} cut={cut} activate={() => activate(panels.indexOf(panel))}
        open={row => open(panel, row)} start={(e, row) => gesture(panel, e, row)} menu={(e, row) => context(panel, e, row)} />)}
    </div>
    {transfer && <div className="fm-bar fm-progress fm-transfer" role="status">
      <div className="fm-transfer-data">
        <strong>{transfer.action}</strong>
        {transfer.file && <span title={transfer.file}>{transfer.file}</span>}
        {transfer.destination && <span title={transfer.destination}>→ {transfer.destination}</span>}
        <small>{transfer.count}</small>
        {transfer.byteLabel && <small>{transfer.byteLabel}</small>}
        <small>{transfer.failures}</small>
      </div>
      <progress aria-label="Progresso da operação" max={transfer.maximum} value={transfer.value} />
      <button className="secondary" onClick={() => void window.chan.cancelOperation()}>Cancelar</button>
    </div>}
    {(!visible && (dirty || job || busy) || closing) && createPortal(
      <div className="app-toast-stack fm-pending">
        <Toast label="Biblioteca" actions={<>
          {dirty && <button className="secondary" onClick={() => persist(meta)}>Salvar novamente</button>}
          {job && <button className="secondary" onClick={() => void window.chan.cancelOperation()}>Cancelar operação</button>}
        </>}>
          {dirty ? 'Metadados pendentes. Libere espaço antes de fechar.' : busy ? 'Preparando anexo…'
            : 'Transferência em andamento · ' + (progress?.completed ?? 0) + '/' + (progress?.total ?? job?.paths.length)}
        </Toast>
      </div>, document.body)}
    {dirty && <div className="fm-bar danger" role="alert">Metadados pendentes. Libere espaço antes de fechar.
      <button onClick={() => persist(meta)}>Salvar novamente</button></div>}
    {notice && <div className="fm-bar fm-progress" role="status">
      <span className={failures.length && !expandedFailure ? 'fm-brief' : ''}>{notice}
        {failures.length > 0 && (expandedFailure
          ? failures.map((detail, i) => <div key={i}>{detail}</div>) : ' · ' + failures[0])}</span>
      {failures.length > 0 && <button className="secondary" aria-expanded={expandedFailure}
        onClick={() => inspect(!expandedFailure)}>{expandedFailure ? 'Recolher' : 'Detalhes'}</button>}
      {failures.length > 0 && retry && retry.token === token && <button className="secondary" onClick={() => void operate(retry.op)}>Repetir falhas</button>}
      {button('close', 'Dispensar aviso', () => notify(''))}</div>}
    <footer className="fm-bar">
      {pane.busy && <span>Carregando…</span>}
      {pane.probing && <span role="status">Lendo mídia…</span>}
      {locate && <strong className="fm-locate" role="status">Localizar “{locate}”</strong>}
      <span>{rows.length} {rows.length === 1 ? 'item' : 'itens'} · {picked.length} selecionado{picked.length === 1 ? '' : 's'} · {summary}</span>
      <span className="fm-spacer" />
      {listing?.free !== undefined && <span>{formatBytes(listing.free)} livres</span>}
    </footer>
    {menu && <ActionsMenu {...menu} close={() => { popup(undefined); focus() }} actions={[
      ...(picked.length ? [
        ...(picked.length === 1 ? [['Abrir', () => open(pane, picked[0])],
          ['Abrir origem', () => pane.navigate(parentOf(paths[0]), 0, paths[0])]] : []),
        ...(picked.length === 1 && canEdit(picked[0]) ? [['Editar', () => editLibraryFile(picked[0])]] : []),
        ...(picked.length === 1 && !picked[0].directory && /\.(mp4|webm)$/i.test(picked[0].name)
          ? [['Converter em GIF', () => editLibraryFile(picked[0],true)]] : []),
        ...(compatible.length ? [['Anexar (' + compatible.length + ')', () => void attach(picked)]] : []),
        ['Copiar', () => saveClip(false), 'Ctrl+C'], ['Recortar', () => saveClip(true), 'Ctrl+X'],
        ['Duplicar', () => void operate({ kind: 'duplicate', paths })],
        ['Mover para…', () => show('move'), 'Ctrl+Shift+M'], ['Copiar para…', () => show('copy'), 'Ctrl+Shift+D'],
        ...(panels.length === 2 ? [
          ['Mover para outro painel', () => void operate({ kind: 'move', paths, destination: other.view.path })],
          ['Copiar para outro painel', () => void operate({ kind: 'copy', paths, destination: other.view.path })],
        ] : []),
        ['Renomear…', () => show('rename'), 'F2'],
        ['Copiar nome', () => void handle(() => window.chan.copyMediaText(picked.map(row => row.name).join('\n')))],
        ['Copiar caminho', () => void handle(() => window.chan.copyPaths(token, paths))],
        ['Propriedades', () => show('properties'), 'Alt+Enter'],
        ['Calcular tamanho', () => void operate({ kind: 'size', paths })],
        ['Mover para a lixeira…', () => show('trash'), 'Delete'],
      ] : []),
      ...(clip?.token === token ? [['Colar', () => paste(pickedFolder), 'Ctrl+V']] : []),
      ...(pickedFolder || !picked.length && path ? [
        [meta.pins.includes(key + (pickedFolder ?? path)) ? 'Desafixar pasta' : 'Fixar pasta', () => pin(pickedFolder ?? path)],
      ] : []),
      ...(wide && pickedFolder ? [['Abrir no outro painel', () => { setSplit(true); other.navigate(pickedFolder) }]] : []),
      ...(picked.length === 1 && !pickedFolder
        ? [['Mostrar no gerenciador', () => void handle(() => window.chan.revealFile(token, paths[0]))]]
        : [['Abrir pasta no gerenciador', () => void handle(() => window.chan.openLibrary(pickedFolder ?? path))]]),
      ['Criar subpasta', () => show('mkdir'), 'Ctrl+Shift+N'],
      ['Verificar duplicados', () => show('duplicates')],
      [details ? 'Miniaturas' : 'Detalhes', () => changeView(!details)],
      ['Atualizar', refresh, 'F5'],
    ] as [string, () => void, string?][]} />}
    {dialog && <FileDialog kind={dialog} pane={pane} close={() => show(undefined)} operate={operate} />}
    {viewed?.preview && <MediaViewer file={{ name: viewed.name, url: viewed.preview, size: viewed.size,
      mime: mimeByExtension[extension(viewed.name)] ?? '' }} close={() => view(undefined)}
      first={!position} last={position === media.length - 1} move={step => view(media[position + step]?.relative ?? viewer)}
      actions={<>{canEdit(viewed) && <button className="secondary" onClick={() => editLibraryFile(viewed)}>Editar</button>}
        <button className="secondary" onClick={() => void attach([viewed])}>Anexar</button></>} />}
  </section>
}
