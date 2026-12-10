import type { BoardDiscovery, Thread } from '../shared/domain'
import { boardPath, postNumber, ROOT, siteUrl } from '../shared/site'
import { historicalBoards } from './historical-boards'
import { navigationBoards, sidebarUrl } from './html'
import { parseCatalog, parseThread } from './vichan'

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export async function siteGet(fetch: Fetch, initial: URL, signal: AbortSignal, headers?: HeadersInit) {
  let url = siteUrl(initial.href)
  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(url.href, {
      method: 'GET', credentials: 'include', redirect: 'manual', headers, signal,
    })
    const location = response.headers.get('location')
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return { response, url }
    await response.body?.cancel()
    url = siteUrl(location, url.href)
  }
  throw new Error('O site retornou redirecionamentos demais.')
}

export class SiteError extends Error {
  constructor(message: string, readonly retryAfterMs: number, readonly globalCooldown = false) { super(message) }
}

export function retryAfter(value: string | null, now = Date.now()): number {
  if (value && /^\d+$/.test(value)) return Math.min(Number(value) * 1000, Number.MAX_SAFE_INTEGER - now)
  const date = value ? Date.parse(value) : NaN
  return Number.isFinite(date) ? Math.max(0, date - now) : 0
}

function checkStatus(response: Response) {
  if (response.status === 401 || response.status === 403 || response.headers.get('cf-mitigated') === 'challenge') {
    throw new SiteError('Acesso restrito. Abra o site oficial e confira se a página solicita verificação.', 120000)
  }
  if (response.ok) return
  const delay = retryAfter(response.headers.get('retry-after'))
  if (response.status === 429) {
    throw new SiteError('Limite de requisições atingido. Aguarde antes de atualizar.', Math.max(delay, 60000), true)
  }
  if (response.status === 503 && delay) throw new SiteError('O site está temporariamente indisponível.', delay, true)
  if (response.status === 404) throw new Error('Board ou fio indisponível (404).')
  throw new Error('O site retornou HTTP ' + response.status + '.')
}

const maxDocumentBytes = 12 * 1024 * 1024

async function document(fetch: Fetch, url: URL, kind: 'html' | 'json', etag?: string) {
  const signal = AbortSignal.timeout(15000)
  try {
    const headers = new Headers({ Accept: kind === 'json' ? 'application/json' : 'text/html' })
    if (etag) headers.set('If-None-Match', etag)
    const result = await siteGet(fetch, url, signal, headers)
    const { response } = result
    const reader = response.body?.getReader()
    try {
      if (etag && response.status === 304) return { body: '', url: result.url.href, etag, unchanged: true }
      checkStatus(response)
      const type = response.headers.get('content-type') ?? ''
      if (kind === 'json' && /text\/html/i.test(type)) {
        throw new SiteError('O site devolveu uma página HTML. Confira o acesso no site oficial.', 120000)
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
      return { body: body + decoder.decode(), url: result.url.href, etag: response.headers.get('etag') ?? undefined, unchanged: false }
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

export function createAdapter(fetch: Fetch) {
  let blockedUntil = 0
  const threadCache = new Map<string, { thread: Thread; etag: string }>()
  async function limited<T>(read: () => Promise<T>) {
    if (Date.now() < blockedUntil) throw new SiteError('Aguarde o intervalo solicitado pelo servidor.', blockedUntil - Date.now())
    try { return await read() }
    catch (error) {
      if (error instanceof SiteError && error.globalCooldown) {
        blockedUntil = Math.max(blockedUntil, Date.now() + error.retryAfterMs)
      }
      throw error
    }
  }
  return {
    invalidate(board: string, id: number) { threadCache.delete(boardPath(board) + '/res/' + postNumber(id) + '.json') },
    async discover(): Promise<BoardDiscovery> {
      try {
        const home = await limited(() => document(fetch, new URL(ROOT), 'html'))
        const sidebar = sidebarUrl(home.body, home.url)
        const navigation = sidebar ? await limited(() => document(fetch, sidebar, 'html')) : home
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
    async catalog(board: string) {
      const path = boardPath(board) + '/catalog.json'
      const { body } = await limited(() => document(fetch, siteUrl(path), 'json'))
      return parseCatalog(parseJson(body), board)
    },
    async thread(board: string, id: number) {
      const path = boardPath(board) + '/res/' + postNumber(id) + '.json'
      const cached = threadCache.get(path)
      const result = await limited(() => document(fetch, siteUrl(path), 'json', cached?.etag))
      if (cached && result.unchanged) return cached.thread
      const thread = parseThread(parseJson(result.body), board, id)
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
