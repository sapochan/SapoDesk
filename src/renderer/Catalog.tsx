import type { NewThreads } from '../shared/new-threads'
import { useCardVisibility, useNewThread } from './NewThreads'
import { ArchiveContext } from './ArchiveContext'
import { memo, useMemo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { catalogItems, summaryKey, type Sort } from '../shared/catalog'
import { Thumbnail } from './Thumbnail'
import { YoutubeCover } from './YoutubeCover'
import { attachmentKey, embedKey } from '../shared/notifications'
import type { Attachment, ThreadSummary } from '../shared/domain'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { Comment, StaticGif } from './reading'
import { useEventCallback, ReadingText, MediaRecoveryContext, savedKey, withHiddenDetails, tabKey, type Saved, type Target } from './state'

export type CatalogPreferences = { sort: Sort; layout: 'grid' | 'list'; size: number; hideLocked?: boolean }
const sorts: [Sort, string][] = [
  ['activity', 'Atividade recente'], ['replies', 'Respostas'], ['attachments', 'Mídias'], ['created', 'Criação'],
]

function Cover({ file, animateGif }: { file: Attachment; animateGif: boolean }) {
  const mediaRevision = useContext(MediaRecoveryContext)
  const [failed, setFailed] = useState(false)
  const [detail, setDetail] = useState<'verification' | 'missing' | 'temporary' | 'unsupported' | 'decode'>()
  const [retry, setRetry] = useState('')
  const failureGen = useRef(0)
  const appliedRevision = useRef(mediaRevision)
  const baseSource = file.thumbnail
  const source = baseSource + retry
  useEffect(() => {
    if (mediaRevision === appliedRevision.current) return
    appliedRevision.current = mediaRevision
    if (!failed || detail === 'missing' || detail === 'unsupported') return
    failureGen.current++
    setRetry('?retry=' + mediaRevision)
    setFailed(false)
    setDetail(undefined)
  }, [detail, failed, mediaRevision])
  function fail() {
    setFailed(true)
    const current = ++failureGen.current
    void request(() => window.chan.mediaStatus(baseSource)).then(result => {
      if (current === failureGen.current && result.ok) setDetail(result.value ?? 'decode')
    })
  }
  return <div className={'catalog-media' + (failed ? ' catalog-media-failed' : '')}>
    {failed ? <span>{detail === 'verification' ? 'Miniatura exige verificação'
      : detail === 'missing' ? 'Miniatura ausente' : detail === 'unsupported' ? 'Miniatura sem suporte' : detail === 'decode' ? 'Erro ao decodificar miniatura' : 'Miniatura indisponível'}</span>
      : !animateGif && /\.gif$/i.test(baseSource)
        ? <div className="cover cover-static"><StaticGif key={source} url={source} name={file.name} onError={fail} /></div>
        : <img className="cover" loading="lazy" src={source} alt={file.name} onError={fail} />}
  </div>
}

export function Catalog({ mediaHidden, data, mixed = false, controlsOnly = false, visited, tracker, active, preferences, setPreferences, pins, pin, hidden, hide, favorites, favorite, open, animateGif, activeThreadKey, sidebar = false, busy = false, onRefresh, automatic, unread, search, onSearch }: {
  mixed?: boolean; controlsOnly?: boolean; visited?: Record<string, unknown>
  mediaHidden: string[]; data: ThreadSummary[]; tracker: NewThreads; active: boolean; preferences: CatalogPreferences; setPreferences: (settings: CatalogPreferences) => void
  pins: string[]; pin: (key: string) => void; hidden: Saved[]; hide: (item: Saved) => void
  animateGif: boolean; favorites: Saved[]; favorite: (item: Saved) => void; open: (target: Target, background?: boolean) => void
  activeThreadKey?: string; sidebar?: boolean; busy?: boolean; onRefresh?: () => void
  automatic?: React.ReactNode; unread: Record<string, number>
  search?: string; onSearch?: (value: string) => void
}) {
  const hiddenFiles = useMemo(() => new Set([...mediaHidden, ...hidden.map(savedKey)]), [mediaHidden, hidden])
  const [localQuery, setLocalQuery] = useState('')
  const query = search ?? localQuery
  const setQuery = onSearch ?? setLocalQuery
  const [expanded, setExpanded] = useState<string[]>([])
  const layout = preferences.layout
  const shown = useMemo(() => mixed ? data : catalogItems(preferences.hideLocked ? data.filter(item => !item.locked) : data,
    query, preferences.sort, hidden, pins), [mixed, data, query, preferences.sort, preferences.hideLocked, hidden, pins])
  const order = useMemo(() => shown.map(summaryKey).join(','), [shown])
  const controls = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    if (sidebar || !controls.current) return
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 540))
    observer.observe(controls.current)
    return () => observer.disconnect()
  }, [sidebar])
  const showSize = wide && layout === 'grid'
  const size = <input type="range" min={130} max={360} step={10} value={preferences.size}
    aria-label="Tamanho dos cartões" title={'Tamanho dos cartões · ' + preferences.size + ' px'}
    onChange={event => setPreferences({ ...preferences, size: Number(event.target.value) })} />
  const catalogue = useRef<HTMLElement>(null)
  const maxHeight = useRef(0)
  useLayoutEffect(() => {
    if (!catalogue.current || layout !== 'grid') return
    maxHeight.current = 0
    function sizeTile(card: Element, height: number) {
      if (!height || !card.parentElement) return
      maxHeight.current = Math.max(maxHeight.current, height)
      const style = card.parentElement.style
      const gap = document.documentElement.hasAttribute('data-compact') ? 3 : 6
      const rows = String(Math.ceil((height + gap) / 4))
      if (style.getPropertyValue('--card-rows') !== rows) style.setProperty('--card-rows', rows)
    }
    // Primeira medida em lote antes de restaurar o scroll. Depois usar as
    // dimensões já calculadas pelo navegador, sem provocar novo layout.
    const tiles = [...catalogue.current.querySelectorAll('.card-slot > .card')]
    const heights = tiles.map(tile => tile.getBoundingClientRect().height)
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) sizeTile(entry.target, entry.borderBoxSize[0].blockSize)
    })
    tiles.forEach((tile, index) => {
      sizeTile(tile, heights[index])
      observer.observe(tile, { box: 'border-box' })
    })
    return () => observer.disconnect()
  }, [order, layout, controlsOnly])
  const anchor = useRef<{ id: string; top: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const list = controlsOnly ? controls.current?.parentElement?.querySelector('.board-reading') : catalogue.current
    const pane = list?.closest<HTMLElement>('.panel, .catalog-pane-scroll')
    if (!pane || !list) return
    const toolbar = pane.querySelector('.toolbar, .sidebar-catalog-controls')
    const cards = list.getElementsByClassName(controlsOnly ? 'board-thread-preview' : 'card')
    function remember() {
      if (!pane?.clientHeight) return
      anchor.current = undefined
      if (pane.scrollTop <= 0) return
      const edge = toolbar?.getBoundingClientRect().bottom ?? 0
      // A grade esparsa mantém os topos em ordem, mas um cartão alto
      // pode terminar depois do vizinho. Incluir a maior altura observada.
      let low = 0
      let high = cards.length
      while (low < high) {
        const mid = (low + high) >>> 1
        const rect = cards[mid].getBoundingClientRect()
        const bottom = controlsOnly || layout === 'list' ? rect.bottom : rect.top + maxHeight.current
        if (bottom <= edge) low = mid + 1
        else high = mid
      }
      for (let i = low; i < cards.length; i++) {
        const card = cards[i] as HTMLElement
        const rect = card.getBoundingClientRect()
        if (rect.bottom <= edge) continue
        anchor.current = { id: card.dataset.threadKey!, top: rect.top }
        break
      }
    }
    function restore() {
      const last = anchor.current
      if (!last || !pane?.clientHeight) return
      const item = list?.querySelector<HTMLElement>('[data-thread-key="' + last.id + '"]')
      if (item) pane.scrollTop += item.getBoundingClientRect().top - last.top
    }
    restore()
    remember()
    pane.addEventListener('scroll', remember, { passive: true })
    // Na grade, esperar o ajuste das linhas pelo ResizeObserver. Na Board
    // o próprio leitor já conservou o post, que pode estar bem abaixo do OP.
    const resize = new ResizeObserver(restore)
    if (active && !controlsOnly) resize.observe(list)
    return () => {
      resize.disconnect()
      pane.removeEventListener('scroll', remember)
    }
  }, [data, layout, controlsOnly, active])
  const observe = useCardVisibility(tracker, active && !controlsOnly)
  const starred = useMemo(() => new Set(favorites.map(savedKey)), [favorites])
  const pinned = useMemo(() => new Set(pins), [pins])
  const onOpen = useEventCallback(open)
  const onHide = useEventCallback(hide)
  const onPin = useEventCallback(pin)
  const onFavorite = useEventCallback(favorite)
  const cards = useMemo(() => controlsOnly ? null : shown.map(item => {
    const id = summaryKey(item)
    return <CatalogCard key={id} item={item} mixed={mixed} visited={!!visited?.[id]} hiddenFiles={hiddenFiles} animateGif={animateGif}
      sidebar={sidebar} isActive={activeThreadKey === id} count={unread[id]}
      isFavorite={starred.has(id + ':')} isPinned={pinned.has(id)} tracker={tracker} observe={observe}
      expanded={expanded.includes(id)} setExpanded={setExpanded}
      open={onOpen} hide={onHide} pin={onPin} favorite={onFavorite} />
  }), [shown, mixed, visited, controlsOnly, hiddenFiles, animateGif, sidebar, activeThreadKey, unread, starred, pinned,
    tracker, observe, expanded, onOpen, onHide, onPin, onFavorite])
  const options = <Menu label="Opções do catálogo" icon="filter">{() => <div className="menu-fields">
    {sidebar && <label>Visualização
      <select value={preferences.layout} onChange={event => setPreferences({ ...preferences, layout: event.target.value as 'grid' | 'list' })}>
        <option value="list">Lista compacta</option>
        <option value="grid">Grade</option>
      </select>
    </label>}
    {!sidebar && !controlsOnly && !showSize && <label>Tamanho dos cartões {size}</label>}
    <label><input type="checkbox" checked={!!preferences.hideLocked}
      onChange={event => setPreferences({ ...preferences, hideLocked: event.target.checked })} /> Ocultar fios trancados</label>
  </div>}</Menu>
  return <>
    <div ref={controls} className={sidebar ? 'catalog-controls sidebar-catalog-controls' : 'catalog-controls'}>
      <div className="search-field"><Icon name="search" />
        <input type="search" aria-label="Buscar fios" placeholder="Buscar no catálogo..." value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {sidebar && options}
      <div className="catalog-view">
        <select aria-label="Ordenar fios" value={preferences.sort}
          onChange={event => setPreferences({ ...preferences, sort: event.target.value as Sort })}>
          {sorts.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select>
        {!sidebar && !controlsOnly && <div className="segmented" aria-label="Formato do catálogo">
          <button className="icon-button" title="Grade" aria-label="Grade" aria-pressed={preferences.layout === 'grid'}
            onClick={() => setPreferences({ ...preferences, layout: 'grid' })}><Icon name="grid" /></button>
          <button className="icon-button" title="Lista" aria-label="Lista" aria-pressed={preferences.layout === 'list'}
            onClick={() => setPreferences({ ...preferences, layout: 'list' })}><Icon name="list" /></button>
        </div>}
        {!sidebar && !controlsOnly && showSize && size}
        {!sidebar && options}
        {onRefresh && <span className="refresh-pair">{automatic}
          <button type="button" className="icon-button" title="Atualizar catálogo" aria-label="Atualizar catálogo"
          disabled={busy} onClick={onRefresh}><Icon name="refresh" /></button></span>}
      </div>
    </div>
    {!controlsOnly && !shown.length && <p className="muted catalog-empty">{data.length || (mixed && !!query) ? 'Nenhum fio corresponde à visualização.' : busy ? 'Carregando catálogo…' : 'Catálogo vazio.'}</p>}
    {!controlsOnly && <section ref={catalogue} className={'catalog ' + layout + (sidebar ? ' sidebar-cards' : '')}
      style={{ '--card-size': preferences.size + 'px', gridTemplateColumns: layout === 'grid' ? `repeat(auto-fill, minmax(min(100%, ${sidebar ? 160 : preferences.size}px), 1fr))` : undefined } as CSSProperties}>
      {cards}
    </section>}
  </>
}

type CardProps = Pick<React.ComponentProps<typeof Catalog>, 'open' | 'hide' | 'pin' | 'favorite' | 'animateGif'> & {
  mixed: boolean; visited: boolean; item: ThreadSummary; hiddenFiles: Set<string>; sidebar: boolean; count?: number; isActive: boolean
  isFavorite: boolean; isPinned: boolean; tracker: NewThreads; observe: ReturnType<typeof useCardVisibility>; expanded: boolean
  setExpanded: React.Dispatch<React.SetStateAction<string[]>>
}

const CatalogCard = memo(function CatalogCard({ item, mixed, visited, hiddenFiles, animateGif, sidebar, isActive,
  count, isFavorite, isPinned, tracker, observe, expanded, setExpanded, open, hide, pin, favorite }: CardProps) {
  const isNew = useNewThread(tracker, item.board, item.id)
  const display = useContext(ReadingText)
  const archive = useContext(ArchiveContext)
  const target = { board: item.board, threadId: item.id }
  const concealed = hiddenFiles.has(tabKey(target) + ':' + item.id)
  const cover = !concealed && item.op.attachments.find((file, index) =>
    file.thumbnail && !hiddenFiles.has(attachmentKey(target, item.id, index, file)))
  const label = !concealed && item.op.subject || 'Fio #' + item.id
  const entry = { target, label }
  const id = tabKey(target)
  const launch = (event: KeyboardEvent) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      open(target, event.ctrlKey || event.metaKey)
    }
  }
  return <div className="card-slot"><article ref={isNew ? observe : undefined}
    className={'card' + (isActive ? ' active-card' : '') + (isNew ? ' new-card' : '')}
    data-board={item.board} data-thread={item.id} data-thread-key={id}
    tabIndex={0} aria-label={'Abrir ' + (mixed ? '/' + item.board + '/ · ' : '') + display(label)} aria-current={isActive ? 'true' : undefined} onKeyDown={launch}
    onClick={event => event.shiftKey ? hide(withHiddenDetails(entry, item.op)) : open(target, event.ctrlKey || event.metaKey)}
    onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
    onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open(target, true) } }}>
    {cover && <Thumbnail key={cover.thumbnail} spoiler={cover.spoiler}>
      <Cover file={cover} animateGif={animateGif} />
    </Thumbnail>}
    {!concealed && !cover && item.op.embedded && (item.op.embed?.provider === 'youtube'
      && !hiddenFiles.has(savedKey({ ...entry, post: item.id })) && !hiddenFiles.has(embedKey(target, item.id, item.op.embed))
      ? <YoutubeCover key={item.op.embed.id} id={item.op.embed.id} surface="catalog" spoiler={item.op.embed.spoiler} />
      : <div className="card-embed"><Icon name="media" /> {item.op.embed?.provider === 'vocaroo' ? 'Vocaroo'
        : item.op.embed?.spoiler ? 'Spoiler' : item.op.embed ? 'YouTube' : 'Mídia não identificada'}</div>)}
    <div className="card-body">
      <div className="card-meta">
        <span>{mixed && <><strong className="source-board">/{item.board}/</strong> · </>}#{item.id}</span>
        {visited && <span>Visitado</span>}
        {archive?.savedThread(target) && <span title="Fio salvo" className="state-label"><Icon name="archive" /></span>}
        {isPinned && <span className="state-label"><Icon name="pin" /> Fixado</span>}
        {isNew && <strong className="state-label">Novo</strong>}
        {!!count && <span className="unread-count" title="Respostas não lidas">{count}</span>}
        {item.locked && <span className="state-label">Trancado</span>}
      </div>
      {!concealed && item.op.subject && <h2>{display(label)}</h2>}
      <div className={expanded ? 'card-full-comment' : undefined}>{concealed ? 'Post ocultado' : <Comment post={item.op} />}</div>
      <div className="card-stats">
        <span title={String(item.replies ?? '—') + ' respostas'}>{item.replies ?? '—'} {sidebar ? item.replies === 1 ? 'resposta' : 'respostas' : 'resp.'}</span>
        {item.attachmentCount > 0 && <span title={item.attachmentCount + ' mídias'}>· {item.attachmentCount} {sidebar ? item.attachmentCount === 1 ? 'mídia' : 'mídias' : 'anex.'}</span>}
      </div>
    </div>
    <div className="card-actions"><Menu label={'Ações do fio #' + item.id + (mixed ? ' de /' + item.board + '/' : '')}>{close => <>
      <MenuAction icon="text" onClick={() => { close(); setExpanded(value => value.includes(id) ? value.filter(key => key !== id) : [...value, id]) }}>
        {expanded ? 'Recolher comentário' : 'Ler comentário'}
      </MenuAction>
      <MenuAction icon="pin" onClick={() => { close(); pin(id) }}>{isPinned ? 'Desafixar' : 'Fixar'}</MenuAction>
      <MenuAction icon="bookmark" onClick={() => { close(); favorite(entry) }}>{isFavorite ? 'Remover favorito' : 'Favoritar'}</MenuAction>
      {archive && <MenuAction icon="archive" onClick={() => {
        close()
        archive.saveThread(target, { board: item.board, id: item.id, op: item.op, locked: item.locked, replies: item.recentReplies ?? [] })
      }}>Salvar fio</MenuAction>}
      <MenuAction icon="hidden" onClick={() => { close(); hide(withHiddenDetails(entry, item.op)) }}>Ocultar fio</MenuAction>
      <MenuAction icon="plus" onClick={() => { close(); open(target, true) }}>Abrir em segundo plano</MenuAction>
    </>}</Menu></div>
  </article></div>
})
