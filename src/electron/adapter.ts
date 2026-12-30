import type { Board, BoardDiscovery, PostFlags, Thread } from '../shared/domain'
import { boardPageIndex, boardPath, maxBoardPage, officialPage, postNumber, ROOT, siteUrl } from '../shared/site'
import { historicalBoards } from './historical-boards'
import { navigationBoards, parsePostFlags, sidebarUrl } from './html'
import { isVerificationHtml, isVerificationLocation, verificationUrl } from './media-origin'
import { parseBoardPage, parseCatalog, parseThread } from './vichan'

export type Fetch = (url: string, init: RequestInit) => Promise<Response>
export type VerificationListener = (context: { board?: string }) => void

export interface SiteRequestDetails {
  url: string
  method: string
  resourceType?: string
  webContentsId?: number
}

export function evaluateSiteRequest(
  details: SiteRequestDetails,
  allowReviewPost?: (webContentsId: number) => boolean,
): { cancel?: boolean; redirectURL?: string; blockedExternal?: boolean } {
  const isTransportOrMainFrame = details.webContentsId === undefined || details.resourceType === 'mainFrame'
  let parsed: URL
  try {
    parsed = new URL(details.url)
  } catch {
    return { cancel: true, blockedExternal: isTransportOrMainFrame }
  }
  const officialHost = ['1500chan.org', 'www.1500chan.org'].includes(parsed.host) && !parsed.username && !parsed.password
  if (isTransportOrMainFrame) {
    if (!officialHost) return { cancel: true, blockedExternal: true }
    if (parsed.protocol === 'http:' && (!parsed.port || parsed.port === '80')) {
      if (details.method === 'GET' || details.method === 'HEAD') {
        parsed.protocol = 'https:'
        parsed.port = ''
        return { redirectURL: parsed.href }
      }
      return { cancel: true, blockedExternal: true }
    }
    if (parsed.protocol !== 'https:' || (parsed.port && parsed.port !== '443')) {
      return { cancel: true, blockedExternal: true }
    }
  }
  if (details.webContentsId !== undefined && details.method === 'POST' && officialHost
      && parsed.protocol === 'https:' && parsed.pathname === '/post.php' && allowReviewPost) {
    if (!allowReviewPost(details.webContentsId)) return { cancel: true }
  }
  return {}
}

export function createSiteFetch(rawFetch: Fetch, consumeExternalBlock?: () => boolean): Fetch {
  return async (address, init) => {
    const valid = siteUrl(address)
    try {
      return await rawFetch(valid.href, init)
    } catch (error) {
      if (consumeExternalBlock?.() || (error instanceof Error && /ERR_BLOCKED_BY_CLIENT/i.test(error.message))) {
        throw new Error('Endereço fora do site oficial.')
      }
      throw error
    }
  }
}

export async function siteGet(fetch: Fetch, initial: URL, signal: AbortSignal, headers?: HeadersInit) {
  let url = siteUrl(initial.href)
  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(url.href, {
      method: 'GET', credentials: 'include', redirect: 'manual', headers, signal,
    })
    if (response.url && isVerificationLocation(response.url)) {
      return { response, url: new URL(verificationUrl) }
    }
    if (response.url) {
      try {
        url = siteUrl(response.url)
      } catch (invalid) {
        await response.body?.cancel().catch(() => {})
        throw invalid
      }
    }
    const location = response.headers.get('location')
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return { response, url }
    await response.body?.cancel().catch(() => {})
    if (isVerificationLocation(location)) {
      return { response: new Response(null, { status: 403 }), url: new URL(verificationUrl) }
    }
    url = siteUrl(location, url.href)
  }
  throw new Error('O site retornou redirecionamentos demais.')
}

export class SiteError extends Error {
  constructor(
    message: string, readonly retryAfterMs: number,
    readonly globalCooldown = false, readonly verificationRequired = false,
  ) { super(message) }
}

export class MissingDocument extends Error {
  constructor(readonly status: number) { super('Board ou fio indisponível (' + status + ').') }
}
class UnexpectedHtml extends SiteError {}

export function retryAfter(value: string | null, now = Date.now()): number {
  if (value && /^\d+$/.test(value)) return Math.min(Number(value) * 1000, Number.MAX_SAFE_INTEGER - now)
  const date = value ? Date.parse(value) : NaN
  return Number.isFinite(date) ? Math.max(0, date - now) : 0
}

function isRestrictedStatus(response: Response): boolean {
  return response.status === 401 || response.status === 403 || response.headers.get('cf-mitigated') === 'challenge'
}

function checkStatus(response: Response, onVerification?: () => void) {
  if (isRestrictedStatus(response)) {
    onVerification?.()
    throw new SiteError('Acesso restrito. Abra o site oficial e confira se a página solicita verificação.', 120000, false, true)
  }
  if (response.status === 206) throw new Error('Resposta parcial do servidor.')
  if (response.ok) return
  const delay = retryAfter(response.headers.get('retry-after'))
  if (response.status === 429) {
    throw new SiteError('Limite de requisições atingido. Aguarde antes de atualizar.', Math.max(delay, 60000), true)
  }
  if (delay) throw new SiteError('O site está temporariamente indisponível.', delay, true)
  if (response.status === 404 || response.status === 410) throw new MissingDocument(response.status)
  throw new Error('O site retornou HTTP ' + response.status + '.')
}

const maxDocumentBytes = 12 * 1024 * 1024

async function readPreview(reader: ReadableStreamDefaultReader<Uint8Array> | undefined): Promise<string> {
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  while (text.length < 96 * 1024) {
    const chunk = await reader.read()
    if (chunk.done) break
    text += decoder.decode(chunk.value, { stream: true })
  }
  return text + decoder.decode()
}

async function document(fetch: Fetch, url: URL, kind: 'html' | 'json', etag?: string, onVerification?: () => void, timeout = 15000) {
  const signal = AbortSignal.timeout(timeout)
  try {
    const headers = new Headers({ Accept: kind === 'json' ? 'application/json' : 'text/html' })
    if (etag) headers.set('If-None-Match', etag)
    const result = await siteGet(fetch, url, signal, headers)
    const { response } = result
    const reader = response.body?.getReader()
    try {
      if (etag && response.status === 304) return { body: '', url: result.url.href, etag, unchanged: true }
      if (isVerificationLocation(result.url.href)) {
        onVerification?.()
        throw new SiteError('Acesso restrito. Abra o site oficial e confira se a página solicita verificação.', 120000, false, true)
      }
      // O formulário oficial também pode vir diretamente com HTTP 404.
      if ((response.status === 404 || response.status === 410) && isVerificationHtml(await readPreview(reader))) {
        onVerification?.()
        throw new SiteError('Acesso restrito. Confira a verificação no site oficial.', 120000, false, true)
      }
      checkStatus(response, onVerification)
      const type = response.headers.get('content-type') ?? ''
      if (kind === 'json' && /text\/html/i.test(type)) {
        const preview = await readPreview(reader)
        const restricted = isVerificationHtml(preview)
        if (restricted) onVerification?.()
        throw new UnexpectedHtml('O site devolveu uma página HTML. Confira o acesso no site oficial.', 120000, false, restricted)
      }
      if (!reader) throw new Error('O site devolveu uma resposta vazia.')
      const decoder = new TextDecoder()
      let size = 0
      let body = ''
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > maxDocumentBytes) throw new Error('A resposta excedeu o tamanho aceito.')
        body += decoder.decode(chunk.value, { stream: true })
      }
      const fullBody = body + decoder.decode()
      if (kind === 'html' && isVerificationHtml(fullBody)) {
        onVerification?.()
        throw new SiteError('Acesso restrito. Abra o site oficial e confira se a página solicita verificação.', 120000, false, true)
      }
      return { body: fullBody, url: result.url.href, etag: response.headers.get('etag') ?? undefined, unchanged: false }
    } finally {
      await reader?.cancel().catch(() => {})
    }
  } catch (error) {
    if (signal.aborted) throw new Error('O site demorou demais para responder.')
    if (error instanceof TypeError) throw new Error('Falha de conexão com o 1500chan.')
    throw error
  }
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    throw new Error('Resposta JSON inválida ou indisponível. Confira o acesso no site oficial.')
  }
}

export function createAdapter(fetch: Fetch, onVerification?: VerificationListener) {
  let blockedUntil = 0
  const catalogCache = new Map<string, { data: ReturnType<typeof parseCatalog>; etag: string }>()
  const threadCache = new Map<string, { thread: Thread; etag: string }>()
  async function limited<T>(read: () => Promise<T>) {
    if (Date.now() < blockedUntil) throw new SiteError('Aguarde o intervalo solicitado pelo servidor.', blockedUntil - Date.now(), true)
    try { return await read() }
    catch (error) {
      if (error instanceof SiteError && error.globalCooldown) {
        blockedUntil = Math.max(blockedUntil, Date.now() + error.retryAfterMs)
      }
      throw error
    }
  }
  // Somente metadados dos cabeçalhos ficam em memória. Uma página por
  // grupo de posts, sem buscar HTML por citação ou por cartão do catálogo.
  const headers = new Map<string, { flags: PostFlags; revision: string; until: number }>()
  const pending = new Map<string, Promise<PostFlags>>()
  function postFlags(address: string, revision = ''): Promise<PostFlags> {
    const cached = headers.get(address)
    if (cached && cached.revision === revision && cached.until > Date.now()) return Promise.resolve(cached.flags)
    const current = pending.get(address)
    if (current) return current
    const url = new URL(address)
    const work = limited(() => document(fetch, url, 'html', undefined, undefined, 3000)).then(result => {
      const path = new URL(result.url).pathname
      if (path !== url.pathname && !(url.pathname.endsWith('/') && path === url.pathname + 'index.html'))
        throw new Error('Página de cabeçalhos incorreta.')
      const flags = parsePostFlags(result.body)
      headers.delete(address)
      headers.set(address, { flags, revision, until: Date.now() + (revision ? 300000 : 15000) })
      if (headers.size > 64) headers.delete(headers.keys().next().value!)
      return flags
    }).catch(() => cached?.flags ?? {}).finally(() => pending.delete(address))
    pending.set(address, work)
    return work
  }
  async function jsonDocument(board: string, path: string, etag?: string) {
    const result = await limited(() => document(fetch, siteUrl(path), 'json', etag, () => onVerification?.({ board })))
    // Um redirecionamento para outra board pode até devolver o mesmo ID de fio.
    const received = new URL(result.url).pathname
    if (received !== path && received.split('/').map(part => encodeURIComponent(decodeURIComponent(part))).join('/') !== path) {
      throw new Error('O site abriu outra página para esse destino.')
    }
    return result
  }
  return {
    invalidate(board: string, id: number) {
      headers.delete(officialPage(board, id))
      headers.delete(officialPage(board))
      threadCache.delete(boardPath(board) + '/res/' + postNumber(id) + '.json')
      catalogCache.delete(boardPath(board) + '/catalog.json')
    },
    async discover(): Promise<BoardDiscovery> {
      try {
        const home = await limited(() => document(fetch, new URL(ROOT), 'html', undefined, () => onVerification?.({})))
        const sidebar = sidebarUrl(home.body, home.url)
        const navigation = sidebar ? await limited(() => document(fetch, sidebar, 'html', undefined, () => onVerification?.({}))) : home
        const boards = navigationBoards(navigation.body, navigation.url)
        if (boards.length) return { boards, source: 'navigation' }
        throw new Error('Nenhuma board encontrada na navegação pública.')
      } catch (error) {
        return {
          boards: historicalBoards, source: 'historical',
          warning: error instanceof Error ? error.message : 'Navegação pública indisponível.',
        }
      }
    },
    async validateBoard(board: string): Promise<Board> {
      const path = boardPath(board) + '/0.json'
      const { body } = await jsonDocument(board, path)
      parseBoardPage(parseJson(body), board, 0, false)
      return { code: board, name: 'Adicionada manualmente' }
    },
    async catalog(board: string) {
      const path = boardPath(board) + '/catalog.json'
      const cached = catalogCache.get(path)
      const result = await jsonDocument(board, path, cached?.etag)
      if (cached && result.unchanged) return cached.data
      const data = parseCatalog(parseJson(result.body), board)
      catalogCache.delete(path)
      if (result.etag) {
        catalogCache.set(path, { data, etag: result.etag })
        if (catalogCache.size > 12) catalogCache.delete(catalogCache.keys().next().value!)
      }
      return data
    },
    boardFlags(board: string, page: unknown) {
      return postFlags(officialPage(board, undefined, boardPageIndex(page)))
    },
    async boardPage(board: string, index: unknown) {
      const page = boardPageIndex(index)
      const path = (index: number) => boardPath(board) + '/' + index + '.json'
      const read = async (path: string) => parseJson((await jsonDocument(board, path)).body)
      const current = parseBoardPage(await read(path(page)), board, page, false)
      if (page === maxBoardPage) return current
      try {
        const pages = await read(boardPath(board) + '/threads.json')
        if (Array.isArray(pages) && pages.every(entry => Number.isSafeInteger(entry?.page)
          && entry.page >= 0 && Array.isArray(entry.threads))) {
          return { ...current, hasNext: pages.some(entry => entry.page === page + 1) }
        }
      } catch (error) {
        if (error instanceof SiteError && (!(error instanceof UnexpectedHtml) || error.verificationRequired)) throw error
      }
      // Sem metadados utilizáveis, consulta apenas a próxima página.
      try {
        const next = parseBoardPage(await read(path(page + 1)), board, page + 1, false)
        return { ...current, hasNext: next.threads.length > 0 }
      } catch (error) {
        if (error instanceof MissingDocument) return current
        throw error
      }
    },
    async thread(board: string, id: number) {
      const path = boardPath(board) + '/res/' + postNumber(id) + '.json'
      const cached = threadCache.get(path)
      const result = await jsonDocument(board, path, cached?.etag)
      const address = officialPage(board, id)
      // Um 304 do JSON não confirma que a leitura anterior do HTML funcionou.
      const previous = cached && result.unchanged ? cached.thread : undefined
      if (previous && headers.get(address)?.revision === result.etag) return previous
      const source = previous ?? parseThread(parseJson(result.body), board, id)
      const revision = result.etag || source.replies.length + ':' + source.replies.at(-1)?.id
      const flags = await postFlags(address, revision)
      const decorate = (post: Thread['op']) => flags[post.id] ? { ...post, estadobola: flags[post.id] } : post
      const thread = Object.keys(flags).length
        ? { ...source, op: decorate(source.op), replies: source.replies.map(decorate) }
        : source
      threadCache.delete(path)
      if (result.etag) {
        threadCache.set(path, { thread, etag: result.etag })
        if (threadCache.size > 48) {
          const oldest = threadCache.keys().next()
          if (!oldest.done) threadCache.delete(oldest.value)
        }
      }
      return thread
    },
  }
}
