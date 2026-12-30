import type { Post, Result, Thread } from './domain'
import { ROOT } from './site'

export interface ArchiveSave {
  thread: Thread
  postId?: number // Para um post avulso, thread.op pode ser o próprio post.
  complete: boolean
  originals: boolean
  youtube: boolean
  // IDs retornados pelo servidor quando o cliente mescla posts disponíveis na tela.
  observed?: number[]
  existingOnly?: boolean
  automatic?: boolean
}

export interface ArchiveEntry {
  key: string
  origin: string
  board: string
  threadId: number
  postId?: number
  postIds: number[]
  address: string
  title: string
  excerpt: string
  thumbnail?: string
  thumbnailKey?: string
  thumbnailPostId?: number
  timestamp: number | null
  savedAt: number
  updatedAt: number
  originals: boolean
  auto: boolean
  complete: boolean
  pending: number
  total: number
  running: boolean
  error?: string
}

export interface ArchiveIndex {
  entries: ArchiveEntry[]
  bytes: number
  warning?: string
}

export function archiveKey(board: string, threadId: number, postId?: number) {
  return ROOT + encodeURIComponent(board) + '/' + threadId + (postId ? '#' + postId : '')
}

export interface ArchiveClient {
  archiveSave(input: ArchiveSave): Promise<Result<ArchiveEntry>>
  archiveObserve(board: string, threadId: number, ids: number[]): Promise<Result<void>>
  archiveExtract(key: string, postId: number): Promise<Result<ArchiveEntry>>
  archiveList(search?: string): Promise<Result<ArchiveIndex>>
  archiveRead(key: string): Promise<Result<Thread>>
  archiveRemove(keys: string[]): Promise<Result<void>>
  archiveCancel(key: string): Promise<Result<void>>
  archiveRetry(key: string, youtube: boolean): Promise<Result<void>>
  archiveCovers(enabled: boolean): Promise<Result<void>>
  archiveAuto(key: string, enabled: boolean): Promise<Result<void>>
  archiveEvents(handler: () => void): () => void
}

export function preservePost(old: Post, received: Post, complete: boolean) {
  // Uma prévia pode conter texto truncado ou menos arquivos.
  const attachments = [...old.attachments]
  for (const file of received.attachments) {
    if (!attachments.some(item => item.url === file.url)) attachments.push(file)
  }
  const length = (p: Post) => p.comment.reduce((sum, segment) => sum + segment.text.length, 0)
  return {
    ...old, estadobola: old.estadobola ?? received.estadobola, attachments, comment: !complete && length(received) > length(old) ? received.comment : old.comment,
    embed: old.embed ?? received.embed, embedded: old.embedded || received.embedded,
    subject: old.subject || received.subject, authorId: old.authorId || received.authorId,
    tripcode: old.tripcode || received.tripcode, timestamp: old.timestamp ?? received.timestamp,
  }
}

// A versão recebida pode ter perdido anexos ou posts enquanto o usuário
// lia a aba. Manter os IDs observados separados da união usada para leitura.
export function captureThread(current: Thread | undefined, fallback?: Thread) {
  const thread = current ?? fallback
  if (!thread) return
  const observed = current && [current.id, ...current.replies.map(post => post.id)]
  const complete = !!current && (current.replies.length !== 50 || current.countConfirmed === true)
  if (!current || !fallback || current === fallback || fallback.board !== current.board || fallback.id !== current.id) {
    return { thread, complete, observed }
  }
  const replies = new Map(current.replies.map(post => [post.id, post]))
  for (const post of fallback.replies) {
    const incoming = replies.get(post.id)
    replies.set(post.id, incoming ? preservePost(incoming, post, false) : post)
  }
  return {
    thread: { ...current, op: preservePost(current.op, fallback.op, false), replies: [...replies.values()] },
    complete, observed,
  }
}
