import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { Attachment, ThreadSummary } from '../shared/domain'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { Comment, StaticGif } from './reading'
import { catalogItems, MediaRecoveryContext, savedKey, tabKey, type Saved, type Sort, type Target } from './state'

export type CatalogPreferences = { sort: Sort; layout: 'grid' | 'list'; size: number; hideLocked?: boolean }
const sorts: [Sort, string][] = [
  ['created', 'Criação'], ['activity', 'Atividade recente'], ['replies', 'Respostas'], ['attachments', 'Anexos'],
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

export function Catalog({ data, newlySeen, preferences, setPreferences, pins, pin, hidden, hide, favorites, favorite, open, animateGif }: {
  data: ThreadSummary[]; newlySeen: number[]; preferences: CatalogPreferences; setPreferences: (settings: CatalogPreferences) => void
  pins: string[]; pin: (key: string) => void; hidden: Saved[]; hide: (item: Saved) => void
  animateGif: boolean; favorites: Saved[]; favorite: (item: Saved) => void; open: (target: Target, background?: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<number[]>([])
  const shown = catalogItems(preferences.hideLocked ? data.filter(item => !item.locked) : data, query, preferences.sort, hidden, pins)
  const catalogue = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!catalogue.current || preferences.layout !== 'grid') return
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const tile = entry.target.parentElement
        const height = entry.target.getBoundingClientRect().height
        if (tile && height) tile.style.gridRowEnd = 'span ' + Math.ceil((height + 6) / 4)
      }
    })
    const tiles = catalogue.current.querySelectorAll('.card-slot > .card')
    tiles.forEach(tile => observer.observe(tile))
    return () => observer.disconnect()
  }, [shown.map(item => item.id).join(','), preferences.layout])
  const recent = new Set(newlySeen)
  const starred = new Set(favorites.map(savedKey))
  return <>
    <div className="catalog-controls">
      <div className="search-field"><Icon name="search" />
        <input type="search" aria-label="Buscar fios" placeholder="Buscar no catálogo" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="catalog-view">
        <select aria-label="Ordenar fios" value={preferences.sort}
          onChange={event => setPreferences({ ...preferences, sort: event.target.value as Sort })}>
          {sorts.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select>
        <div className="segmented" aria-label="Formato do catálogo">
          <button className="icon-button" title="Grade" aria-label="Grade" aria-pressed={preferences.layout === 'grid'}
            onClick={() => setPreferences({ ...preferences, layout: 'grid' })}><Icon name="grid" /></button>
          <button className="icon-button" title="Lista" aria-label="Lista" aria-pressed={preferences.layout === 'list'}
            onClick={() => setPreferences({ ...preferences, layout: 'list' })}><Icon name="list" /></button>
        </div>
        <Menu label="Opções do catálogo" icon="filter">{() => <div className="menu-fields">
          <label>Tamanho dos cartões <input type="range" min={150} max={380} step={10} value={preferences.size}
            onChange={event => setPreferences({ ...preferences, size: Number(event.target.value) })} /></label>
          <label><input type="checkbox" checked={!!preferences.hideLocked}
            onChange={event => setPreferences({ ...preferences, hideLocked: event.target.checked })} /> Ocultar fios trancados</label>
        </div>}</Menu>
      </div>
    </div>
    {!shown.length && <p className="muted">{data.length ? 'Nenhum fio corresponde à visualização.' : 'Catálogo vazio.'}</p>}
    <section ref={catalogue} className={'catalog ' + preferences.layout}
      style={{ '--card-size': preferences.size + 'px', gridTemplateColumns: preferences.layout === 'grid' ? `repeat(auto-fill, minmax(min(100%, ${preferences.size}px), 1fr))` : undefined } as CSSProperties}>
      {shown.map(item => {
        const cover = item.op.attachments.find(file => file.thumbnail || file.spoiler)
        const target = { board: item.board, threadId: item.id }
        const label = item.op.subject || 'Fio #' + item.id
        const entry = { target, label }
        const id = tabKey(target)
        const isPinned = pins.includes(id)
        const isFavorite = starred.has(savedKey(entry))
        const launch = (event: KeyboardEvent) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            open(target, event.ctrlKey || event.metaKey)
          }
        }
        return <div className="card-slot" key={item.id}><article className={'card' + (recent.has(item.id) ? ' new-card' : '')}
          tabIndex={0} aria-label={'Abrir ' + label} onKeyDown={launch}
          onClick={event => event.shiftKey ? hide(entry) : open(target, event.ctrlKey || event.metaKey)}
          onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
          onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open(target, true) } }}>
          {cover && <Cover key={cover.thumbnail + String(cover.spoiler)} file={cover} animateGif={animateGif} />}
          {!cover && item.op.embedded && <div className="card-embed"><Icon name="media" /> Mídia incorporada</div>}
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
              <span title={String(item.replies ?? '—') + ' respostas'}>{item.replies ?? '—'} resp.</span>
              <span title={item.attachmentCount + ' anexos'}>{item.attachmentCount} anex.</span>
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
