import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BoardPage, Post, Quote, Result, Thread, ThreadSummary } from '../shared/domain'
import { firstVisiblePost, postElementId, tabKey, type Position, type Target } from './state'

export async function request<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
  try { return await operation() }
  catch { return { ok: false, error: 'Não foi possível comunicar com o cliente.' } }
}

export interface PanelState {
  data?: Thread | ThreadSummary[]
  boardPage?: BoardPage
  replyBlocks: Record<string, string>
  onAvailability: (id: string, reason: string) => void
  busy: boolean
  error: string
  unread?: number
  resumeAt?: number
  refresh: () => void
  jumpUnread: () => void
  viewport: React.RefObject<HTMLDivElement | null>
}

export function Panel({ target, active, loadInBackground, revision, errorRetry, position, markRead, jump, consumeJump, save, flush, onUnread, children,
  boardPageNumber, positionKey, className, waitForContent, snapshot, loading, failure, load, observePage }: {
  target: Target; active: boolean; loadInBackground: boolean; revision?: number; errorRetry?: number; position?: Position; markRead?: number; jump?: number
  flush: () => void; consumeJump: (key: string) => void; save: (key: string, position: Position) => void
  onUnread: (key: string, count: number) => void
  children: (state: PanelState) => ReactNode
  boardPageNumber?: number; positionKey?: string; className?: string
  snapshot?: Thread | ThreadSummary[]; waitForContent?: boolean; loading?: boolean; failure?: string
  load: (target: Target, force?: boolean) => void; observePage: (page: BoardPage) => void
}) {
  const key = tabKey(target)
  const { board, threadId } = target
  const [boardPage, setBoardPage] = useState<BoardPage>()
  const [replyBlocks, setReplyBlocks] = useState<Record<string, string>>({})
  const onAvailability = useCallback((id: string, reason: string) => {
    setReplyBlocks(previous => (previous[id] ?? '') === reason ? previous : { ...previous, [id]: reason })
  }, [])
  const traditional = boardPageNumber !== undefined
  const data = traditional ? undefined : snapshot
  const ready = traditional ? !!boardPage : !!data && !(waitForContent && position?.top)
  const [localBusy, setBusy] = useState(false)
  const [localError, setError] = useState('')
  const busy = traditional ? localBusy : !!loading
  const error = traditional ? localError : failure ?? ''
  const [notice, setNotice] = useState('')
  const [read, setRead] = useState(() => new Set(position?.seen))
  const legacyRead = position?.read ?? 0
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
  // A paginação local troca a coleção sem desmontar a caixa de pesquisa.
  const previousKey = useRef(positionKey)
  useLayoutEffect(() => {
    if (previousKey.current === positionKey) return
    previousKey.current = positionKey
    savedPosition.current = position ?? { top: 0 }
    restored.current = wasActive.current = false
  }, [positionKey, position])
  const frame = useRef(0)
  const thread = data && !Array.isArray(data) ? data : undefined
  const unread = useMemo(() => thread?.replies.filter(post => post.id > legacyRead && !read.has(post.id)) ?? [], [thread, legacyRead, read])

  // Fixar antes da primeira captura de visibilidade. Na primeira visita
  // só há uma fronteira depois de colocar o fio em dia.
  const wasCurrent = useRef(!!position)
  const [resumeAt, setResumeAt] = useState<number>()
  useLayoutEffect(() => {
    if (!thread) return
    if (!unread.length) setResumeAt(undefined)
    else if (wasCurrent.current) setResumeAt(unread[0].id)
    wasCurrent.current = !unread.length
  }, [thread, unread])

  const lastMark = useRef(markRead)
  useLayoutEffect(() => {
    if (!thread || lastMark.current === markRead) return
    lastMark.current = markRead
    const seen = new Set(savedPosition.current?.seen)
    for (const post of thread.replies) seen.add(post.id)
    const next = { top: 0, ...savedPosition.current, seen: [...seen] }
    savedPosition.current = next
    setRead(seen)
    save(key, next)
    flush()
  }, [key, markRead, save, flush, thread])

  const refresh = useCallback(async (force = true) => {
    if (!traditional) return load({ board, threadId }, force)
    if (inFlight.current || Date.now() < cooldown.current) return
    inFlight.current = true
    const generation = ++requestGeneration.current
    setBusy(true)
    const result = await request(() => window.chan.boardPage(board, boardPageNumber))
    if (requestGeneration.current !== generation) return
    inFlight.current = false
    setBusy(false)
    if (result.ok) {
      const incoming = result.value
      failures.current = cooldown.current = 0
      if (incoming.board !== board || incoming.page !== boardPageNumber) {
        setError('A resposta não corresponde à página solicitada.')
        return
      }
      setError('')
      setReplyBlocks({})
      setBoardPage(incoming)
      observePage(incoming)
    } else {
      setError(result.error)
      failures.current++
      cooldown.current = Date.now() + Math.max(result.retryAfterMs ?? 0, Math.min(300000, 5000 * 2 ** failures.current))
    }
  }, [board, threadId, traditional, boardPageNumber, load, observePage])

  useEffect(() => () => {
    requestGeneration.current++
    inFlight.current = false
    cancelAnimationFrame(frame.current)
  }, [])

  useEffect(() => {
    if ((!active && !loadInBackground) || initialAttempt.current) return
    initialAttempt.current = true
    void refresh(false)
  }, [active, loadInBackground, refresh])

  useEffect(() => {
    if (latestRevision.current === revision || busy || inFlight.current) return
    latestRevision.current = revision
    void refresh()
  }, [busy, revision, refresh])

  useEffect(() => {
    if (!errorRetry || latestErrorRetry.current === errorRetry || busy || inFlight.current) return
    latestErrorRetry.current = errorRetry
    if (!error && (ready || (!active && !loadInBackground))) return
    failures.current = 0
    cooldown.current = 0
    void refresh()
  }, [active, busy, ready, error, errorRetry, loadInBackground, refresh])

  useEffect(() => {
    if (thread) onUnread(key, unread.length)
  }, [key, onUnread, thread, unread.length])

  const getPost = (id: number) => viewport.current?.querySelector<HTMLElement>('#' + postElementId(id))

  function capture() {
    const element = viewport.current
    if (!active || document.hidden || document.documentElement.hasAttribute('data-theme-preview') || !element || element.hidden || !restored.current) return
    const last = savedPosition.current
    const top = element.scrollTop
    if (Array.isArray(data)) {
      if (last?.top !== top) {
        savedPosition.current = { top }
        save(positionKey ?? key, savedPosition.current)
      }
      return
    }
    const bounds = element.getBoundingClientRect()
    const visibleTop = element.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? bounds.top
    const nodes = element.getElementsByClassName('post')
    let anchor: number | undefined
    let offset: number | undefined
    let seen = read
    for (let i = firstVisiblePost(nodes, visibleTop); i < nodes.length; i++) {
      const node = nodes[i] as HTMLElement
      const rect = node.getBoundingClientRect()
      if (rect.bottom <= visibleTop) continue
      if (rect.top >= bounds.bottom) break
      const id = Number(node.dataset.post)
      if (anchor === undefined) { anchor = id; offset = rect.top - bounds.top }
      if (thread && rect.bottom <= bounds.bottom + 1 && id > legacyRead && !seen.has(id)) {
        if (seen === read) seen = new Set(read)
        seen.add(id)
      }
    }
    if (seen === read && last?.top === top && last.anchor === anchor && last.offset === offset) return
    const next = { top, anchor, offset, read: legacyRead, seen: seen === read ? last?.seen : [...seen] }
    savedPosition.current = next
    if (seen !== read) setRead(seen)
    save(positionKey ?? key, next)
  }

  function captureSoon() {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(capture)
  }

  function scroll() {
    cancelAnimationFrame(frame.current)
    capture()
  }

  useLayoutEffect(() => {
    if (!active) return
    return () => {
      cancelAnimationFrame(frame.current)
      flush()
    }
  }, [active, flush])

  const content = boardPage ?? data
  const previous = useRef(content)
  useLayoutEffect(() => {
    if (active && ready) {
      document.addEventListener('visibilitychange', captureSoon)
      return () => document.removeEventListener('visibilitychange', captureSoon)
    }
  })
  useLayoutEffect(() => {
    if (!active) {
      wasActive.current = false
      return
    }
    if (!ready || !viewport.current || (wasActive.current && previous.current === content)) return
    previous.current = content
    if (wasActive.current && Array.isArray(data)) return
    wasActive.current = true
    const element = viewport.current
    if (Array.isArray(data)) element.dataset.catalog = ''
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
    if (!active || jump === undefined) return
    if (!thread) {
      if (error && !busy) consumeJump(key)
      return
    }
    if (!getPost(jump) && (busy || inFlight.current || latestRevision.current !== revision)) return
    if (jumpTo(jump)) {
      setNotice('')
      consumeJump(key)
      return
    }
    const retry = requestAnimationFrame(() => {
      setNotice(jumpTo(jump) ? '' : 'Post #' + jump + ' indisponível nesta leitura.')
      consumeJump(key)
    })
    return () => cancelAnimationFrame(retry)
  }, [active, busy, error, jump, key, revision, thread, consumeJump])

  return <div className={className ? 'panel ' + className : 'panel'} hidden={!active} inert={!active} ref={viewport} onScroll={scroll}>
    {notice && <p className="feedback" role="status">{notice}</p>}
    {children({ data, boardPage, replyBlocks, onAvailability, busy, error, resumeAt, unread: unread[0]?.id, viewport, refresh: () => { void refresh() },
      jumpUnread: () => { if (unread[0]) jumpTo(unread[0].id) } })}
  </div>
}

export function lookupPost(snapshots: Record<string, Thread | ThreadSummary[]>, quote: Quote): Post | undefined {
  const value = snapshots[tabKey(quote)]
  if (!value || Array.isArray(value)) return undefined
  return quote.postId === value.op.id ? value.op : value.replies.find(post => post.id === quote.postId)
}
