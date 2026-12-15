import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BoardPage, Post, Quote, Result, Thread, ThreadSummary } from '../shared/domain'
import { postElementId, reconcileThread, tabKey, type Position, type Target } from './state'

export async function request<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
  try { return await operation() }
  catch { return { ok: false, error: 'Não foi possível comunicar com o cliente.' } }
}

export interface PanelState {
  data?: Thread | ThreadSummary[]
  boardPage?: BoardPage
  busy: boolean
  error: string
  unread?: number
  refresh: () => void
  jumpUnread: () => void
  viewport: React.RefObject<HTMLDivElement | null>
}

export function Panel({ target, active, loadInBackground, interval, revision, errorRetry, position, jump, consumeJump, save, onUnread, onSnapshot, children, boardPageNumber, positionKey, sharedCatalog, sharedCatalogBusy, sharedCatalogError, loadCatalog }: {
  target: Target; active: boolean; loadInBackground: boolean; interval: number; revision?: number; errorRetry?: number; position?: Position; jump?: number
  consumeJump: () => void; save: (key: string, position: Position) => void
  onUnread: (key: string, count: number) => void; onSnapshot: (key: string, data: Thread | ThreadSummary[]) => void
  children: (state: PanelState) => ReactNode
  boardPageNumber?: number; positionKey?: string
  sharedCatalog?: ThreadSummary[]; sharedCatalogBusy?: boolean; sharedCatalogError?: string
  loadCatalog?: (board: string, force?: boolean) => Promise<Result<ThreadSummary[]>>
}) {
  const key = tabKey(target)
  const { board, threadId } = target
  const [localData, setData] = useState<Thread | ThreadSummary[]>()
  const [boardPage, setBoardPage] = useState<BoardPage>()
  const traditional = threadId === undefined && boardPageNumber !== undefined
  const shared = !traditional && threadId === undefined && !!loadCatalog
  const data = shared ? sharedCatalog : localData
  const ready = traditional ? !!boardPage : !!data
  const [localBusy, setBusy] = useState(false)
  const [localError, setError] = useState('')
  const busy = shared ? localBusy || !!sharedCatalogBusy : localBusy
  const error = shared ? sharedCatalogError ?? localError : localError
  const [notice, setNotice] = useState('')
  const [read, setRead] = useState(position?.read ?? 0)
  const viewport = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  const wasActive = useRef(false)
  const inFlight = useRef(false)
  const initialAttempt = useRef(false)
  const cooldown = useRef(0)
  const failures = useRef(0)
  const requestGeneration = useRef(0)
  const latestRevision = useRef(revision)
  const latestErrorRetry = useRef(errorRetry)
  const savedPosition = useRef(position)
  const frame = useRef(0)
  const thread = data && !Array.isArray(data) ? data : undefined
  const unread = useMemo(() => thread?.replies.filter(post => post.id > read) ?? [], [thread, read])

  const refresh = useCallback(async (automatic = false, force = true) => {
    if (inFlight.current) return
    if (!shared && Date.now() < cooldown.current) {
      if (!automatic) setError('Aguarde o intervalo indicado pelo servidor antes de tentar novamente.')
      return
    }
    inFlight.current = true
    const generation = ++requestGeneration.current
    setBusy(true)
    setError('')
    const result: Result<Thread | ThreadSummary[] | BoardPage> = traditional
      ? await request(() => window.chan.boardPage(board, boardPageNumber!))
      : threadId === undefined
        ? await (loadCatalog ? loadCatalog(board, force) : request(() => window.chan.catalog(board)))
        : await request(() => window.chan.thread(board, threadId))
    if (requestGeneration.current !== generation) return
    inFlight.current = false
    setBusy(false)
    if (result.ok) {
      const incoming = result.value
      failures.current = 0
      cooldown.current = 0
      if (!Array.isArray(incoming) && 'threads' in incoming) {
        if (!traditional || incoming.board !== board || incoming.page !== boardPageNumber) {
          setError('A resposta não corresponde à página solicitada.')
          return
        }
        setBoardPage(incoming)
      } else {
        if (!loadCatalog || threadId !== undefined) setData(previous => Array.isArray(incoming) ? incoming
          : reconcileThread(previous && !Array.isArray(previous) ? previous : undefined, incoming))
        if (!Array.isArray(incoming)) setRead(value => Math.max(value, incoming.op.id))
      }
    } else {
      setError(result.error)
      failures.current++
      cooldown.current = Date.now() + Math.max(result.retryAfterMs ?? 0, Math.min(300000, 5000 * 2 ** failures.current))
    }
  }, [board, threadId, traditional, boardPageNumber, loadCatalog, shared])

  useEffect(() => () => {
    requestGeneration.current++
    inFlight.current = false
    cancelAnimationFrame(frame.current)
  }, [])

  useEffect(() => {
    if ((!active && !loadInBackground) || initialAttempt.current) return
    initialAttempt.current = true
    void refresh(false, false)
  }, [active, loadInBackground, refresh])

  useEffect(() => {
    if (latestRevision.current === revision || inFlight.current) return
    latestRevision.current = revision
    void refresh()
  }, [busy, revision, refresh])

  useEffect(() => {
    if (!errorRetry || latestErrorRetry.current === errorRetry || inFlight.current) return
    latestErrorRetry.current = errorRetry
    if (!error && (ready || (!active && !loadInBackground))) return
    failures.current = 0
    cooldown.current = 0
    void refresh()
  }, [active, busy, ready, error, errorRetry, loadInBackground, refresh])

  useEffect(() => {
    if (!data || (Array.isArray(data) && loadCatalog)) return
    onSnapshot(key, data)
  }, [data, key, onSnapshot, loadCatalog])

  useEffect(() => {
    if (threadId !== undefined) onUnread(key, unread.length)
  }, [key, onUnread, threadId, unread.length])

  useEffect(() => {
    if (!interval || threadId === undefined || !initialAttempt.current) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        if (document.visibilityState === 'visible') void refresh(true)
        schedule()
      }, interval * (active ? 1000 : 2000) + (active ? 0 : 1000 + threadId % 4000))
    }
    schedule()
    return () => clearTimeout(timer)
  }, [active, interval, loadInBackground, refresh, threadId])

  const getPost = (id: number) => viewport.current?.querySelector<HTMLElement>('#' + postElementId(id))

  function capture() {
    const element = viewport.current
    if (!active || !element || !restored.current) return
    const bounds = element.getBoundingClientRect()
    const visibleTop = element.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? bounds.top
    const nodes = element.querySelectorAll<HTMLElement>('[data-post]')
    let anchor: number | undefined
    let offset: number | undefined
    let seen = savedPosition.current?.read ?? read
    for (const node of nodes) {
      const rect = node.getBoundingClientRect()
      if (rect.bottom <= visibleTop) continue
      if (rect.top >= bounds.bottom) break
      const id = Number(node.dataset.post)
      if (anchor === undefined) { anchor = id; offset = rect.top - bounds.top }
      if (rect.bottom <= bounds.bottom + 1) seen = Math.max(seen, id)
    }
    const next = { top: element.scrollTop, anchor, offset, read: seen }
    savedPosition.current = next
    setRead(value => Math.max(value, seen))
    save(positionKey ?? key, next)
  }

  function captureSoon() {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(capture)
  }

  useLayoutEffect(() => {
    if (!active) {
      wasActive.current = false
      return
    }
    if (!ready || wasActive.current || !viewport.current) return
    wasActive.current = true
    const element = viewport.current
    const last = savedPosition.current
    if (last) {
      const node = last.anchor === undefined ? undefined : getPost(last.anchor)
      element.scrollTop = node
        ? element.scrollTop + node.getBoundingClientRect().top - element.getBoundingClientRect().top - (last.offset ?? 0)
        : last.top
    }
    restored.current = true
    captureSoon()
  })

  function jumpTo(id: number) {
    const post = getPost(id)
    const element = viewport.current
    if (!post || !element) return false
    post.focus({ preventScroll: true })
    const top = element.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? element.getBoundingClientRect().top
    element.scrollTop += post.getBoundingClientRect().top - top - 8
    return true
  }

  useLayoutEffect(() => {
    if (!active || jump === undefined || !thread) return
    if (!getPost(jump) && (inFlight.current || latestRevision.current !== revision)) return
    if (jumpTo(jump)) {
      setNotice('')
      consumeJump()
      return
    }
    const retry = requestAnimationFrame(() => {
      setNotice(jumpTo(jump) ? '' : 'O post #' + jump + ' não está neste fio.')
      consumeJump()
    })
    return () => cancelAnimationFrame(retry)
  }, [active, busy, jump, revision, thread, consumeJump])

  return <div className="panel" hidden={!active} ref={viewport} onScroll={captureSoon}>
    {notice && <p className="feedback" role="status">{notice}</p>}
    {children({ data, boardPage, busy, error, unread: unread[0]?.id, viewport, refresh: () => { void refresh() },
      jumpUnread: () => { if (unread[0]) jumpTo(unread[0].id) } })}
  </div>
}

export function lookupPost(snapshots: Record<string, Thread | ThreadSummary[]>, quote: Quote): Post | undefined {
  const value = snapshots[tabKey(quote)]
  if (!value || Array.isArray(value)) return undefined
  return quote.postId === value.op.id ? value.op : value.replies.find(post => post.id === quote.postId)
}
