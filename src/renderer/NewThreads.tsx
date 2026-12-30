import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { OVERBOARD } from '../shared/catalog'
import { NewThreads, newThreadMinutes, type ThreadHistory } from '../shared/new-threads'
import { tabKey, useDeferredMap, useLocal, type Target } from './state'

export function useNewThreads(visited: Record<string, unknown>, tabs: Target[]) {
  const history = useDeferredMap<ThreadHistory>('thread-history')
  const [tracker] = useState(() => new NewThreads(history, visited))
  const [stored, setMinutes] = useLocal('new-thread-minutes', 30)
  const minutes = newThreadMinutes.includes(stored) ? stored : 30
  useLayoutEffect(() => {
    tracker.configure(minutes)
    document.addEventListener('visibilitychange', tracker.refresh)
    return () => {
      document.removeEventListener('visibilitychange', tracker.refresh)
      tracker.stop()
    }
  }, [tracker, minutes])
  useEffect(() => {
    // As listas antigas não registravam a criação do OP nem a primeira sincronização.
    try {
      localStorage.removeItem('chan.v2.known')
      localStorage.removeItem('chan.v2.new-threads')
    } catch { /* Perfil indisponível. */ }
    for (const tab of tabs) if (tab.threadId !== undefined) tracker.markSeen(tab.board, [tab.threadId])
  }, [])
  return { tracker, minutes, setMinutes }
}

export function NewThreadCount({ tracker, board, overboards }: { tracker: NewThreads; board: string; overboards: string[] }) {
  const subscribe = useCallback((notify: () => void) => {
    const codes = board === OVERBOARD ? overboards : [board]
    const unsubscribe = codes.map(code => tracker.subscribe(tabKey({ board: code }), notify))
    return () => unsubscribe.forEach(stop => stop())
  }, [tracker, board, overboards])
  const count = useSyncExternalStore(subscribe, () => tracker.count(board, overboards))
  return count ? <span className="unread-count" title="Fios novos">{count}</span> : null
}

export function useNewThread(tracker: NewThreads, board: string, id: number) {
  const subscribe = useCallback((notify: () => void) =>
    tracker.subscribe(tabKey({ board, threadId: id }), notify), [tracker, board, id])
  return useSyncExternalStore(subscribe, () => tracker.has(board, id))
}

// Um observador por painel ativo. Só cartões com indicador possuem ref.
// O cabeçalho fixo encobre parte da área de rolagem.
function cardVisibility(tracker: NewThreads) {
  const cards = new Set<HTMLElement>()
  const visible = new Map<HTMLElement, number>()
  let observer: IntersectionObserver | undefined
  let resize: ResizeObserver | undefined
  let timer = 0
  let active = false
  const focused = () => active && !document.hidden && document.hasFocus() && !document.documentElement.hasAttribute('data-theme-preview')

  function schedule() {
    clearTimeout(timer)
    if (visible.size) timer = window.setTimeout(finish, Math.max(0, Math.min(...visible.values()) - performance.now()))
  }
  function record(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      const card = entry.target as HTMLElement
      if (!cards.has(card)) continue
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && entry.intersectionRect.height > 0) {
        if (!visible.has(card)) visible.set(card, entry.time + 2000)
      } else visible.delete(card)
    }
  }
  function finish() {
    if (!observer || !focused()) return
    record(observer.takeRecords())
    const now = performance.now()
    const batch = new Map<string, number[]>()
    for (const [card, deadline] of visible) {
      if (deadline > now) continue
      visible.delete(card)
      const board = card.dataset.board!
      const ids = batch.get(board) ?? []
      ids.push(Number(card.dataset.thread))
      batch.set(board, ids)
    }
    for (const [board, ids] of batch) tracker.markSeen(board, ids)
    schedule()
  }
  function stop() {
    clearTimeout(timer)
    visible.clear()
    observer?.disconnect()
    observer = undefined
    resize?.disconnect()
    resize = undefined
  }
  function start() {
    stop()
    if (!focused()) return
    const root = cards.values().next().value?.closest('.panel, .catalog-pane-scroll')
    if (!root) return
    const header = root.querySelector('.toolbar, .sidebar-catalog-controls')
    const inset = () => header?.getBoundingClientRect().height ?? 0
    const top = inset()
    observer = new IntersectionObserver((entries, source) => {
      if (source !== observer || !focused()) return
      record(entries)
      schedule()
    }, { root, threshold: 0.5, rootMargin: `-${top}px 0px 0px` })
    for (const card of cards) observer.observe(card)
    if (header) {
      resize = new ResizeObserver(() => { if (top !== inset()) start() })
      resize.observe(header)
    }
  }
  return {
    ref(card: HTMLElement | null) {
      if (!card) return
      cards.add(card)
      if (observer) observer.observe(card)
      else start()
      return () => {
        cards.delete(card)
        visible.delete(card)
        observer?.unobserve(card)
        if (!cards.size) stop()
      }
    },
    enable() {
      active = true
      start()
      window.addEventListener('blur', stop)
      window.addEventListener('focus', start)
      document.addEventListener('visibilitychange', start)
      document.addEventListener('theme-preview', start)
      return () => {
        active = false
        stop()
        window.removeEventListener('blur', stop)
        window.removeEventListener('focus', start)
        document.removeEventListener('visibilitychange', start)
        document.removeEventListener('theme-preview', start)
      }
    },
  }
}

export function useCardVisibility(tracker: NewThreads, active: boolean) {
  const [visibility] = useState(() => cardVisibility(tracker))
  useLayoutEffect(() => active ? visibility.enable() : undefined, [active, visibility])
  return visibility.ref
}
