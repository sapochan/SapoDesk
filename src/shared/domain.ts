import type { ProfileList } from './profiles'
import type { EditorClient } from './editor'
import type { InternetClient } from './internet'
import type { ArchiveClient } from './archive'
import type { FileClient } from './files'
import type { MediaEmbed } from './embed'
import type { DeletionPasswordSettings, DeletionTarget, PersonalPost, Draft, DraftFile, FormOptions, PostingEvent, PostingTarget } from './composer'

export interface Board {
  code: string
  name: string
}

export interface BoardDiscovery {
  boards: Board[]
  source: 'navigation' | 'historical'
  warning?: string
}

export interface Attachment {
  originalUrl?: string
  name: string
  kind: 'image' | 'video' | 'audio' | 'document'
  url: string
  thumbnail: string
  spoiler: boolean
  storedName?: string
  uploadedName?: string
  format?: string
  size?: number
  hash?: string
  duration?: number
  thumbnailWidth?: number
  thumbnailHeight?: number
  width?: number
  height?: number
}

export interface Quote {
  board: string
  threadId: number
  postId: number
}

export interface CommentPart {
  text: string
  quote?: Quote
  unavailableQuote?: Quote
  styles?: CommentStyle[]
  color?: string
  backgroundColor?: string
  href?: string
  linkProof?: string
}

export type CommentStyle = 'bold' | 'italic' | 'strike' | 'underline' | 'code' | 'spoiler' | 'greentext' | 'redtext' | 'bluetext' | 'heading'

export interface Estadobola {
  url: string
  alt: string
  title?: string
  width?: number
  height?: number
}
export type PostFlags = Record<number, Estadobola>

export interface Post {
  estadobola?: Estadobola
  removedAt?: number
  localCover?: string
  id: number
  author: string
  tripcode?: string
  removedFiles?: number
  authorId?: string
  subject: string
  embedded?: boolean
  embed?: MediaEmbed
  timestamp: number | null
  comment: CommentPart[]
  attachments: Attachment[]
}

export interface ThreadSummary {
  boardPage?: number
  board: string
  id: number
  op: Post
  replies: number | null
  activity: number | null
  recentReplies?: Post[]
  attachmentCount: number
  locked?: boolean
}

export interface Thread {
  countConfirmed?: boolean
  board: string
  id: number
  locked?: boolean
  op: Post
  replies: Post[]
}

/** Native board-page preview, never a complete thread snapshot. */
export interface BoardPage {
  board: string
  page: number // zero-based, in native server order
  hasNext: boolean
  threads: { boardPage?: number; thread: Thread; totalReplies: number | null; omittedImages?: number }[]
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; retryAfterMs?: number; globalCooldown?: boolean; unavailable?: boolean; stopMonitoring?: boolean; verificationRequired?: boolean }

export type SessionAccessState = 'ok' | 'verification-required' | 'verifying' | 'restored'

export interface SessionEvent {
  state: SessionAccessState
  windowOpen: boolean
  revision: number
  message?: string
}

export interface LibraryStatus {
  configured: boolean
  name?: string
}

export interface ChanClient extends FileClient, ArchiveClient, InternetClient, EditorClient {
  profiles(): Promise<Result<ProfileList>>
  createProfile(name: string): Promise<Result<ProfileList>>
  renameProfile(id: string, name: string): Promise<Result<ProfileList>>
  restoreProfile(id: string): Promise<Result<ProfileList>>
  removeProfile(id: string): Promise<Result<ProfileList>>
  switchProfile(id: string): Promise<Result<void>>
  resetBrowsingData?(): Promise<Result<void>>
  validateBoard(code: string): Promise<Result<Board>>
  discover(): Promise<Result<BoardDiscovery>>
  catalog(board: string, fresh?: boolean): Promise<Result<ThreadSummary[]>>
  boardFlags(board: string, page: number, ids: number[]): Promise<Result<PostFlags>>
  boardPage(board: string, page: number): Promise<Result<BoardPage>>
  thread(board: string, id: number, fresh?: boolean): Promise<Result<Thread>>
  openSite(board?: string, threadId?: number, view?: number | 'catalog'): Promise<Result<void>>
  verification(): Promise<Result<void>>
  sessionState(): Promise<Result<SessionEvent>>
  sessionEvents(handler: (event: SessionEvent) => void): () => void
  copyMediaText(text: string): Promise<Result<void>>
  openEmbed(url: string): Promise<Result<void>>
  openMedia(url: string, reverse?: 'iqdb' | 'imgops'): Promise<Result<void>>
  downloadMedia(url: string, name: string, quick?: boolean): Promise<Result<boolean>>
  downloadFolder(action?: 'choose' | 'reset'): Promise<Result<string>>
  retryMedia(): Promise<Result<boolean>>
  mediaStatus(url: string): Promise<Result<'verification' | 'missing' | 'temporary' | 'unsupported' | undefined>>
  formOptions(target: PostingTarget, force?: boolean): Promise<Result<FormOptions>>
  publishPost(target: PostingTarget, draft: Draft, password: string): Promise<Result<void>>
  reviewPost(target: PostingTarget, draft: Draft, password: string): Promise<Result<void>>
  personalPosts?(): Promise<Result<PersonalPost[]>>
  postingEvents(handler: (event: PostingEvent) => void): () => void
  deleteOwn(target: DeletionTarget, password: string): Promise<Result<DeletionTarget>>
  deletionPasswordSettings(): Promise<Result<DeletionPasswordSettings>>
  setDefaultDeletionPassword(password: string): Promise<Result<DeletionPasswordSettings>>
  chooseAttachments(): Promise<Result<DraftFile[]>>
  addAttachment(name: string, bytes: ArrayBuffer): Promise<Result<DraftFile>>
  importAttachment(url: string, name?: string): Promise<Result<DraftFile>>
  chooseLibrary(): Promise<Result<string | undefined>>
  libraryStatus(): Promise<Result<LibraryStatus>>
  clearLibrary(): Promise<Result<void>>
  libraryDuplicates(relative: string): Promise<Result<string[][]>>
  attachLibrary(relative: string[], token: string, versions: Record<string, string>): Promise<Result<DraftFile[]>>
  saveLibrary(relative: string, url: string, name: string, token?: string, destinationVersion?: string): Promise<Result<string>>
  openLibrary(relative: string): Promise<Result<void>>
}
