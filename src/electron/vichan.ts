import { extension, mimeByExtension } from '../shared/composer'
import type { Attachment, BoardPage, Post, Thread, ThreadSummary } from '../shared/domain'
import { boardPageIndex, boardPath, postNumber, ROOT } from '../shared/site'
import { commentParts, embeddedMedia, plainText } from './html'

export const imageTypes: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
}
export const videoTypes: Readonly<Record<string, string>> = {
  webm: 'video/webm', mp4: 'video/mp4', ogv: 'video/ogg',
}

export function compatibleMediaType(actual: string | undefined, expected: string): boolean {
  return actual === expected || actual === 'application/octet-stream'
    || (actual === 'video/x-m4v' && expected === 'video/mp4')
    || (actual === 'image/jpg' && expected === 'image/jpeg')
    || (actual === 'application/ogg' && expected === 'video/ogg')
}

function numeric(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : undefined
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Formato Vichan inesperado.')
  }
  return value as Record<string, unknown>
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Formato Vichan inesperado.')
  return value
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function removedFile(value: unknown): boolean {
  const flag = (value as { filedeleted?: unknown } | null)?.filedeleted
  return flag === 1 || flag === '1' || flag === true
}

function locked(op: Record<string, unknown>) {
  return [op.closed, op.locked].some(flag => flag === 1 || flag === '1' || flag === true)
}

function attachment(value: unknown, board: string): Attachment | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || removedFile(value)) return
  const file = record(value)
  const id = typeof file.tim === 'number' && Number.isSafeInteger(file.tim) ? String(file.tim) : string(file.tim)
  const ext = string(file.ext).replace(/^\./, '')
  const lower = ext.toLowerCase()
  if (!/^[a-z\d_-]{1,100}$/i.test(id) || !/^[a-z\d]{1,6}$/i.test(ext)) return
  const mime = Object.hasOwn(mimeByExtension, lower) ? mimeByExtension[lower] : ''
  const kind = Object.hasOwn(imageTypes, lower) ? 'image' : Object.hasOwn(videoTypes, lower) ? 'video'
    : mime.startsWith('audio/') ? 'audio' : mime.startsWith('application/') || mime === 'text/plain' || mime === 'image/svg+xml'
    ? 'document' : undefined
  if (!kind) return
  const base = 'chan-media://1500chan' + boardPath(board)
  const filename = plainText(string(file.filename))
  const thumbExt = kind === 'video' || lower === 'jpeg' ? 'jpg' : ext
  const uploadName = filename ? (extension(filename) === lower ? filename : filename + '.' + ext) : undefined
  const seconds = Number(file.duration)
  return {
    uploadedName: uploadName,
    storedName: id + '.' + ext,
    format: lower,
    size: numeric(file.fsize),
    hash: string(file.md5).slice(0, 160) || undefined,
    duration: seconds > 0 && Number.isFinite(seconds) ? seconds : undefined,
    thumbnailWidth: numeric(file.tn_w) || undefined,
    thumbnailHeight: numeric(file.tn_h) || undefined,
    name: filename ? extension(filename) === lower ? filename : filename + '.' + ext : id + '.' + ext,
    kind,
    url: base + '/src/' + id + '.' + ext,
    thumbnail: kind === 'image' || kind === 'video' ? base + '/thumb/' + id + '.' + thumbExt : '',
    width: numeric(file.w) || undefined,
    height: numeric(file.h) || undefined,
    spoiler: file.spoiler === 1 || file.spoiler === '1' || file.spoiler === true,
  }
}

function parsePost(raw: Record<string, unknown>, board: string, threadId: number): Post {
  const time = typeof raw.time === 'number' || (typeof raw.time === 'string' && /^\d+$/.test(raw.time))
    ? Number(raw.time) : NaN
  const base = new URL(boardPath(board) + '/res/' + threadId + '.html', ROOT).href
  const files = [raw, ...(Array.isArray(raw.extra_files) ? raw.extra_files : [])]
  const embed = embeddedMedia(string(raw.embed))
  if (embed && (raw.spoiler === 1 || raw.spoiler === '1' || raw.spoiler === true)) embed.spoiler = true
  return {
    id: postNumber(raw.no),
    author: plainText(string(raw.name)),
    tripcode: plainText(string(raw.trip)).trim().slice(0, 100) || undefined,
    removedFiles: files.filter(removedFile).length || undefined,
    authorId: typeof raw.id === 'string' ? plainText(raw.id).trim().slice(0, 40) || undefined : undefined,
    subject: plainText(string(raw.sub)),
    embedded: !!string(raw.embed),
    embed,
    timestamp: time > 0 && time <= 8.64e12 ? time * 1000 : null,
    comment: commentParts(string(raw.com), base),
    attachments: files.flatMap(file => attachment(file, board) ?? []),
  }
}

export function parseCatalog(input: unknown, board: string): ThreadSummary[] {
  const threads = new Map<number, ThreadSummary>()
  for (const [boardPage, page] of list(input).entries()) {
    for (const entry of list(record(page).threads)) {
      const op = record(entry)
      const id = postNumber(op.no)
      if (op.resto !== undefined && op.resto !== 0 && op.resto !== '0') {
        throw new Error('O catálogo contém uma entrada que não é um fio.')
      }
      const replies = typeof op.replies === 'string' && /^\d+$/.test(op.replies)
        ? Number(op.replies) : op.replies
      const post = parsePost(op, board, id)
      const lastModified = numeric(op.last_modified)
      const recent = new Map<number, Post>()
      if (Array.isArray(op.last_replies)) {
        for (const entry of op.last_replies.slice(-5)) {
          const number = numeric(entry?.no)
          if (number && number !== id && numeric(entry.resto) === id) recent.set(number, parsePost(entry, board, id))
        }
      }
      threads.set(id, {
        boardPage,
        ...(recent.size ? { recentReplies: [...recent.values()].sort((a, b) => a.id - b.id) } : {}),
        board, id, op: post,
        activity: lastModified && lastModified <= 8.64e12 ? lastModified * 1000 : null,
        locked: locked(op),
        attachmentCount: Math.max(numeric(op.images) ?? 0, numeric(op.omitted_images) ?? 0) + post.attachments.length,
        replies: typeof replies === 'number' && Number.isSafeInteger(replies) && replies >= 0 ? replies : null,
      })
    }
  }
  return [...threads.values()]
}

/**
 * Página nativa da board (`/{board}/{n}.json`, n baseado em zero): `{ threads: [{ posts: [OP, ...respostas recentes] }] }`.
 * O OP traz `omitted_posts` (respostas não listadas). O resultado é apenas uma prévia, nunca um fio completo.
 */
export function parseBoardPage(input: unknown, board: string, page: number, hasNext: boolean): BoardPage {
  boardPageIndex(page)
  // O Vichan serializa uma página vazia como [].
  if (Array.isArray(input) && input.length === 0) return { board, page, hasNext, threads: [] }
  const seen = new Set<number>()
  const threads = list(record(input).threads).map(entry => {
    const posts = list(record(entry).posts).map(record)
    if (!posts.length) throw new Error('A página contém um fio sem post inicial.')
    const opRaw = posts[0]
    const id = postNumber(opRaw.no)
    if (opRaw.resto !== undefined && opRaw.resto !== 0 && opRaw.resto !== '0') {
      throw new Error('O primeiro post de um fio da página não é o post inicial.')
    }
    if (seen.has(id)) throw new Error('A página repete um fio.')
    seen.add(id)
    const replyIds = new Set<number>()
    const replies = posts.slice(1).map(raw => {
      const number = postNumber(raw.no)
      if (number === id || replyIds.has(number) || (raw.resto !== undefined && raw.resto !== id && raw.resto !== String(id))) {
        throw new Error('A página contém respostas inconsistentes.')
      }
      replyIds.add(number)
      return parsePost(raw, board, id)
    })
    const omitted = numeric(opRaw.omitted_posts)
    const total = numeric(opRaw.replies) ?? numeric((omitted ?? NaN) + replies.length)
    return {
      thread: { board, id, op: parsePost(opRaw, board, id), replies, locked: locked(opRaw) },
      totalReplies: total === undefined ? null : Math.max(total, replies.length),
      omittedImages: numeric(opRaw.omitted_images),
    }
  })
  return { board, page, hasNext, threads }
}

export function parseThread(input: unknown, board: string, id: number): Thread {
  const posts = new Map<number, Post>()
  let expected: number | undefined
  let isLocked = false
  for (const entry of list(record(input).posts)) {
    const raw = record(entry)
    const number = postNumber(raw.no)
    const parent = number === id ? 0 : id
    if (raw.resto !== undefined && raw.resto !== parent && raw.resto !== String(parent)) {
      throw new Error('A resposta contém posts de outro fio.')
    }
    if (number === id) {
      isLocked = locked(raw)
      expected = numeric(raw.replies)
      if (raw.omitted_posts !== undefined && numeric(raw.omitted_posts) !== 0) throw new Error('O servidor devolveu um fio incompleto.')
    }
    if (posts.has(number)) throw new Error('O fio contém posts repetidos.')
    posts.set(number, parsePost(raw, board, id))
  }
  const op = posts.get(id)
  if (!op) throw new Error('O fio retornado não contém o post inicial esperado.')
  if (expected !== undefined && expected > posts.size - 1) {
    throw new Error('O servidor devolveu um fio incompleto.')
  }
  // Não seguir âncoras obsoletas no site. Manter o destino para Salvos.
  // Recortes e outros fios não provam ausência.
  if (expected === posts.size - 1) {
    for (const post of posts.values()) {
      for (const part of post.comment) {
        const q = part.quote
        if (q && q.board === board && q.threadId === id && !posts.has(q.postId)) {
          part.unavailableQuote = q
          delete part.quote
        }
      }
    }
  }
  posts.delete(id)
  return {
    board, id, op, locked: isLocked, countConfirmed: expected === posts.size,
    replies: [...posts.values()].sort((a, b) =>
      (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity) || a.id - b.id),
  }
}
