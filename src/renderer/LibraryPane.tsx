import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type MouseEvent } from 'react'
import { type ScanResult } from '../shared/files'
import { category, display, noFilter, organize, property, sortOptions,
  type Criteria, type Entry, type Metadata, type Options, type Sort } from '../shared/library-model'
import { useMediaInfo } from './library-probe'
import { Icon } from './ui'
import { request } from './Panel'

type View = {
  path: string; back: string[]; forward: string[]; selection: string[]; anchor?: string
  versions?: Record<string, string>
  mode?: 'filter' | 'search'; filter: Criteria
}
const initial = (path: string): View => ({ path, back: [], forward: [], selection: [], filter: noFilter })
const empty: Entry[] = []

export function usePane(id: string, folder: string, visible: boolean, revision: number, meta: Metadata,
  options: Options, sizes: Record<string, number>, visibleColumns: Sort[]) {
  const [view, set] = useState(() => initial(folder))
  const [scan, setScan] = useState<{ path: string; recursive: boolean; result: ScanResult }>()
  const [busy, pending] = useState(false)
  const [error, fail] = useState('')
  const element = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>())
  const restore = useRef<number | string>(0)
  const scroll = useRef(0)
  const { path, back, forward, filter, selection } = view
  const recursive = view.mode === 'search'
  useEffect(() => {
    if (!visible) {
      positions.current = new Map()
      setScan(undefined)
      pending(false)
      return
    }
    let active = true
    pending(true)
    fail('')
    void request(() => window.chan.scanLibrary(path, recursive, id, revision > 0)).then(result => {
      if (!active) return
      pending(false)
      if (result.ok) setScan({ path, recursive, result: result.value })
      else { fail(result.error); setScan(undefined) }
    })
    return () => { active = false; void window.chan.cancelScan(id) }
  }, [visible, path, recursive, revision, id])
  const listing = visible && scan?.path === path && scan.recursive === recursive ? scan.result : undefined
  const prefix = listing?.rootId + ':'
  const duration = options.sort === 'duration' || visibleColumns.includes('duration')
  const dimensions = options.sort === 'dimensions' || visibleColumns.includes('dimensions')
  const mode = dimensions ? duration ? 'both' : 'dimensions' : duration ? 'duration' : undefined
  const info = useMediaInfo(listing?.entries ?? empty, mode)
  const { rows, groups } = useMemo(() => organize(info.entries, meta, prefix, sizes, options, filter),
    [info.entries, meta, prefix, sizes, options, filter])
  const selected = useMemo(() => new Set(selection), [selection])
  const picked = useMemo(() => rows.filter(row => selected.has(row.relative)), [rows, selected])
  const paths = useMemo(() => picked.map(item => item.relative), [picked])
  const entries = useMemo(() => new Map(rows.map(row => [row.relative, row])), [rows])
  function capture(paths: string[]) {
    return Object.fromEntries(paths.flatMap(path => {
      const version = view.versions && Object.hasOwn(view.versions, path) ? view.versions[path] : entries.get(path)?.version
      return typeof version === 'string' ? [[path, version]] : []
    }))
  }
  const columns = useRef(1)
  function update(patch: Partial<View>) {
    if (patch.selection && !Object.hasOwn(patch, 'versions')) patch.versions = capture(patch.selection)
    set(value => ({ ...value, ...patch }))
  }
  function navigate(to: string, direction = 0, focus?: string) {
    restore.current = focus ?? 0
    scroll.current = 0
    set({ ...initial(to), selection: focus ? [focus] : [],
      back: direction < 0 ? back.slice(0, -1) : [...back, path].slice(-80),
      forward: direction > 0 ? forward.slice(0, -1) : direction < 0 ? [...forward, path] : [] })
  }
  function choose(row: Entry, ctrl: boolean, shift: boolean) {
    const target = row.relative
    const anchor = rows.findIndex(item => item.relative === view.anchor)
    const index = rows.indexOf(row)
    if (shift && anchor !== -1) {
      const range = rows.slice(Math.min(anchor, index), Math.max(anchor, index) + 1).map(item => item.relative)
      update({ selection: ctrl ? [...new Set([...paths, ...range])] : range })
    } else if (!ctrl) update({ anchor: target, selection: [target], versions: { [target]: row.version } })
    else update({ anchor: target, selection: selected.has(target) ? paths.filter(p => p !== target)
      : [...paths, target] })
  }
  return { view, set, navigate, update, choose, capture, entries, rows, groups, picked, paths, selected, listing, meta, prefix, sizes, options,
    element, error, busy, probing: info.loading, id, restore, positions, columns, scroll }
}

export type Pane = ReturnType<typeof usePane>

// A primeira moldura local é desenhada no canvas sem fetch nem URL persistente.
// Interromper o carregamento quando uma linha sair da janela virtual.
const waiting = new Set<() => void>()
let decoding = 0
function pump() {
  while (decoding < 4 && waiting.size) {
    const next = waiting.values().next().value!
    waiting.delete(next)
    decoding++
    next()
  }
}

// Quadros reduzidos e indexados pela URL versionada da biblioteca.
const videoFrames = new Map<string, HTMLCanvasElement>()

export function Still({ src, failure, lazy, video }: { src: string; failure: () => void; lazy?: boolean; video?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = canvas.current!
    let release: (() => void) | undefined
    function finish() {
      if (!release) return
      release()
      release = undefined
      decoding--
      pump()
    }
    function draw(source: CanvasImageSource, width: number, height: number) {
      const ratio = Math.min(1, 280 / Math.max(width, height))
      node.width = Math.max(1, Math.round(width * ratio))
      node.height = Math.max(1, Math.round(height * ratio))
      node.getContext('2d')!.drawImage(source, 0, 0, node.width, node.height)
    }
    function decodeVideo() {
      const clip = document.createElement('video')
      const fail = () => { failure(); finish() }
      const timer = window.setTimeout(fail, 6000)
      release = () => {
        clearTimeout(timer)
        clip.onloadeddata = clip.onseeked = clip.onerror = null
        clip.removeAttribute('src')
        clip.load()
      }
      clip.preload = 'auto'
      clip.muted = true
      clip.onerror = fail
      function capture() {
        try {
          draw(clip, clip.videoWidth, clip.videoHeight)
          const frame = document.createElement('canvas')
          frame.width = node.width
          frame.height = node.height
          frame.getContext('2d')!.drawImage(node, 0, 0)
          if (videoFrames.size >= 96) videoFrames.delete(videoFrames.keys().next().value!)
          videoFrames.set(src, frame)
        } catch { failure() }
        finally { finish() }
      }
      clip.onseeked = capture
      clip.onloadeddata = () => {
        clip.onloadeddata = null
        if (clip.duration > 0) clip.currentTime = Math.min(.2, clip.duration / 4)
        else capture()
      }
      clip.src = src
    }
    function decode() {
      if (video) return decodeVideo()
      const img = new Image()
      release = () => {
        img.onload = img.onerror = null
        img.removeAttribute('src')
      }
      img.onload = () => {
        try { draw(img, img.naturalWidth, img.naturalHeight) }
        catch { failure() }
        finally { finish() }
      }
      img.onerror = () => { failure(); finish() }
      img.src = src
    }
    const queue = () => {
      const frame = video && videoFrames.get(src)
      if (frame) {
        videoFrames.delete(src)
        videoFrames.set(src, frame)
        draw(frame, frame.width, frame.height)
      } else {
        waiting.add(decode)
        pump()
      }
    }
    const observer = lazy && new IntersectionObserver(([entry])=>{
      if (entry.isIntersecting) { observer && observer.disconnect(); queue() }
    }, {root: node.closest('.picker-grid'), rootMargin:'120px'})
    if (observer) observer.observe(node)
    else queue()
    return () => { if (observer) observer.disconnect(); waiting.delete(decode); finish() }
  }, [src,lazy,video])
  return <canvas aria-label={lazy ? 'Miniatura' : 'GIF pausado'} ref={canvas} />
}

export function Thumbnail({ row, animate }: { row: Entry; animate: boolean }) {
  const [invalid, fail] = useState(false)
  const kind = category(row)
  if (row.directory) return <Icon name="rail-media" />
  if (invalid || !row.preview) return <Icon name="text" />
  if (kind === 'GIF' && !animate) return <Still src={row.preview} failure={() => fail(true)} />
  // Mesmo preload="metadata" pode ler um vídeo inteiro. A prévia só abre por ação explícita.
  if (kind === 'Vídeo') return <svg role="img" aria-label="Vídeo" viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <rect x="2" y="5" width="20" height="14" rx="3" />
    <path d="M10 9 15 12 10 15Z" fill="currentColor" strokeLinejoin="round" />
  </svg>
  if (kind === 'Áudio') return <>♫</>
  return <img draggable={false} src={row.preview} alt="" loading="lazy" onError={() => fail(true)} />
}

export function LibraryPane({ pane, active, details, thumb, animate, columns, order, open, start, menu, cut, activate }: {
  pane: Pane; active: boolean; details: boolean; thumb: number; animate: boolean; columns: Sort[]
  order: (key: Sort) => void; open: (row: Entry) => void; start: (e: PointerEvent, row?: Entry) => void
  menu: (e: MouseEvent, row?: Entry) => void; cut?: Set<string>; activate: () => void
}) {
  const { id, view, element, groups, rows, picked, selected, listing, positions, options } = pane
  const [bounds, resize] = useState({ width: 0, height: 0 })
  const [top, scroll] = useState(0)
  useLayoutEffect(() => {
    const node = element.current!
    const observer = new ResizeObserver(() => {
      if (node.clientWidth) resize({ width: node.clientWidth, height: node.clientHeight })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [element])
  const width = bounds.width - 12
  const count = details ? 1 : Math.max(1, Math.floor(width / thumb))
  const height = details ? 29 : Math.round(thumb * .7) + 58
  const layout = useMemo(() => {
    const lines: { header?: string; items: Entry[] }[] = []
    const positions = new Map<string, number>()
    for (const [label, entries] of groups) {
      if (label) lines.push({ header: label + ' · ' + entries.length, items: [] })
      for (let index = 0; index < entries.length; index += count) {
        const items = entries.slice(index, index + count)
        for (const item of items) positions.set(item.relative, lines.length)
        lines.push({ items })
      }
    }
    return { lines, positions }
  }, [groups, count])
  const previous = useRef({ count, height, lines: layout.lines })
  useLayoutEffect(() => {
    if (!listing || !bounds.width) return
    const node = element.current!
    const old = previous.current
    positions.current = layout.positions
    pane.columns.current = count
    let target = pane.restore.current
    if (old.count !== count || old.height !== height) {
      const first = old.lines[Math.floor(pane.scroll.current / old.height)]?.items[0]?.relative
      target = picked[0]?.relative ?? first ?? target
    }
    if (typeof target === 'string') target = (layout.positions.get(target) ?? 0) * height
    node.scrollTop = target
    pane.restore.current = node.scrollTop
    pane.scroll.current = node.scrollTop
    scroll(node.scrollTop)
    previous.current = { count, height, lines: layout.lines }
  }, [layout, count, height, listing, bounds.width])
  const startIndex = Math.max(0, Math.floor(top / height) - 2)
  const endIndex = Math.ceil((top + bounds.height) / height) + 2
  const shown = columns.filter((_, index) => index === 0 || width > 160 + index * 122)
  const template = 'minmax(0,1fr)' + shown.slice(1).map(key => /date|created|recent/.test(key) ? ' 136px' : ' 102px').join('')
  return <section className={'fm-panel' + (active ? ' active' : '')} data-panel={id} data-drop={view.path} data-version={listing?.version}
    onPointerDownCapture={activate} onFocusCapture={activate} aria-label={'Painel ' + (id === 'left' ? 'esquerdo' : 'direito')}>
    <button className="fm-caption" onClick={() => element.current?.focus()}>
      {active && <strong>▸ Ativo</strong>}
      <span>{listing?.root} / {view.path}</span>
      {picked.length > 0 && <small>{picked.length} selecionado{picked.length === 1 ? '' : 's'}</small>}
    </button>
    {details && <div className="fm-columns" style={{ gridTemplateColumns: template }}>
      {shown.map(key => <button key={key} aria-pressed={key === options.sort} onClick={() => order(key)}>
        {sortOptions[key]}{key === options.sort && (options.descending ? ' ↓' : ' ↑')}
      </button>)}
    </div>}
    <div ref={element} className="fm-scroll" role="listbox" tabIndex={0} aria-label="Arquivos" aria-multiselectable="true"
      onScroll={e => { pane.scroll.current = pane.restore.current = e.currentTarget.scrollTop; scroll(e.currentTarget.scrollTop) }}
      onPointerDown={e => { if (!e.defaultPrevented && !(e.target as HTMLElement).closest('[data-path]')) start(e) }}
      onContextMenu={e => menu(e)}>
      {pane.error && <p className="fm-note danger">{pane.error}</p>}
      {!rows.length && !pane.busy && listing && <p className="fm-note">Nenhum item nesta visualização.</p>}
      <div style={{ height: layout.lines.length * height, position: 'relative' }}>
        {layout.lines.slice(startIndex, endIndex).map(({ header, items }, i) => <div key={startIndex + i}
          className="fm-line" style={{ top: (startIndex + i) * height, height, gridTemplateColumns: header ? '1fr' : 'repeat(' + count + ', minmax(0, 1fr))' }}>
          {header ? <h2>{header}</h2> : items.map(row => {
            const path = view.mode === 'search' ? row.relative : row.name
            return <div key={row.relative} role="option" aria-label={row.name} aria-selected={selected.has(row.relative)}
              title={row.relative}
              className={'library-file ' + (details ? 'fm-detail' : 'fm-tile') + (cut?.has(row.relative) ? ' fm-cut' : '')}
              style={details ? { gridTemplateColumns: template } : undefined}
              data-path={row.relative} data-version={row.version} data-drop={row.directory ? row.relative : undefined}
              onPointerDown={e => start(e, row)} onDoubleClick={() => open(row)}
              onContextMenu={e => { e.stopPropagation(); menu(e, row) }}>
              {details ? shown.map(key => <span key={key}>{key === 'name'
                ? <><Icon name={row.directory ? 'rail-media' : 'text'} /> {path}</>
                : key === 'dimensions' && row.width && row.height ? row.width + ' × ' + row.height
                : display(property(row, key, pane.meta, pane.prefix, pane.sizes), key)}</span>)
                : <><div className="fm-thumb"><Thumbnail key={row.preview} row={row} animate={animate} /></div>
                  <strong>{row.name}</strong>
                  <small>{view.mode === 'search' ? path : [category(row), display(property(row, 'size', pane.meta, pane.prefix, pane.sizes), 'size')].join(' · ')}</small></>}
            </div>
          })}
        </div>)}
      </div>
    </div>
  </section>
}
