import { createContext, useEffect, useState } from 'react'
import type { Post, Thread, ThreadSummary } from '../shared/domain'

export const MediaRecoveryContext = createContext(0)

export type Target = { board: string; threadId?: number }
export type Tab = Target & { pinned?: boolean }
export type Position = { top: number; anchor?: number; offset?: number; read?: number }
export type Saved = { target: Target; post?: number; label: string }
export type Sort = 'activity' | 'created' | 'replies' | 'attachments'

export const tabKey = ({ board, threadId }: Target) => board + ':' + (threadId ?? '')
export const savedKey = ({ target, post }: Saved) => tabKey(target) + ':' + (post ?? '')
export const postElementId = (id: number) => 'post-' + id

export const HideImagesContext = createContext(false)
export const DownloadFeedbackContext = createContext<(message: string, error?: boolean) => void>(() => {})

export function useLocal<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem('chan.v2.' + key)
      return raw === null ? initial : JSON.parse(raw) as T
    } catch { return initial }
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
  const score = (item: ThreadSummary) => {
    if (sort === 'replies') return item.replies ?? 0
    if (sort === 'attachments') return item.attachmentCount
    return (sort === 'created' ? item.op.timestamp : item.activity) ?? 0
  }
  return items.filter(item => !suppressed.has(key(item))
    && (!match || [item.id, item.op.author, item.op.subject, item.op.comment.map(part => part.text).join('')]
      .join(' ').toLocaleLowerCase('pt-BR').includes(match)))
    .sort((a, b) => Number(pinned.has(key(b))) - Number(pinned.has(key(a))) || score(b) - score(a) || b.id - a.id)
}

export function reconcileThread(previous: Thread | undefined, incoming: Thread): Thread {
  if (!previous || previous.id !== incoming.id || previous.board !== incoming.board) return incoming
  const byId = new Map<number, Post>([previous.op, ...previous.replies].map(post => [post.id, post]))
  const reuse = (post: Post) => {
    const old = byId.get(post.id)
    return old && JSON.stringify(old) === JSON.stringify(post) ? old : post
  }
  const op = reuse(incoming.op)
  const replies = incoming.replies.map(reuse)
  return op === previous.op && replies.length === previous.replies.length
    && replies.every((post, index) => post === previous.replies[index]) ? previous : { ...incoming, op, replies }
}

export const minimumInterval = 15
