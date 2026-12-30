import type { DraftFile, FormOptions, PostingTarget } from './composer'
import { extension } from './composer'
import type { Result } from './domain'
import { formatBytes } from './files'

export type Engine = 'google' | 'bing' | 'duckduckgo'
export type SearchQuery = { engine: Engine; query: string; gif: boolean }
export type AdvancedSearch = SearchQuery & { animate?: boolean; url?: string; panel?: string }
export type ImageAction = 'attach' | 'continue' | 'save' | 'saveAs' | 'edit'
export type ImageResult = {
  thumb: string; preview?: string; original?: string; origin?: string; page: string
  title: string; width?: number; height?: number; format?: string; size?: string; animated: boolean
}
export type PageResults = { items: ImageResult[]; message?: string }
export type PanelCommand =
  | { action: 'search'; search: SearchQuery; animate: boolean; destination: Destination }
  | { action: 'bounds'; rect?: { x: number; y: number; width: number; height: number } }
  | { action: 'read' | 'more' | 'close' | 'back' }
export type BrowserStatus = { id: string; host: string; error?: string; back: boolean; attached?: boolean }
export type Destination = { target?: PostingTarget; folder?: string; token?: string; version?: string }
export type Source = string | { bytes: ArrayBuffer; name: string }
export type Transfer = { message: string; active?: boolean; received?: number; total?: number; error?: boolean }
export type SearchState = {
  initial?: SearchQuery
  host: string; loading: boolean; back: boolean; forward: boolean; destination: string
  selected: number; attach: boolean; transfer?: Transfer; error?: string
}
export type Control = 'ready' | 'back' | 'forward' | 'reload' | 'stop' | 'external' | 'cancel'
  | 'attach' | 'save' | 'clear' | { engine: Engine; query: string; gif: boolean }
export interface SearchBar {
  send(action: Control): void
  listen(handler: (state: SearchState) => void): () => void
}
export interface InternetClient {
  hasLocalDrop(): boolean
  searchImages(destination: Destination, initial?: AdvancedSearch): Promise<Result<void>>
  imagePanel(id: string, command: PanelCommand): Promise<Result<PageResults | undefined>>
  browserStatus(handler: (value: BrowserStatus) => void): () => void
  copyResult(url: string, address: boolean): Promise<Result<void>>
  importImages(destination: Destination, sources: Source[] | 'clipboard', action?: ImageAction): Promise<Result<boolean>>
  cancelImages(): Promise<Result<void>>
  imageLibrary(handler: (name: string) => void): () => void
  imageProgress(handler: (value: Transfer) => void): () => void
  imageAttachment(handler: (target: PostingTarget, file: DraftFile) => string | undefined): () => void
  saveDraftImage(id: string): Promise<Result<string>>
}

export function attachmentLimit(file: DraftFile, current: DraftFile[], options?: FormOptions) {
  const max = Math.min(24, options?.files ?? 24)
  if (current.length >= max) return 'Limite de anexos atingido (' + max + ').'
  const format = file.format ?? extension(file.original)
  if (options?.formats.length && !options.formats.includes(format)) return 'Formato ' + format.toUpperCase() + ' não aceito pela board.'
  if (options?.maxBytes && file.size > options.maxBytes) return 'O arquivo excede ' + formatBytes(options.maxBytes) + '.'
  if (options?.maxWidth && file.width && file.width > options.maxWidth) return 'Largura máxima de ' + options.maxWidth + ' px.'
  if (options?.maxHeight && file.height && file.height > options.maxHeight) return 'Altura máxima de ' + options.maxHeight + ' px.'
  if (current.reduce((sum, item) => sum + item.size, file.size) > 96 * 1024 ** 2) return 'O conjunto excede 96 MiB.'
}

export const imageLink = (url: string) => !/^https?:\/\/[^/]+\/wiki\/(?:File|Arquivo|Image):/i.test(url)
  && /^https?:\/\/[^/?#\s]+\/[^?#\s]*\.(gif|png|jpe?g|webp|bmp|avif)(?:[?#]\S*)?$/i.test(url)

export const searchHost = (host: string) => /(^|\.)(google\.com(?:\.br)?|bing\.com|duckduckgo\.com)$/.test(host)

function linkedImage(href?: string) {
  if (!href || href.length > 16384) return
  if (imageLink(href)) return href
  const link = URL.parse(href)
  if (!link || !searchHost(link.hostname)) return
  for (const key of ['imgurl', 'mediaurl', 'murl']) {
    const value = link.searchParams.get(key)
    if (value && /^https?:\/\//i.test(value)) return value
  }
}

// Não montar HTML de outra aplicação no DOM, nem carregar seus recursos.
export function transferredLinks(html: string, text: string, drop: boolean) {
  const src = html.slice(0, 65536).match(/<img\b[^>]*?\ssrc\s*=\s*["'](https?:\/\/[^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&')
  if (text.length > 24 * 16384) return []
  const links = text.trim().split(/\r?\n/).filter(line => line && !line.startsWith('#'))
  if (!drop && links.some(link => !/^https?:\/\/\S+$/i.test(link))) return []
  if (src && links.length < 2 && !imageLink(links[0] ?? '')) {
    const href = html.slice(0, 65536).match(/<a\b[^>]*?\shref\s*=\s*["'](https?:\/\/[^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&')
    return [linkedImage(href) ?? linkedImage(links[0]) ?? src]
  }
  return links.every(link => drop ? /^https?:\/\/\S+$/i.test(link) : imageLink(link)) ? links : []
}
