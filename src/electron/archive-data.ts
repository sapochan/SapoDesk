import { preservePost, type ArchiveSave } from '../shared/archive'
import type { Attachment, CommentPart, CommentStyle, Post, Quote, Thread } from '../shared/domain'
import { embedLink, parseEmbed } from '../shared/embed'
import { boardCode, boardPath, estadobolaPath, postNumber, ROOT } from '../shared/site'
import { commentLink } from './comment-links'
import { safeColor } from './html'
import { mediaUrl } from './media-origin'

export type Snapshot = {
  thread: Thread
  postId?: number
  complete: boolean
  originals: boolean
  youtube: boolean
  savedAt: number
  updatedAt: number
  auto: boolean
  paused: boolean
  missing: number[]
  address: string
}

export function check(value: unknown): asserts value {
  if (!value) throw new Error('Dados de arquivo inválidos.')
}

function text(value: unknown, limit = 1024 * 1024) {
  check(typeof value === 'string' && value.length <= limit)
  return value
}
const optional = (value?: string) => value === undefined ? undefined : text(value, 8192)
const numeric = (value?: number) => Number.isFinite(value) && value! >= 0 ? value : undefined

function quote(value?: Quote): Quote | undefined {
  if (value) return { board: boardCode(value.board), threadId: postNumber(value.threadId), postId: postNumber(value.postId) }
}

const styles = new Set<CommentStyle>(['bold', 'italic', 'strike', 'underline', 'code', 'spoiler',
  'greentext', 'redtext', 'bluetext', 'heading'])

function part(value: CommentPart): CommentPart {
  const link = commentLink(value.href, ROOT)
  // Só persistir URLs externas reconhecidas pelo parser deste processo.
  const href = link && link.linkProof === value.linkProof ? link.href : undefined
  check(!value.styles || Array.isArray(value.styles) && value.styles.every(style => styles.has(style)))
  return {
    text: text(value.text), quote: quote(value.quote), unavailableQuote: quote(value.unavailableQuote),
    styles: value.styles, color: safeColor(optional(value.color)),
    backgroundColor: safeColor(optional(value.backgroundColor)), href,
  }
}

function attachment(value: Attachment, board: string): Attachment {
  function canonical(address: string, kind: 'src' | 'thumb') {
    const url = mediaUrl(address)
    check(url.pathname.startsWith(boardPath(board) + '/' + kind + '/'))
    return 'chan-media://1500chan' + url.pathname
  }
  check(['image', 'video', 'audio', 'document'].includes(value.kind))
  return {
    name: text(value.name), kind: value.kind, url: canonical(value.url, 'src'),
    thumbnail: value.thumbnail ? canonical(value.thumbnail, 'thumb') : '', spoiler: !!value.spoiler,
    storedName: optional(value.storedName), uploadedName: optional(value.uploadedName),
    format: optional(value.format), size: numeric(value.size), hash: optional(value.hash),
    duration: numeric(value.duration), thumbnailWidth: numeric(value.thumbnailWidth),
    thumbnailHeight: numeric(value.thumbnailHeight), width: numeric(value.width), height: numeric(value.height),
  }
}

// Copiar somente o contrato de leitura, nunca o objeto IPC inteiro, cookies,
// autorização temporária de links ou um caminho fornecido pelo renderer.
function post(value: Post, board: string): Post {
  check(Array.isArray(value.comment) && Array.isArray(value.attachments) && value.attachments.length <= 100)
  let estadobola: Post['estadobola']
  if (value.estadobola) {
    const icon = value.estadobola
    const path = mediaUrl(icon.url).pathname
    check(estadobolaPath.test(path))
    const dimension = (n?: number) => n && Number.isInteger(n) && n > 0 && n <= 128 ? n : undefined
    estadobola = { url: 'chan-media://1500chan' + path, alt: text(icon.alt, 128),
      title: optional(icon.title), width: dimension(icon.width), height: dimension(icon.height) }
  }
  const embed = value.embed && parseEmbed(embedLink(value.embed))
  if (embed && value.embed?.spoiler) embed.spoiler = true
  return {
    estadobola, id: postNumber(value.id), author: text(value.author), tripcode: optional(value.tripcode),
    removedFiles: numeric(value.removedFiles), authorId: optional(value.authorId), subject: text(value.subject),
    embedded: !!value.embedded, embed, timestamp: numeric(value.timestamp ?? undefined) ?? null,
    comment: value.comment.map(part), attachments: value.attachments.map(file => attachment(file, board)),
  }
}

export function normalize(input: unknown): ArchiveSave {
  const value = input as ArchiveSave
  check(value?.thread && Array.isArray(value.thread.replies))
  const { thread } = value
  const board = boardCode(thread.board)
  const id = postNumber(thread.id)
  const postId = value.postId === undefined ? undefined : postNumber(value.postId)
  const op = postId && thread.op.id !== postId ? thread.replies.find(item => item.id === postId) : thread.op
  check(op && op.id === (postId ?? id))
  const replies = postId ? [] : thread.replies.map(item => post(item, board))
  const ids = new Set([op.id, ...replies.map(item => item.id)])
  check(ids.size === replies.length + 1)
  if (value.observed) check(Array.isArray(value.observed) && value.observed.includes(id) && value.observed.every(item => ids.has(item)))
  return {
    thread: { board, id, locked: !!thread.locked, op: post(op, board), replies, countConfirmed: thread.countConfirmed === true },
    postId, complete: !!postId || value.complete === true, originals: value.originals === true, youtube: value.youtube === true,
    observed: value.observed, existingOnly: value.existingOnly === true, automatic: value.automatic === true,
  }
}

export function mergeArchive(input: ArchiveSave, address: string, old?: Snapshot): Snapshot {
  const { thread, postId } = input
  const now = Date.now()
  const result: Snapshot = {
    thread: { ...thread }, postId, complete: old?.complete || input.complete,
    originals: old?.originals || input.originals, youtube: old?.youtube || input.youtube,
    savedAt: old?.savedAt ?? now, updatedAt: now, address, auto: old?.auto ?? false,
    paused: !!input.automatic && !!old?.paused, missing: old?.missing ?? [],
  }
  if (old) {
    result.thread.op = preservePost(old.thread.op, thread.op, old.complete)
    if (!input.complete) result.thread.locked = old.thread.locked
  }
  if (postId) return result
  const replies = new Map(old?.thread.replies.map(reply => [reply.id, reply]))
  for (const reply of thread.replies) {
    const previous = replies.get(reply.id)
    replies.set(reply.id, previous ? preservePost(previous, reply, !!old?.complete) : reply)
  }
  // Só atribuir a ausência após duas observações integrais consecutivas.
  // O recorte usado como fallback não é evidência de remoção.
  if (input.complete && thread.countConfirmed) {
    const seen = new Set(input.observed ?? thread.replies.map(reply => reply.id))
    const prior = new Set(old?.missing)
    result.missing = []
    for (const [id, reply] of replies) {
      if (seen.has(id)) {
        if (reply.removedAt) replies.set(id, { ...reply, removedAt: undefined })
      } else {
        result.missing.push(id)
        if (prior.has(id) && !reply.removedAt) replies.set(id, { ...reply, removedAt: now })
      }
    }
  }
  result.thread.replies = [...replies.values()].sort((a, b) =>
    (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity) || a.id - b.id)
  return result
}

export function cover(post: Post) {
  return post.embed?.provider === 'youtube' && !post.embed.spoiler ? 'chan-media://youtube/' + post.embed.id + '.jpg' : ''
}
