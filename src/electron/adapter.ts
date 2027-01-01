import { parse } from 'parse5'
import type { FormOptions, PostingTarget } from '../shared/composer'
import { parseFormOptions } from './form-options'
import type { Board, BoardDiscovery, PostFlags, Thread } from '../shared/domain'
import { boardPageIndex, boardPath, maxBoardPage, officialPage, postNumber, ROOT, siteUrl } from '../shared/site'
import { historicalBoards } from './historical-boards'
import { isVerificationHtml, navigationBoards, parsePostFlags, sidebarUrl } from './html'
import { parseBoardPage, parseCatalog, parseThread } from './vichan'

export type Fetch = (url: string, init: RequestInit) => Promise<Response>
export type VerificationListener = (context: { board?: string; page?: string }) => void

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
    const next = new URL(location, url.href)
    // O endereço legado da máscara pode vir em HTTP. Consulte a página em HTTPS.
    if (next.protocol === 'http:' && next.pathname === '/404.html'
        && ['1500chan.org', 'www.1500chan.org'].includes(next.host)) next.protocol = 'https:'
    url = siteUrl(next.href)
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

async function document(fetch: Fetch, url: URL, kind: 'html' | 'json', etag?: string, onVerification?: (page?: string) => void, timeout = 15000, fresh = false) {
  const signal = AbortSignal.timeout(timeout)
  try {
    const headers = new Headers({ Accept: kind === 'json' ? 'application/json' : 'text/html' })
    if (fresh) headers.set('Cache-Control', 'no-cache')
    if (etag) headers.set('If-None-Match', etag)
    const result = await siteGet(fetch, url, signal, headers)
    const { response } = result
    const reader = response.body?.getReader()
    try {
      if (etag && response.status === 304) return { body: '', url: result.url.href, etag, unchanged: true }
      // O formulário oficial também pode vir diretamente com HTTP 404.
      if ((response.status === 404 || response.status === 410) && isVerificationHtml(await readPreview(reader), result.url.href)) {
        onVerification?.(result.url.href)
        throw new SiteError('Acesso restrito. Confira a verificação no site oficial.', 120000, false, true)
      }
      checkStatus(response, onVerification)
      const type = response.headers.get('content-type') ?? ''
      if (kind === 'json' && /text\/html/i.test(type)) {
        const preview = await readPreview(reader)
        const restricted = isVerificationHtml(preview, result.url.href)
        if (restricted) onVerification?.(result.url.href)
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
      if (kind === 'html' && isVerificationHtml(fullBody, result.url.href)) {
        onVerification?.(result.url.href)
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
  let cacheRevision = 0
  const catalogCache = new Map<string, { data: ReturnType<typeof parseCatalog>; etag: string }>()
  const threadCache = new Map<string, { thread: Thread; etag: string; completeHeaders: boolean }>()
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
  // Leitor, Board, Overboard e compositor compartilham o GET e a árvore
  // durante a extração. Não reter HTML, campos ocultos ou dados da sessão.
  interface PageInfo {
    flags: PostFlags
    ids: Set<number>
    missing: Set<number>
    options?: FormOptions
    formError?: unknown
    time: number
  }
  const pages = new Map<string, PageInfo>()
  const pending = new Map<string, Promise<PageInfo>>()
  const boardRetry = new Map<string, number>()
  function readPage(address: string, target: PostingTarget, composer = false, fresh = false) {
    const current = pending.get(address)
    if (current) return current
    const url = new URL(address)
    const work = limited(() => document(fetch, url, 'html', undefined,
      page => onVerification?.({ board: target.board, page }), composer ? 15000 : 3000, fresh)).then(result => {
      const path = new URL(result.url).pathname
      if (path !== url.pathname && !(url.pathname.endsWith('/') && path === url.pathname + 'index.html'))
        throw new Error('Página de cabeçalhos incorreta.')
      const tree = parse(result.body)
      const ids = new Set<number>()
      const info: PageInfo = { flags: parsePostFlags(tree, ids), ids, missing: new Set(), time: Date.now() }
      try { info.options = parseFormOptions(tree, target) }
      catch (error) { info.formError = error }
      if (pending.get(address) === work) {
        boardRetry.delete(address)
        pages.delete(address)
        pages.set(address, info)
        if (pages.size > 64) pages.delete(pages.keys().next().value!)
      }
      return info
    }).catch(error => {
      if (!target.threadId && pending.get(address) === work) {
        // Trocar filtros ou abas não deve insistir numa página indisponível.
        boardRetry.set(address, Date.now() + 15000)
        if (boardRetry.size > 64) boardRetry.delete(boardRetry.keys().next().value!)
      }
      throw error
    }).finally(() => {
      if (pending.get(address) === work) pending.delete(address)
    })
    pending.set(address, work)
    return work
  }
  async function postFlags(address: string, target: PostingTarget, ids: number[], fresh = false) {
    const cached = pages.get(address)
    // Uma edição, mudança de ETag, remoção ou reordenação não cria ícones.
    // Aceitar também recortes diferentes da mesma página da Overboard.
    if (cached && ids.every(id => cached.ids.has(id) ||
        (!fresh && cached.missing.has(id) && Date.now() - cached.time < 15000))) return cached.flags
    const fallback = cached?.flags ?? {}
    if ((boardRetry.get(address) ?? 0) > Date.now()) return fallback
    const load = readPage(address, target, false, fresh).then(info => {
      // O catálogo pode incluir respostas fora do recorte HTML.
      for (const id of ids) if (!info.ids.has(id)) info.missing.add(id)
      return info.flags
    }, () => fallback)
    if (!target.threadId) return load
    // O HTML é opcional. Uma resposta lenta ainda alimenta o cache, sem
    // bloquear a próxima atualização JSON nem reter posts novos por segundos.
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([load, new Promise<PostFlags>(resolve => {
        timer = setTimeout(() => resolve(fallback), cached ? 250 : 3000)
      })])
    } finally { clearTimeout(timer) }
  }
  async function jsonDocument(board: string, path: string, etag?: string, fresh = false) {
    const result = await limited(() => document(fetch, siteUrl(path), 'json', fresh ? undefined : etag,
      page => onVerification?.({ board, page }), 15000, fresh))
    // Um redirecionamento para outra board pode até devolver o mesmo ID de fio.
    const received = new URL(result.url).pathname
    if (received !== path && received.split('/').map(part => encodeURIComponent(decodeURIComponent(part))).join('/') !== path) {
      throw new Error('O site abriu outra página para esse destino.')
    }
    return result
  }
  return {
    clearCache() {
      cacheRevision++
      catalogCache.clear()
      threadCache.clear()
      pages.clear()
      pending.clear()
      boardRetry.clear()
    },
    async probePage(address: string) {
      const original = siteUrl(address)
      const result = await document(fetch, original, 'html', undefined, undefined, 15000, true)
      const resolved = new URL(result.url)
      return resolved.pathname === original.pathname
        || (original.pathname.endsWith('/') && resolved.pathname === original.pathname + 'index.html')
    },
    invalidate(board: string, id: number) {
      // Leituras iniciadas antes da confirmação podem terminar depois da atualização.
      cacheRevision++
      for (const address of [officialPage(board, id), officialPage(board)]) {
        pages.delete(address)
        pending.delete(address)
        boardRetry.delete(address)
      }
      threadCache.delete(boardPath(board) + '/res/' + postNumber(id) + '.json')
      catalogCache.delete(boardPath(board) + '/catalog.json')
    },
    async discover(): Promise<BoardDiscovery> {
      try {
        const home = await limited(() => document(fetch, new URL(ROOT), 'html', undefined, page => onVerification?.({ page })))
        const sidebar = sidebarUrl(home.body, home.url)
        const navigation = sidebar ? await limited(() => document(fetch, sidebar, 'html', undefined, page => onVerification?.({ page }))) : home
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
    async catalog(board: string, fresh = false) {
      const revision = cacheRevision
      const path = boardPath(board) + '/catalog.json'
      const cached = catalogCache.get(path)
      const result = await jsonDocument(board, path, cached?.etag, fresh)
      if (cached && result.unchanged) return cached.data
      const data = parseCatalog(parseJson(result.body), board)
      if (revision !== cacheRevision) return data
      catalogCache.delete(path)
      if (result.etag) {
        catalogCache.set(path, { data, etag: result.etag })
        if (catalogCache.size > 12) catalogCache.delete(catalogCache.keys().next().value!)
      }
      return data
    },
    async formOptions(target: PostingTarget, force = false) {
      const address = officialPage(target.board, target.threadId)
      const cached = pages.get(address)
      if (!force && cached?.options && Date.now() - cached.time < 60000) return cached.options
      const info = await readPage(address, target, true)
      if (!info.options) throw info.formError
      return info.options
    },
    boardFlags(board: string, page: unknown, ids: unknown = []) {
      if (!Array.isArray(ids)) throw new Error('Lista de posts inválida.')
      return postFlags(officialPage(board, undefined, boardPageIndex(page)), { board }, ids.map(postNumber))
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
    async thread(board: string, id: number, fresh = false) {
      const revision = cacheRevision
      const path = boardPath(board) + '/res/' + postNumber(id) + '.json'
      const cached = threadCache.get(path)
      const result = await jsonDocument(board, path, cached?.etag, fresh)
      const address = officialPage(board, id)
      // Um 304 do JSON não confirma que a leitura anterior do HTML funcionou.
      const previous = cached && result.unchanged ? cached.thread : undefined
      if (previous && cached?.completeHeaders) return previous
      const source = previous ?? parseThread(parseJson(result.body), board, id)
      const ids = [id, ...source.replies.map(post => post.id)]
      const flags = await postFlags(address, { board, threadId: id }, ids, fresh)
      const decorate = (post: Thread['op']) => flags[post.id] ? { ...post, estadobola: flags[post.id] } : post
      const thread = Object.keys(flags).length
        ? { ...source, op: decorate(source.op), replies: source.replies.map(decorate) }
        : source
      if (revision !== cacheRevision) return thread
      threadCache.delete(path)
      if (result.etag) {
        const info = pages.get(address)
        const completeHeaders = info?.flags === flags && ids.every(id => info.ids.has(id))
        threadCache.set(path, { thread, etag: result.etag, completeHeaders })
        if (threadCache.size > 48) {
          const oldest = threadCache.keys().next()
          if (!oldest.done) threadCache.delete(oldest.value)
        }
      }
      return thread
    },
  }
}
