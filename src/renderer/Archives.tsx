import { Thumbnail } from './Thumbnail'
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
import type { ArchiveEntry } from '../shared/archive'
import type { Thread } from '../shared/domain'
import { reconcile } from '../shared/updates'
import { ArchiveContext } from './ArchiveContext'
import { Panel, request } from './Panel'
import { StaticGif, ThreadPosts } from './reading'
import { ReadingText, savedKey, tabKey, useEventCallback, type Saved } from './state'
import { Icon, Menu, MenuAction, ScrollButtons } from './ui'
import { space, type Archive } from './useArchive'
import './archives.css'

const date = (ms: number) => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const noop = () => {}

function Confirm({ title, cancel, children }: { title: string; cancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="archive-dialog" aria-label={title} onCancel={cancel}>
    <h1>{title}</h1>{children}
    <button className="ghost" onClick={cancel}>Cancelar</button>
  </dialog>
}

export function ArchiveConfirmation({ archive }: { archive: Archive }) {
  const input = archive.pending
  if (!input) return null
  const { thread, originals } = input
  const files = [thread.op, ...thread.replies].flatMap(post => post.attachments)
  const bytes = files.reduce((sum, file) => sum + (file.size ?? 0), 0)
  return <Confirm title={'Salvar fio de /' + thread.board + '/ · #' + thread.id} cancel={() => archive.confirm()}>
    <p>{files.length} anexos{bytes > 0 && ' · ' + (files.some(file => !file.size) ? 'pelo menos ' : '') + space(bytes) + ' em originais'}.</p>
    <p className="muted">Os arquivos já salvos serão reaproveitados. Você pode acompanhar ou cancelar os downloads em Salvos.</p>
    <button className="primary" onClick={() => archive.confirm(originals)}>{originals ? 'Salvar com originais' : 'Salvar com miniaturas'}</button>
    {!input.existingOnly && <button className="secondary" onClick={() => archive.confirm(!originals)}>{originals ? 'Só texto e miniaturas' : 'Incluir originais'}</button>}
  </Confirm>
}

export function ArchiveIndicator({ archive }: { archive: Archive }) {
  const index = useSyncExternalStore(archive.store.subscribe, archive.store.index)
  const active = index?.entries.filter(entry => entry.running)
  if (!active?.length) return null
  const total = active.reduce((sum, entry) => sum + entry.total, 0)
  const done = total - active.reduce((sum, entry) => sum + entry.pending, 0)
  return <progress aria-label="Progresso de Salvos" value={done} max={total || 1} title={done + ' de ' + total + ' mídias'} />
}

function MediaStatus({ entry, archive }: { entry: ArchiveEntry; archive: Archive }) {
  return <>
    {entry.running ? <>
      <progress aria-label="Mídias salvas" max={entry.total || 1} value={entry.total - entry.pending} />
      <small>{entry.total - entry.pending}/{entry.total}</small>
      <button className="text-link" onClick={() => void archive.run(() => window.chan.archiveCancel(entry.key))}>Cancelar</button>
    </> : !!entry.pending && <button className="text-link" onClick={() => void archive.retry(entry)}>
      {entry.pending} pendente{entry.pending === 1 ? '' : 's'} · Tentar novamente
    </button>}
    {(archive.checks[entry.key] || entry.error) && <small className="danger">{archive.checks[entry.key] || entry.error}</small>}
  </>
}

function Auto({ entry, archive }: { entry: ArchiveEntry; archive: Archive }) {
  return <label className="archive-auto" title="Segue o intervalo de atualização automática de fios em Ajustes.">
    <input type="checkbox" checked={entry.auto} onChange={() => void archive.run(() => window.chan.archiveAuto(entry.key, !entry.auto))} />
    Salvar novas respostas automaticamente
  </label>
}

type Common = {
  archive: Archive
  online: (entry: ArchiveEntry, reply?: boolean, post?: number, selection?: string) => void
}

export function ArchiveCenter({ archive, active, online, hidden, mediaHidden, animateGif, removed }: Common & {
  active: boolean; animateGif: boolean; hidden: Saved[]; mediaHidden: string[]; removed: (keys: string[]) => void
}) {
  const { store, actions } = archive
  const index = useSyncExternalStore(store.subscribe, store.index)
  const error = useSyncExternalStore(store.subscribe, store.error)
  const [kind, setKind] = useState('Todos')
  const [board, setBoard] = useState('')
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Set<string>>()
  const [searchError, setSearchError] = useState('')
  const [original, setOriginal] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [removing, setRemoving] = useState<string[]>([])
  const viewport = useRef<HTMLDivElement>(null)
  const display = useContext(ReadingText)
  const entries = index?.entries
  const boards = [...new Set(entries?.map(item => item.board))].sort()
  const search = query.trim()
  useEffect(() => {
    if (!active) return
    if (!search) { setMatches(undefined); setSearchError(''); return }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const result = await request(() => window.chan.archiveList(search))
      if (cancelled) return
      setSearchError(result.ok ? '' : result.error)
      setMatches(new Set(result.ok ? result.value.entries.map(item => item.key) : []))
    }, 140)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [active, search, archive.actions])
  const shown = useMemo(() => (entries ?? [])
    .filter(item => (!matches || matches.has(item.key)) && (!board || item.board === board)
      && (kind === 'Todos' || (kind === 'Posts') === !!item.postId))
    .sort((a, b) => (original ? (b.timestamp ?? 0) - (a.timestamp ?? 0) : 0) || b.savedAt - a.savedAt),
  [entries, kind, board, matches, original])
  const checked = new Set(selected)
  const selection = shown.filter(item => checked.has(item.key)).map(item => item.key)
  const concealed = new Set([...hidden.map(savedKey), ...mediaHidden])
  async function remove() {
    const keys = removing
    setRemoving([])
    if (await archive.run(() => window.chan.archiveRemove(keys), 'Remoção concluída.')) {
      setSelected([])
      if (!entries?.some(item => item.board === board && !keys.includes(item.key))) setBoard('')
      removed(keys)
    }
  }
  return <section className="panel archive-center" hidden={!active} ref={viewport}>
    <header className="toolbar reader-header">
      <h1>Salvos</h1>
      <div className="segmented" role="group" aria-label="Tipo de arquivo">
        {['Todos', 'Posts', 'Fios'].map(label => <button key={label} aria-pressed={kind === label} onClick={() => setKind(label)}>{label}</button>)}
      </div>
      <span className="muted">{shown.length} de {entries?.length ?? 0} · {space(index?.bytes ?? 0)} em disco</span>
      <div className="archive-filters">
        <input type="search" maxLength={8192} value={query} placeholder="Buscar texto ou número" aria-label="Buscar em Salvos" onChange={event => setQuery(event.target.value)} />
        <select value={board} aria-label="Filtrar por board" onChange={event => setBoard(event.target.value)}>
          <option value="">Todas as boards</option>
          {boards.map(code => <option key={code} value={code}>/{code}/</option>)}
        </select>
        <select value={original ? 'original' : 'saved'} aria-label="Ordenar Salvos" onChange={event => setOriginal(event.target.value === 'original')}>
          <option value="saved">Salvos recentes</option><option value="original">Data original</option>
        </select>
      </div>
      {!!shown.length && <div className="archive-selection">
        <label><input type="checkbox" checked={selection.length === shown.length}
          onChange={event => setSelected(event.target.checked ? shown.map(item => item.key) : [])} /> Selecionar todos</label>
        {!!selection.length && <button className="danger" onClick={() => setRemoving(selection)}>Remover seleção ({selection.length})</button>}
      </div>}
    </header>
    {error && <p className="feedback">{error} <button onClick={store.reload}>Tentar novamente</button></p>}
    {searchError && <p className="feedback">{searchError}</p>}
    {index && !searchError && !shown.length && <p className="muted archive-empty">{entries?.length ? 'Nenhum resultado com estes filtros.'
      : 'Use “Salvar post” ou “Salvar fio” no menu de leitura para consultar uma cópia offline aqui.'}</p>}
    {active && shown.map(entry => {
      const id = entry.postId ?? entry.threadId
      const label = (entry.postId ? 'Post' : 'Fio') + ' /' + entry.board + '/ · #' + id
      const open = () => actions.open(entry.key)
      const hiddenPost = concealed.has(tabKey(entry) + ':' + id) || concealed.has(tabKey(entry) + ':')
      const thumbnail = !hiddenPost && !concealed.has(entry.thumbnailKey ?? '') &&
        !concealed.has(tabKey(entry) + ':' + entry.thumbnailPostId) && entry.thumbnail
      return <article className="archive-row" key={entry.key}>
        <input type="checkbox" aria-label={'Selecionar ' + label} checked={checked.has(entry.key)}
          onChange={event => setSelected(event.target.checked ? [...selected, entry.key] : selected.filter(key => key !== entry.key))} />
        {thumbnail && <Thumbnail key={thumbnail}><button className="archive-thumb" aria-label={'Abrir ' + label} onClick={open}>
          {!animateGif && /\.gif$/i.test(thumbnail)
            ? <StaticGif key={thumbnail} url={thumbnail} name="" onError={noop} limit={80} />
            : <img loading="lazy" src={thumbnail} alt="" />}
        </button></Thumbnail>}
        {!thumbnail && <button className="archive-thumb" aria-label={'Abrir ' + label} onClick={open}>
          <Icon name={entry.postId ? 'text' : 'archive'} />
        </button>}
        <div className="archive-summary">
          <button className="archive-title" onClick={open} onAuxClick={event => { if (event.button === 1) actions.open(entry.key, undefined, true) }}>
            <strong>{label}</strong> {hiddenPost ? 'Conteúdo oculto' : display(entry.title)}
          </button>
          {!hiddenPost && <p>{display(entry.excerpt)}</p>}
          <div className="archive-details">
            <span className={entry.complete ? 'archive-complete' : 'danger'}>{entry.complete ? 'Completo' : 'Parcial'}</span>
            {!entry.postId && <span>{entry.postIds.length} {entry.postIds.length === 1 ? 'post' : 'posts'}</span>}
            {!!entry.total && <span>{entry.originals ? 'Originais' : 'Miniaturas'}</span>}
            <time title={'Salvo em ' + date(entry.savedAt) + (entry.timestamp ? ' · Original de ' + date(entry.timestamp) : '')}>
              {original ? entry.timestamp ? date(entry.timestamp) : 'Sem data' : date(entry.savedAt)}
            </time>
            {entry.auto && <span>Auto</span>}
            <MediaStatus entry={entry} archive={archive} />
          </div>
          <div className="archive-links">
            <button className="text-link" onClick={open}>Abrir cópia</button>
            <button className="ghost" title={entry.address} onClick={() => online(entry)}>Abrir original</button>
          </div>
        </div>
        <Menu label={'Ações de ' + label}>{close => <>
          {!entry.postId && <>
            <MenuAction icon="refresh" onClick={() => { close(); void archive.refresh(entry) }}>Atualizar arquivo</MenuAction>
            <Auto archive={archive} entry={entry} />
          </>}
          <MenuAction danger icon="close" onClick={() => { close(); setRemoving([entry.key]) }}>Remover de Salvos</MenuAction>
        </>}</Menu>
      </article>
    })}
    {active && !!removing.length && <Confirm title="Remover de Salvos?" cancel={() => setRemoving([])}>
      <p>{removing.length === 1 ? 'Uma cópia local será removida.' : removing.length + ' cópias locais serão removidas.'} As mídias usadas por outras cópias serão mantidas.</p>
      <button className="secondary danger" onClick={() => void remove()}>Confirmar remoção</button>
    </Confirm>}
    <ScrollButtons viewport={viewport} active={active} />
  </section>
}

type Reader = ComponentProps<typeof ThreadPosts>
type PositionProps = Pick<ComponentProps<typeof Panel>, 'target' | 'jump' | 'position' | 'consumeJump' | 'save' | 'flush' | 'onUnread' | 'markRead'>

export function ArchiveReader({ archive, archiveId, online, reader, toggleTree, back, ...panel }: Common & PositionProps & {
  archiveId: string; back: () => void; toggleTree: (viewport: HTMLDivElement | null) => void
  reader: Pick<Reader, 'hidden' | 'favorites' | 'hide' | 'restore' | 'favorite' | 'own' | 'mediaHidden' | 'setMedia' | 'animateGif' | 'rainbow' | 'threaded' | 'reveal' | 'reuse' | 'save'>
}) {
  const { store, actions } = archive
  const index = useSyncExternalStore(store.subscribe, store.index)
  const entry = store.get(archiveId)
  const [thread, setThread] = useState<Thread>()
  const [failed, setFailed] = useState(false)
  const version = entry?.running ? 'running' : entry?.pending
  useEffect(() => {
    if (version === undefined) return
    let current = true
    void store.read(archiveId).then(value => {
      if (!current) return
      setFailed(!value)
      if (value) setThread(previous => reconcile(previous, value) as Thread)
    })
    return () => { current = false }
  }, [archiveId, store, entry?.updatedAt, version])
  const saveLocalPost = useEventCallback((id: number) => {
    void archive.run(() => window.chan.archiveExtract(archiveId, id), 'Post salvo.')
  })
  const single = !!entry?.postId
  const offline = useMemo(() => ({ ...actions, offline: true, saveLocalPost: single ? undefined : saveLocalPost }), [actions, single, saveLocalPost])
  const posts = useMemo(() => new Map(thread && [thread.op, ...thread.replies].map(post => [post.id, post])), [thread])
  if (!entry || failed) return <div className="panel archive-empty">
    <button className="text-link" onClick={back}>Salvos</button> · {failed ? 'Falha ao ler a cópia local.' : index ? 'Cópia removida.' : 'Abrindo cópia…'}
  </div>
  return <ArchiveContext.Provider value={offline}>
    <Panel {...panel} active loadInBackground={false} load={noop} observePage={noop} snapshot={thread}>
      {({ viewport, unread, resumeAt }) => <>
        <header className="toolbar reader-header archive-header">
          <div>
            <button className="text-link" onClick={back}>‹ Salvos</button> · <strong>/{entry.board}/ #{entry.postId ?? entry.threadId}</strong>
            <div className="muted">Cópia local{entry.complete ? '' : ' parcial'} · {date(entry.updatedAt)}</div>
          </div>
          <div className="compact-controls">
            {unread !== undefined && <button className="icon-button" title="Próximo post não lido" onClick={() => actions.open(archiveId, unread)}><Icon name="down" /></button>}
            {!single && <label className="tree-checkbox"><input type="checkbox" checked={reader.threaded} onChange={() => toggleTree(viewport.current)} />Modo árvore</label>}
            <button className="secondary" onClick={() => online(entry, true)}>Responder online</button>
            <Menu label="Opções da cópia local">{close => <>
              <MenuAction icon="external" onClick={() => { close(); online(entry) }}>Abrir original</MenuAction>
              {!single && <>
                <MenuAction icon="refresh" onClick={() => { close(); void archive.refresh(entry) }}>Atualizar arquivo</MenuAction>
                <Auto entry={entry} archive={archive} />
              </>}
            </>}</Menu>
          </div>
          <MediaStatus entry={entry} archive={archive} />
        </header>
        <div className="content reader-content">
          {thread && <ThreadPosts {...reader} thread={thread} unread={unread} resumeAt={resumeAt} viewport={viewport}
            preview={noop} onDelete={noop} lookupThread={target => tabKey(target) === tabKey(entry) ? thread : undefined}
            lookup={quote => tabKey(quote) === tabKey(entry) && actions.find(quote) ? posts.get(quote.postId) : undefined}
            follow={(quote, background) => {
              const key = tabKey(quote) === tabKey(entry) && posts.has(quote.postId) ? archiveId : actions.find(quote)
              if (key) actions.open(key, quote.postId, background)
            }}
            quotePost={(post, selection) => online(entry, true, post, selection)} />}
        </div>
        <ScrollButtons viewport={viewport} active />
      </>}
    </Panel>
  </ArchiveContext.Provider>
}
