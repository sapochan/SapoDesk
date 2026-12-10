import { extension, mimeByExtension } from '../shared/composer'
import type { Attachment, Post, Thread, ThreadSummary } from '../shared/domain'
import { boardPath, postNumber, ROOT } from '../shared/site'
import { commentParts, plainText } from './html'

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

function activeFile(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && !([1, '1', true] as unknown[]).includes((value as { filedeleted?: unknown }).filedeleted)
}

function attachment(value: unknown, board: string): Attachment | undefined {
  if (!activeFile(value)) return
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
  return {
    id: postNumber(raw.no),
    author: plainText(string(raw.name)),
    authorId: typeof raw.id === 'string' ? plainText(raw.id).trim().slice(0, 40) || undefined : undefined,
    subject: plainText(string(raw.sub)),
    embedded: !!string(raw.embed),
    timestamp: time > 0 && time <= 8.64e12 ? time * 1000 : null,
    comment: commentParts(string(raw.com), base, { board, threadId }),
    attachments: files.flatMap(file => attachment(file, board) ?? []),
  }
}

export function parseCatalog(input: unknown, board: string): ThreadSummary[] {
  const threads = new Map<number, ThreadSummary>()
  for (const page of list(input)) {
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
      threads.set(id, {
        board, id, op: post,
        activity: lastModified && lastModified <= 8.64e12 ? lastModified * 1000 : post.timestamp,
        locked: op.closed === 1 || op.closed === '1' || op.closed === true || op.locked === 1 || op.locked === '1' || op.locked === true,
        attachmentCount: Math.max(numeric(op.images) ?? 0, numeric(op.omitted_images) ?? 0) + post.attachments.length,
        replies: typeof replies === 'number' && Number.isSafeInteger(replies) && replies >= 0 ? replies : null,
      })
    }
  }
  return [...threads.values()]
}

export function parseThread(input: unknown, board: string, id: number): Thread {
  const posts = new Map<number, Post>()
  for (const entry of list(record(input).posts)) {
    const raw = record(entry)
    const number = postNumber(raw.no)
    const parent = number === id ? 0 : id
    if (raw.resto !== undefined && raw.resto !== parent && raw.resto !== String(parent)) {
      throw new Error('A resposta contém posts de outro fio.')
    }
    posts.set(number, parsePost(raw, board, id))
  }
  const op = posts.get(id)
  if (!op) throw new Error('O fio retornado não contém o post inicial esperado.')
  posts.delete(id)
  return {
    board, id, op,
    replies: [...posts.values()].sort((a, b) =>
      (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity) || a.id - b.id),
  }
}
