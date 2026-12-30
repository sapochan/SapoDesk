import type { PersonalPost } from './composer'
import type { Post, Quote, Thread } from './domain'
import { boardCode, postNumber } from './site'
import { tabKey, type Snapshot, type Target } from './updates'

type Ranges = [number, number][]
export type Context = Quote & { excerpt: string; links?: Ranges; thumb?: string; youtube?: string; mediaKey?: string }
export type Notification = {
  kind: 'quote' | 'thread' | 'board'
  source: Context
  mine?: Context
  title: string
  titleLinks?: Ranges
  time: number
  read: boolean
  count: number
  unavailable?: boolean
}
export type Bell = { target: Target; cursor?: number }
export type Inbox = { items: Notification[]; seen: string[]; bells: Bell[]; stopped?: string[] }

export function monitoring(own: PersonalPost[], bells: Bell[], stopped: string[] = []) {
  const targets = new Map<string, Target>()
  const skip = new Set(stopped)
  function add(target: Target, catalog: boolean) {
    try {
      boardCode(target.board)
      if (!catalog && postNumber(target.threadId) !== target.threadId) return
      const key = tabKey(target)
      if (!skip.has(key)) targets.set(key, catalog ? { board: target.board } : { board: target.board, threadId: target.threadId })
    } catch { /* Referência local inválida não deve gerar polling. */ }
  }
  for (const post of own) if (!post.deleted) add(post, false)
  for (const { target } of bells) add(target, target?.threadId === undefined)
  return [...targets.values()]
}

export function stopMonitoring(state: Inbox, target: Target): Inbox {
  const key = tabKey(target)
  if (state.stopped?.includes(key)) return state
  return { ...state, stopped: [...state.stopped ?? [], key], bells: state.bells.filter(item => tabKey(item.target) !== key) }
}

function resume(state: Inbox, target: Target): Inbox {
  const key = tabKey(target)
  return state.stopped?.includes(key) ? { ...state, stopped: state.stopped.filter(item => item !== key) } : state
}

function highest(data: Snapshot) {
  return (Array.isArray(data) ? data : data.replies).reduce((max, item) => Math.max(max, item.id), Array.isArray(data) ? 0 : data.id)
}

export function toggleBell(state: Inbox, target: Target, data?: Snapshot): Inbox {
  const others = state.bells.filter(bell => tabKey(bell.target) !== tabKey(target))
  if (others.length === state.bells.length) others.push({
    target: { board: target.board, threadId: target.threadId }, cursor: data && highest(data),
  })
  return { ...resume(state, target), bells: others }
}

// O texto do link pode ser uma palavra comum. Conservar apenas seus limites,
// sem carregar URLs ou HTML na cópia curta da notificação.
function excerpt(post: Post, limit: number) {
  let text = ''
  const links: Ranges = []
  for (const part of post.comment) {
    let piece = part.styles?.includes('spoiler') ? '[spoiler]' : part.text.replace(/\s+/g, ' ')
    if (!text || text.endsWith(' ')) piece = piece.trimStart()
    piece = piece.slice(0, limit - text.length)
    if (piece && (part.href || part.quote)) links.push([text.length, text.length + piece.length])
    text += piece
    if (text.length >= limit) break
  }
  return { excerpt: text.trimEnd() || post.subject.slice(0, limit), links: links.length ? links : undefined }
}

function heading(op: Post) {
  if (op.subject) return { title: op.subject.slice(0, 100) }
  const summary = excerpt(op, 100)
  return { title: summary.excerpt, titleLinks: summary.links }
}

export function present(text: string, links: Ranges | undefined, display: (value: string) => string) {
  if (!links) return display(text)
  let start = 0
  let result = ''
  for (const [a, b] of links) {
    result += display(text.slice(start, a)) + text.slice(a, b)
    start = b
  }
  return result + display(text.slice(start))
}

// Antes a posição mudava quando o parser descartava um arquivo removido.
export function stableMediaKey(key: string) {
  return key.replace(/^([^:]+:\d+:\d+:)\d+:/, '$1file:')
}

export function attachmentKey(target: Target, post: number, _index: number, file: { url: string; originalUrl?: string }) {
  return tabKey(target) + ':' + post + ':file:' + (file.originalUrl ?? file.url)
}

export function embedKey(target: Target, post: number, embed: NonNullable<Post['embed']>) {
  return tabKey(target) + ':' + post + ':' + embed.provider + ':' + embed.id
}

function context(board: string, threadId: number, post: Post): Context {
  const target = { board, threadId, postId: post.id }
  const index = post.attachments.findIndex(file => file.thumbnail && !file.spoiler)
  const file = post.attachments[index]
  if (!file && post.embed?.provider === 'youtube' && !post.embed.spoiler) {
    return { ...target, ...excerpt(post, 200), youtube: post.embed.id, mediaKey: embedKey(target, post.id, post.embed) }
  }
  return { ...target, ...excerpt(post, 200), thumb: file?.thumbnail,
    mediaKey: file && attachmentKey(target, post.id, index, file) }
}

export function availability(state: Inbox, target: Target, thread?: Thread) {
  if (!state.items.some(item => tabKey(item.source) === tabKey(target))) return state
  const ids = thread && new Set([thread.id, ...thread.replies.map(post => post.id)])
  let changed = false
  const items = state.items.map(item => {
    if (tabKey(item.source) !== tabKey(target)) return item
    const unavailable = !ids?.has(item.source.postId)
    if (unavailable === !!item.unavailable) return item
    changed = true
    return { ...item, unavailable }
  })
  return changed ? { ...state, items } : state
}

// Board pages are partial. They can supply quotes but never move a bell cursor.
export function receive(state: Inbox, own: PersonalPost[], target: Target, data: Snapshot, now: number, partial = false): Inbox {
  const key = tabKey(target)
  if (!partial) state = resume(state, target)
  const bell = !partial && state.bells.find(item => tabKey(item.target) === key)
  if (!partial && !Array.isArray(data)) state = availability(state, target, data)
  if (!bell && !own.length) return state
  const authors = new Map(own.map(post => [post.board + ':' + post.postId, post]))
  const seen = new Set(state.seen)
  const items = [...state.items]
  const fresh: { post: Post; id: number; op: Post }[] = []
  const board = target.board
  function inspect(post: Post, id: number, op: Post) {
    const postKey = board + ':' + post.id
    if (authors.get(postKey)?.threadId === id || seen.has(postKey)) return
    for (const { quote } of post.comment) {
      if (!quote) continue
      const record = authors.get(quote.board + ':' + quote.postId)
      if (!record || record.threadId !== quote.threadId || record.deleted || (post.timestamp !== null && post.timestamp + 1000 < record.date)) continue
      const original = !Array.isArray(data) && record.board === board && record.threadId === id
        ? record.postId === id ? op : data.replies.find(item => item.id === record.postId) : undefined
      const mine = original ? context(board, id, original) : {
        board: record.board, threadId: record.threadId, postId: record.postId, excerpt: record.excerpt.slice(0, 200),
      }
      items.unshift({ kind: 'quote', ...heading(op), mine, source: context(board, id, post), count: 1, time: post.timestamp ?? now, read: false })
      seen.add(postKey)
      return
    }
    if (bell && bell.cursor !== undefined && post.id > bell.cursor && (Array.isArray(data) || post.id !== id)) {
      fresh.push({ post, id, op })
    }
  }
  if (Array.isArray(data)) {
    for (const item of data) inspect(item.op, item.id, item.op)
  } else {
    inspect(data.op, data.id, data.op)
    for (const post of data.replies) inspect(post, data.id, data.op)
  }
  if (fresh.length) {
    const kind = Array.isArray(data) ? 'board' : 'thread'
    const index = items.findIndex(item => item.kind === kind && !item.read && item.source.board === board
      && (kind === 'board' || item.source.threadId === target.threadId))
    const first = fresh.sort((a, b) => a.post.id - b.post.id)[0]
    const group = index < 0 ? { kind, source: context(board, first.id, first.post), ...heading(first.op), count: 0, read: false }
      : items.splice(index, 1)[0]
    items.unshift({ ...group, kind, count: group.count + fresh.length, time: now })
  }
  const cursor = bell ? Math.max(bell.cursor ?? 0, highest(data)) : 0
  const moved = bell && cursor !== bell.cursor
  if (!moved && seen.size === state.seen.length && !fresh.length) return state
  return {
    ...state,
    items: items.sort((a, b) => b.time - a.time).slice(0, 300),
    seen: [...seen],
    bells: moved ? state.bells.map(item => item === bell ? { ...item, cursor } : item) : state.bells,
  }
}
