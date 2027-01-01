import { embedLink, parseEmbed } from './embed'

export interface DraftFile {
  id: string
  original: string
  size: number
  mime: string
  format?: string
  width?: number
  height?: number
  rename?: RenameRule
  outgoing?: string
}

export type RenameMode = 'original' | 'manual' | 'numeric' | 'alphanumeric' | 'timestamp' | 'sequence'
export interface RenameRule {
  mode: RenameMode
  name?: string
  length?: number
  prefix?: string
  suffix?: string
}

export interface Draft {
  body: string
  subject: string
  email: string
  spoiler: boolean
  flag: string
  embed: string
  mediaMode?: 'file' | 'embed'
  noCountry?: boolean
  files: DraftFile[]
}

export interface PostingTarget { board: string; threadId?: number }

export interface FormOptions {
  subject?: boolean
  subjectLimit?: number
  email: string[]
  flags: { value: string; label: string }[]
  spoiler: boolean
  embed: boolean
  noCountry?: { checked: boolean }
  password: boolean
  files: number
  formats: string[]
  maxBytes?: number
  maxWidth?: number
  maxHeight?: number
}

export interface PersonalPost extends PostingTarget {
  profileId?: string
  profileName?: string
  threadId: number
  postId: number
  created: boolean
  scopedPassword?: true
  deleted?: boolean
  attachmentsDeleted?: boolean
  date: number
  excerpt: string
}

export type DeletionKind = 'post' | 'thread' | 'attachments'
export interface DeletionTarget { board: string; threadId: number; postId: number; kind: DeletionKind }
export interface DeletionPasswordSettings {
  secure: boolean
  defaultPassword: 'none' | 'saved' | 'session'
}

export type PostingEvent =
  | { target: PostingTarget; state: 'review' | 'closed' | 'uncertain' | 'error'; message: string }
  | { target: PostingTarget; state: 'flood'; detail: string }
  | { target: PostingTarget; state: 'progress'; percent: number }
  | { target: PostingTarget; state: 'confirmed'; post: PersonalPost; draft: Draft; passwordSaved: boolean; passwordInMemory?: boolean }

export interface LocalEntry {
  name: string
  relative: string
  directory: boolean
  size: number
  modified: number
  preview?: string
}

export interface LocalListing { root: string; rootId: string; entries: LocalEntry[]; more: boolean }

export const emptyDraft: Draft = {
  body: '', subject: '', email: '', flag: '', embed: '', spoiler: false, files: [], noCountry: true,
}

export function draftMediaMode(draft: Draft): 'file' | 'embed' {
  return draft.mediaMode ?? (draft.embed.trim() && !draft.files.length ? 'embed' : 'file')
}

export function submissionMedia(draft: Draft): Pick<Draft, 'embed' | 'files' | 'spoiler'> {
  if (draftMediaMode(draft) === 'file') return { embed: '', files: draft.files, spoiler: draft.spoiler && !!draft.files.length }
  const link = draft.embed.trim()
  const embed = link ? parseEmbed(link) : undefined
  if (link && !embed) throw new Error('Informe um link válido do YouTube ou Vocaroo.')
  return { embed: embed ? embedLink(embed) : '', files: [], spoiler: false }
}

export function draftWithFormOptions(draft: Draft, options?: FormOptions): Draft {
  if (!options) return { ...draft, flag: '', noCountry: undefined }
  return {
    ...draft,
    subject: options.subject === false ? '' : draft.subject,
    email: options.email.includes(draft.email) ? draft.email : '',
    flag: options.flags.some(flag => flag.value === draft.flag) ? draft.flag : '',
    noCountry: options.noCountry ? draft.noCountry !== false : undefined,
    spoiler: options.spoiler && draft.spoiler,
  }
}

export function hasDraftContent(draft?: Draft): boolean {
  if (!draft) return false
  return Boolean(draft.body.trim() || draft.subject.trim() || draft.embed.trim() || draft.files.length)
}

export const mimeByExtension: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', gif: 'image/gif', png: 'image/png',
  webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  webm: 'video/webm', mp4: 'video/mp4', ogv: 'video/ogg',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav',
  pdf: 'application/pdf', epub: 'application/epub+zip', txt: 'text/plain',
}

export function extension(name: string): string {
  return /\.([\da-z]{1,12})$/i.exec(name)?.[1].toLowerCase() ?? ''
}

export function validFilename(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value === '.' || value === '..'
      || /[<>:"/\\|?*\x00-\x1f\x7f]/.test(value) || value.endsWith('.') || new TextEncoder().encode(value).length > 240
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) {
    throw new Error('Nome de arquivo inválido.')
  }
  return value
}

export function renamed(file: DraftFile, rule: RenameRule, index: number, now = Date.now()): string {
  const actual = file.format ?? extension(file.original)
  const prior = extension(file.original)
  if (rule.mode === 'original') return actual && prior !== actual
    ? (prior ? file.original.slice(0, -prior.length - 1) : file.original) + '.' + actual : file.original
  const ext = actual
  const length = Math.max(1, Math.min(48, Math.trunc(rule.length || 10)))
  const alphabet = rule.mode === 'numeric' ? '0123456789' : '0123456789abcdefghijklmnopqrstuvwxyz'
  const random = () => {
    let result = ''
    while (result.length < length) {
      const bytes = crypto.getRandomValues(new Uint8Array(length))
      for (const value of bytes) {
        if (value < 256 - (256 % alphabet.length)) result += alphabet[value % alphabet.length]
      }
    }
    return result.slice(0, length)
  }
  const name = rule.mode === 'manual' ? (rule.name ?? '').trim()
    : rule.mode === 'timestamp' ? String(now)
    : rule.mode === 'sequence' ? String(index + 1).padStart(3, '0')
    : random()
  const base = ext && name.toLowerCase().endsWith('.' + ext) ? name.slice(0, -ext.length - 1) : name
  if (!base) throw new Error('Informe um nome para o arquivo.')
  return validFilename((rule.prefix ?? '') + base + (rule.suffix ?? '') + (ext ? '.' + ext : ''))
}
