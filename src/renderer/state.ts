import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tabKey, type Target } from '../shared/updates'
import type { ThreadSummary } from '../shared/domain'
export { tabKey, type Target }

export const MediaRecoveryContext = createContext(0)

export type Tab = Target & { pinned?: boolean }
export type Position = { top: number; anchor?: number; offset?: number; read?: number; seen?: number[] }
export type Saved = { target: Target; post?: number; label: string }
export type Sort = 'activity' | 'created' | 'replies' | 'attachments'

export const savedKey = ({ target, post }: Saved) => tabKey(target) + ':' + (post ?? '')
export const postElementId = (id: number) => 'post-' + id

export const ReadingText = createContext((text: string) => text)
export const HideImagesContext = createContext(false)
export const DownloadFeedbackContext = createContext<(message: string, error?: boolean) => void>(() => {})

export function useLocal<T>(key: string, initial: T, onReadError = initial) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem('chan.v2.' + key)
      return raw === null ? initial : JSON.parse(raw) as T
    } catch { return onReadError }
  })
  useEffect(() => {
    try { localStorage.setItem('chan.v2.' + key, JSON.stringify(value)) }
    catch { /* A interface continua disponível com armazenamento cheio ou bloqueado. */ }
  }, [key, value])
  return [value, setValue] as const
}

export function catalogItems(items: ThreadSummary[], query: string, sort: Sort, hidden: Saved[], pins: string[]) {
  const suppressed = new Set(hidden.filter(item => item.post === undefined).map(item => tabKey(item.target)))
  const pinned = new Set(pins)
  const match = query.trim().toLocaleLowerCase('pt-BR')
  const key = (item: ThreadSummary) => tabKey({ board: item.board, threadId: item.id })
  // Sem last_modified, preserve a ordem de bump recebida no catálogo.
  const nativeOrder = sort === 'activity' && items.some(item => item.activity === null)
  const score = (item: ThreadSummary) => {
    if (nativeOrder) return 0
    if (sort === 'replies') return item.replies ?? 0
    if (sort === 'attachments') return item.attachmentCount
    return (sort === 'created' ? item.op.timestamp : item.activity) ?? 0
  }
  return items.filter(item => !suppressed.has(key(item))
    && (!match || [item.id, item.op.author, item.op.subject, item.op.comment.map(part => part.text).join('')]
      .join(' ').toLocaleLowerCase('pt-BR').includes(match)))
    .sort((a, b) => Number(pinned.has(key(b))) - Number(pinned.has(key(a))) || score(b) - score(a) || (sort === 'activity' ? 0 : b.id - a.id))
}

// Conservar a última posição ou rascunho em memória para reaberturas
// imediatas e serializar só após uma pausa ou no máximo a cada dois segundos.
export function useDeferredMap<T>(key: string) {
  const [store] = useState(() => {
    const name = 'chan.v2.' + key
    let values: Record<string, T> = {}
    try {
      const stored = JSON.parse(localStorage.getItem(name) ?? '{}')
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) values = stored
    } catch { /* Perfil indisponível. */ }
    let idle = 0
    let deadline = 0
    let dirty = false
    let failed = false
    const listeners = new Set<() => void>()
    function flush() {
      if (!dirty) return true
      clearTimeout(idle)
      clearTimeout(deadline)
      deadline = 0
      try {
        localStorage.setItem(name, JSON.stringify(values))
        dirty = false
      } catch { /* setItem é atômico. Não remover a versão anterior para liberar espaço. */ }
      if (failed !== dirty) {
        failed = dirty
        listeners.forEach(notify => notify())
      }
      return !dirty
    }
    function save(id: string, value: T) {
      if (values[id] === value) return
      dirty = true
      values[id] = value
      clearTimeout(idle)
      idle = window.setTimeout(flush, 200)
      if (!deadline) deadline = window.setTimeout(flush, 2000)
    }
    return { values, save, flush, failed: () => failed, subscribeError(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    } }
  })
  useEffect(() => {
    const hide = () => { if (document.hidden) store.flush() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', store.flush)
    const leave = (event: BeforeUnloadEvent) => {
      if (!store.flush() && key === 'drafts') {
        event.preventDefault()
        event.returnValue = false
      }
    }
    window.addEventListener('beforeunload', leave)
    return () => {
      store.flush()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', store.flush)
      window.removeEventListener('beforeunload', leave)
    }
  }, [store, key])
  return store
}

// Os artigos estão empilhados em ordem de exibição, inclusive na árvore.
// A coleção viva acompanha ocultações, novos posts e ramos recolhidos.
export function firstVisiblePost(nodes: HTMLCollection, edge: number) {
  let low = 0
  let high = nodes.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (nodes[mid].getBoundingClientRect().bottom <= edge) low = mid + 1
    else high = mid
  }
  return low
}

// Para eventos de linhas memoizadas. Executar a ação do último commit,
// inclusive quando o rascunho ou a aba ativa mudou sem alterar a linha.
export function useEventCallback<A extends unknown[], R>(fn: (...args: A) => R) {
  const current = useRef(fn)
  useLayoutEffect(() => { current.current = fn })
  return useCallback((...args: A) => current.current(...args), [])
}
