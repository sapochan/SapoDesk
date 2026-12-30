import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { BoardPage, Thread } from '../shared/domain'
import { OVERBOARD } from '../shared/catalog'
import { reconcileOpen, type Updates } from '../shared/updates'
import { firstVisiblePost, postElementId, tabKey, type Saved, type Target } from './state'
import type { NewThreads } from '../shared/new-threads'
import { useCardVisibility, useNewThread } from './NewThreads'
import { Icon } from './ui'

type Entry = BoardPage['threads'][number]
type Mode = 'compact' | 'full' | 'last'
type Expanded = Exclude<Mode, 'compact'>
type BoardActions = {
  tracker: NewThreads
  updates: Updates
  viewport: RefObject<HTMLDivElement | null>
  open: (target: Target, background?: boolean) => void
  onAvailability: (key: string, reason: string) => void
  renderThread: (thread: Thread, omittedNotice: ReactNode, fullThread: Thread | undefined, expanded: boolean) => ReactNode
}

function omittedLabel(count: number | null, media?: number) {
  if (count === null) return 'Respostas recentes'
  if (!count) return 'Todas as respostas'
  return count + (count === 1 ? ' resposta' : ' respostas')
    + (media ? ' e ' + media + (media === 1 ? ' mídia' : ' mídias') : '')
    + (count === 1 && !media ? ' omitida' : ' omitidas')
}

// Capturar só ao trocar o recorte. Se o post sumir, voltar ao controle
// logo abaixo do OP, sem propagar posições pelo estado do aplicativo.
function readingAnchor(panel: HTMLDivElement | null, controls: HTMLDivElement | null) {
  if (!panel || panel.hidden || !controls) return
  const edge = panel.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? panel.getBoundingClientRect().top
  const rect = controls.getBoundingClientRect()
  if (rect.bottom >= edge) {
    // A miniatura do OP muda de tamanho entre a prévia e a leitura.
    // Com o OP já fora do topo, manter os controles no mesmo ponto.
    const op = controls.previousElementSibling
    if (op && op.getBoundingClientRect().top < edge) {
      return () => { panel.scrollTop += controls.getBoundingClientRect().top - rect.top }
    }
    const scroll = panel.scrollTop
    return () => { panel.scrollTop = scroll }
  }
  const posts = panel.getElementsByClassName('post')
  const post = posts[firstVisiblePost(posts, edge)] as HTMLElement | undefined
  if (!post) return
  const top = post.getBoundingClientRect().top
  const owner = post.closest('.board-thread-preview')
  return () => {
    const anchor = post.isConnected ? post : owner?.querySelector('#' + postElementId(Number(post.dataset.post)))
    panel.scrollTop += anchor ? anchor.getBoundingClientRect().top - top : controls.getBoundingClientRect().top - edge - 6
  }
}

// A expansão é local ao fio. A página nunca substitui um snapshot completo
// no leitor e o recorte de 50 nunca passa pelo controle de posts lidos.
function BoardThread({ entry, mixed, updates, viewport, open, onAvailability, renderThread, tracker, observe }: BoardActions & {
  entry: Entry; mixed: boolean; observe: ReturnType<typeof useCardVisibility>
}) {
  const { thread, totalReplies, omittedImages } = entry
  const isNew = useNewThread(tracker, thread.board, thread.id)
  const target = { board: thread.board, threadId: thread.id }
  const controls = useRef<HTMLDivElement>(null)
  const restore = useRef<(() => void) | undefined>(undefined)
  const generation = useRef(0)
  const [mode, setMode] = useState<Mode>('compact')
  const [loaded, setLoaded] = useState<{ entry: Entry; thread: Thread; time: number }>()
  const [pending, setPending] = useState<Expanded>()
  const [failure, setFailure] = useState<{ mode: Expanded; error: string }>()

  function change(next: Mode) {
    restore.current = readingAnchor(viewport.current, controls.current)
    if (next !== 'compact') tracker.markSeen(thread.board, [thread.id])
    else if (loaded?.thread.replies.some(post => post.removedAt)) setLoaded(undefined)
    setMode(next)
    setPending(undefined)
    setFailure(undefined)
  }
  useLayoutEffect(() => {
    restore.current?.()
    restore.current = undefined
  })

  async function expand(next: Expanded, refresh = false) {
    if (!refresh && !failure && loaded?.entry === entry && (mode !== 'compact' || Date.now() - loaded.time < 15000)) {
      change(next)
      return
    }
    const request = ++generation.current
    setFailure(undefined)
    setPending(next)
    const result = await updates.read(target)
    if (generation.current !== request) return
    setPending(undefined)
    if (!result.ok) {
      setFailure({ mode: next, error: result.error })
      if (result.unavailable) onAvailability(tabKey(target), result.error)
      return
    }
    const full = result.value
    if (Array.isArray(full) || full.board !== thread.board || full.id !== thread.id || full.op.id !== thread.id) {
      setFailure({ mode: next, error: 'A resposta não corresponde ao fio solicitado.' })
      return
    }
    // Substituir a prévia inteira, sem concatenar respostas recentes já
    // presentes no fio. Preservar a ordem recebida e os posts inalterados.
    const replies = new Map(full.replies.map(post => [post.id, post]))
    replies.delete(full.id)
    const snapshot = reconcileOpen(loaded?.thread, { ...full, replies: [...replies.values()] }) as Thread
    onAvailability(tabKey(target), thread.locked || snapshot.locked ? 'Fio trancado.' : '')
    setLoaded({ entry, thread: snapshot, time: Date.now() })
    change(next)
  }

  useLayoutEffect(() => {
    // Uma nova página do servidor invalida o cache local. Só atualizar
    // leituras expandidas ou solicitadas explicitamente pelo usuário.
    if (pending || mode !== 'compact') void expand(pending ?? (mode === 'last' ? 'last' : 'full'), true)
    else {
      setLoaded(undefined)
      setFailure(undefined)
    }
    return () => { generation.current++ }
  }, [entry])

  // Em caso de falha durante a atualização, manter a leitura já expandida,
  // mas ao recolher voltar à prévia mais nova e descartar o cache obsoleto.
  const full = mode === 'compact' && loaded?.entry !== entry ? undefined : loaded?.thread
  const current = useMemo(() => {
    if (!full) return thread
    const snapshot = thread.locked && !full.locked ? { ...full, locked: true } : full
    if (mode === 'full') return snapshot
    const limit = mode === 'last' ? 50 : thread.replies.length
    return { ...snapshot, countConfirmed: false, replies: limit ? snapshot.replies.slice(-limit) : [] }
  }, [full, thread, mode])
  const total = full?.replies.length ?? totalReplies
  const omitted = total === null ? null : Math.max(0, total - current.replies.length)
  const media = useMemo(() => {
    if (!full) return omittedImages
    if (!omitted) return
    let count = 0
    for (let index = 0; index < omitted; index++) count += full.replies[index].attachments.length
    return count
  }, [full, omitted, omittedImages])
  const expanded = mode !== 'compact'
  const showToggle = expanded || omitted !== 0
  const showLast = total === null || total > 50
  const notice = <div className="board-omitted" ref={controls}>
    {showToggle && <>
      <button type="button" className="text-link board-toggle" aria-expanded={expanded} disabled={!!pending}
        aria-label={(expanded ? 'Recolher' : 'Expandir') + ' respostas do fio #' + thread.id}
        onClick={() => expanded ? change('compact') : void expand('full')}>{expanded ? '[-]' : '[+]'}</button>{' '}
      {mode === 'last' && omitted ? 'Últimos 50 · ' : ''}{omittedLabel(omitted, media)}{' '}
    </>}
    {showLast && <button type="button" className="text-link board-last" disabled={!!pending}
      onClick={() => void expand(mode === 'last' ? 'full' : 'last')}>{mode === 'last' ? '[Todas]' : '[Últimos 50]'}</button>}
    {(showToggle || showLast) && ' · '}
    <button type="button" className="text-link board-full" onClick={event => open(target, event.ctrlKey || event.metaKey)}
      onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
      onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open(target, true) } }}>Ver fio completo</button>
    {pending && <span role="status"> · Carregando…</span>}
    {failure && <div role="alert">{failure.error}{' '}
      <button type="button" className="text-link board-retry" onClick={() => void expand(failure.mode, true)}>Tentar novamente</button>
    </div>}
  </div>

  return <section ref={isNew ? observe : undefined} className="board-thread-preview" aria-label={'Fio #' + thread.id + (mixed ? ' de /' + thread.board + '/' : '')} data-thread={thread.id} data-board={thread.board} data-thread-key={tabKey(target)} data-mode={mode}>
    {(isNew || mixed || total !== null) && <span className="muted board-thread-heading">
      {isNew && <><strong className="state-label">Novo</strong>{' '}</>}
      {mixed && <strong className="source-board">/{thread.board}/ · #{thread.id}{total !== null ? ' · ' : ''}</strong>}
      {total !== null && <>{total} {total === 1 ? 'resposta' : 'respostas'}</>}
    </span>}
    {renderThread(current, notice, full, expanded)}
  </section>
}

export function BoardView({ data, hidden, busy, active, onPage, ...actions }: BoardActions & {
  data: BoardPage; hidden: Saved[]; busy: boolean; active: boolean
  onPage: (page: number) => void
}) {
  const observe = useCardVisibility(actions.tracker, active)
  const suppressed = new Set(hidden.filter(item => item.post === undefined).map(item => tabKey(item.target)))
  const visible = data.threads.filter(({ thread }) => !suppressed.has(tabKey({ board: thread.board, threadId: thread.id })))
  const pagination = (position: 'top' | 'bottom') => <nav className="board-pagination" aria-label={position === 'top' ? 'Paginação da board' : 'Paginação ao fim da board'}>
    <button type="button" className="secondary" disabled={busy || data.page === 0} onClick={() => onPage(data.page - 1)}><Icon name="back" />Anterior</button>
    <span>Página {data.page + 1}</span>
    <button type="button" className="secondary" disabled={busy || !data.hasNext} onClick={() => onPage(data.page + 1)}>Próxima<Icon name="next" /></button>
  </nav>
  const mixed = data.board === OVERBOARD
  return <section className="board-reading" aria-label={mixed ? 'Overboard' : 'Board /' + data.board + '/'}>
    {pagination('top')}
    {!visible.length && <p className="muted">Nenhum fio visível nesta página.</p>}
    {visible.map(entry => <BoardThread key={tabKey({ board: entry.thread.board, threadId: entry.thread.id })} mixed={mixed} entry={entry} observe={observe} {...actions} />)}
    {pagination('bottom')}
  </section>
}
