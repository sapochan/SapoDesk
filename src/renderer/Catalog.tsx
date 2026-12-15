import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { Attachment, ThreadSummary } from '../shared/domain'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { Comment, StaticGif } from './reading'
import { catalogItems, HideImagesContext, MediaRecoveryContext, savedKey, tabKey, type Saved, type Sort, type Target } from './state'

export type CatalogPreferences = { sort: Sort; layout: 'grid' | 'list'; size: number; hideLocked?: boolean }
const sorts: [Sort, string][] = [
  ['activity', 'Atividade recente'], ['replies', 'Respostas'], ['attachments', 'Mídias'], ['created', 'Criação'],
]

function Cover({ file, animateGif }: { file: Attachment; animateGif: boolean }) {
  const mediaRevision = useContext(MediaRecoveryContext)
  const [failed, setFailed] = useState(false)
  const [detail, setDetail] = useState<'verification' | 'missing' | 'temporary' | 'unsupported'>()
  const [retry, setRetry] = useState('')
  const failureGen = useRef(0)
  const appliedRevision = useRef(mediaRevision)
  const baseSource = file.spoiler ? 'chan-media://1500chan/static/spoiler.png' : file.thumbnail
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
    if (!file.spoiler) void request(() => window.chan.mediaStatus(baseSource)).then(result => {
      if (current === failureGen.current && result.ok) setDetail(result.value)
    })
  }
  return <div className={'catalog-media' + (failed ? ' catalog-media-failed' : '')}>
    {failed ? <span>{file.spoiler ? 'Spoiler' : detail === 'verification' ? 'Miniatura exige verificação'
      : detail === 'missing' ? 'Miniatura ausente' : detail === 'unsupported' ? 'Miniatura sem suporte' : 'Miniatura indisponível'}</span>
      : !animateGif && /\.gif$/i.test(baseSource)
        ? <div className="cover cover-static"><StaticGif key={source} url={source} name={file.name} onError={fail} /></div>
        : <img className="cover" loading="lazy" src={source} alt={file.spoiler ? 'Anexo com spoiler' : file.name} onError={fail} />}
  </div>
}

export function Catalog({ data, newlySeen, preferences, setPreferences, pins, pin, hidden, hide, favorites, favorite, open, animateGif, activeThreadKey, sidebar = false, busy = false, onRefresh, search, onSearch }: {
  data: ThreadSummary[]; newlySeen: number[]; preferences: CatalogPreferences; setPreferences: (settings: CatalogPreferences) => void
  pins: string[]; pin: (key: string) => void; hidden: Saved[]; hide: (item: Saved) => void
  animateGif: boolean; favorites: Saved[]; favorite: (item: Saved) => void; open: (target: Target, background?: boolean) => void
  activeThreadKey?: string; sidebar?: boolean; busy?: boolean; onRefresh?: () => void
  search?: string; onSearch?: (value: string) => void
}) {
  const hideImages = useContext(HideImagesContext)
  const [localQuery, setLocalQuery] = useState('')
  const query = search ?? localQuery
  const setQuery = onSearch ?? setLocalQuery
  const [expanded, setExpanded] = useState<number[]>([])
  const layout = preferences.layout
  const shown = catalogItems(preferences.hideLocked ? data.filter(item => !item.locked) : data, query, preferences.sort, hidden, pins)
  const catalogue = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!catalogue.current || layout !== 'grid') return
    function sizeTiles(cards: Element[]) {
      const heights = cards.map(card => card.getBoundingClientRect().height)
      cards.forEach((card, index) => {
        const height = heights[index]
        if (card.parentElement && height) card.parentElement.style.gridRowEnd = 'span ' + Math.ceil((height + 6) / 4)
      })
    }
    const tiles = [...catalogue.current.querySelectorAll('.card-slot > .card')]
    // Dimensiona os cartões antes que o painel pai restaure a rolagem.
    sizeTiles(tiles)
    const observer = new ResizeObserver(entries => {
      sizeTiles(entries.map(entry => entry.target))
    })
    tiles.forEach(tile => observer.observe(tile))
    return () => observer.disconnect()
  }, [shown.map(item => item.id).join(','), layout])
  const recent = new Set(newlySeen)
  const starred = new Set(favorites.map(savedKey))
  return <>
    <div className={sidebar ? 'catalog-controls sidebar-catalog-controls' : 'catalog-controls'}>
      <div className="search-field"><Icon name="search" />
        <input type="search" aria-label="Buscar fios" placeholder="Buscar no catálogo..." value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="catalog-view">
        <select aria-label="Ordenar fios" value={preferences.sort}
          onChange={event => setPreferences({ ...preferences, sort: event.target.value as Sort })}>
          {sorts.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select>
        {!sidebar && <div className="segmented" aria-label="Formato do catálogo">
          <button className="icon-button" title="Grade" aria-label="Grade" aria-pressed={preferences.layout === 'grid'}
            onClick={() => setPreferences({ ...preferences, layout: 'grid' })}><Icon name="grid" /></button>
          <button className="icon-button" title="Lista" aria-label="Lista" aria-pressed={preferences.layout === 'list'}
            onClick={() => setPreferences({ ...preferences, layout: 'list' })}><Icon name="list" /></button>
        </div>}
        <Menu label="Opções do catálogo" icon="filter">{() => <div className="menu-fields">
          <label>Visualização
            <select value={preferences.layout} onChange={event => setPreferences({ ...preferences, layout: event.target.value as 'grid' | 'list' })}>
              <option value="list">Lista compacta</option>
              <option value="grid">Grade</option>
            </select>
          </label>
          <label>Tamanho dos cartões <input type="range" min={130} max={360} step={10} value={preferences.size}
            onChange={event => setPreferences({ ...preferences, size: Number(event.target.value) })} /></label>
          <label><input type="checkbox" checked={!!preferences.hideLocked}
            onChange={event => setPreferences({ ...preferences, hideLocked: event.target.checked })} /> Ocultar fios trancados</label>
        </div>}</Menu>
        {onRefresh && <button type="button" className="icon-button" title="Atualizar catálogo" aria-label="Atualizar catálogo"
          disabled={busy} onClick={onRefresh}><Icon name="refresh" /></button>}
      </div>
    </div>
    {!shown.length && <p className="muted catalog-empty">{data.length ? 'Nenhum fio corresponde à visualização.' : busy ? 'Carregando catálogo…' : 'Catálogo vazio.'}</p>}
    <section ref={catalogue} className={'catalog ' + layout + (sidebar ? ' sidebar-cards' : '')}
      style={{ '--card-size': preferences.size + 'px', gridTemplateColumns: layout === 'grid' ? `repeat(auto-fill, minmax(min(100%, ${preferences.size}px), 1fr))` : undefined } as CSSProperties}>
      {shown.map(item => {
        const cover = !hideImages && item.op.attachments.find(file => file.thumbnail || file.spoiler)
        const target = { board: item.board, threadId: item.id }
        const label = item.op.subject || 'Fio #' + item.id
        const entry = { target, label }
        const id = tabKey(target)
        const isPinned = pins.includes(id)
        const isFavorite = starred.has(savedKey(entry))
        const isActive = activeThreadKey === id
        const launch = (event: KeyboardEvent) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            open(target, event.ctrlKey || event.metaKey)
          }
        }
        return <div className="card-slot" key={item.id}><article
          className={'card' + (isActive ? ' active-card' : '') + (recent.has(item.id) ? ' new-card' : '')}
          data-thread={item.id}
          tabIndex={0} aria-label={'Abrir ' + label} aria-current={isActive ? 'true' : undefined} onKeyDown={launch}
          onClick={event => event.shiftKey ? hide(entry) : open(target, event.ctrlKey || event.metaKey)}
          onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
          onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open(target, true) } }}>
          {cover && <Cover key={cover.thumbnail + String(cover.spoiler)} file={cover} animateGif={animateGif} />}
          {!cover && item.op.embedded && <div className="card-embed"><Icon name="media" /> Mídia</div>}
          <div className="card-body">
            <div className="card-meta">
              <span>#{item.id}</span>
              {isPinned && <span className="state-label"><Icon name="pin" /> Fixado</span>}
              {recent.has(item.id) && <strong className="state-label">Novo</strong>}
              {item.locked && <span className="state-label">Trancado</span>}
            </div>
            <h2>{label}</h2>
            <div className={expanded.includes(item.id) ? 'card-full-comment' : undefined}><Comment post={item.op} /></div>
            <div className="card-stats">
              <span title={String(item.replies ?? '—') + ' respostas'}>{item.replies ?? '—'} {sidebar ? 'respostas' : 'resp.'}</span>
              {item.attachmentCount > 0 && <span title={item.attachmentCount + ' mídias'}>· {item.attachmentCount} {sidebar ? 'mídias' : 'anex.'}</span>}
            </div>
          </div>
          <div className="card-actions"><Menu label={'Ações do fio #' + item.id}>{close => <>
            <MenuAction icon="text" onClick={() => { close(); setExpanded(value => value.includes(item.id) ? value.filter(id => id !== item.id) : [...value, item.id]) }}>
              {expanded.includes(item.id) ? 'Recolher comentário' : 'Ler comentário'}
            </MenuAction>
            <MenuAction icon="pin" onClick={() => { close(); pin(id) }}>{isPinned ? 'Desafixar' : 'Fixar'}</MenuAction>
            <MenuAction icon="bookmark" onClick={() => { close(); favorite(entry) }}>{isFavorite ? 'Remover favorito' : 'Favoritar'}</MenuAction>
            <MenuAction icon="hidden" onClick={() => { close(); hide(entry) }}>Ocultar fio</MenuAction>
            <MenuAction icon="plus" onClick={() => { close(); open(target, true) }}>Abrir em segundo plano</MenuAction>
          </>}</Menu></div>
        </article></div>
      })}
    </section>
  </>
}
