import { siteGet, retryAfter, type Fetch } from './adapter'
import { boardPath, siteUrl } from '../shared/site'
import { mimeByExtension } from '../shared/composer'

export type MediaFailure = 'verification' | 'missing' | 'temporary' | 'unsupported'
export const verificationUrl = 'https://1500chan.org/404.html'

export function mediaUrl(value: unknown): URL {
  if (typeof value !== 'string') throw new Error('Endereço de mídia inválido.')
  const url = new URL(value)
  if (url.protocol === 'chan-media:' && url.host === '1500chan' && !url.username && !url.password) {
    const search = /^\?retry=\d{1,16}$/.test(url.search) ? '' : url.search
    return mediaUrl('https://1500chan.org' + url.pathname + search + url.hash)
  }
  const official = siteUrl(value)
  if (official.pathname === '/static/spoiler.png' && !official.search && !official.hash) return official
  const match = /^\/([^/]+)\/(src|thumb)\/([a-z\d_-]{1,100})\.([a-z\d]{1,12})$/i.exec(official.pathname)
  if (!match || official.search || official.hash || !Object.hasOwn(mimeByExtension, match[4].toLowerCase())) {
    throw new Error('Este endereço não aponta para um arquivo de mídia do 1500chan.')
  }
  official.pathname = boardPath(decodeURIComponent(match[1])) + '/' + match[2] + '/' + match[3] + '.' + match[4]
  return official
}

export function mediaFailure(status: number, location: string | null, mitigated: string | null): MediaFailure | undefined {
  if (location && /^(?:https?:\/\/(?:www\.)?1500chan\.org)?\/404\.html(?:[?#]|$)/i.test(location)) return 'verification'
  if (status === 401 || status === 403 || mitigated === 'challenge') return 'verification'
  if (status === 404 || status === 410) return 'missing'
  if (status >= 300) return 'temporary'
}

export function isVerificationHtml(value: string): boolean {
  return /<form\b[^>]*\baction=["'](?:https?:\/\/(?:www\.)?1500chan\.org)?\/contact\.php["']/i.test(value)
    && /\bname=["']captcha["']/i.test(value)
}

async function contentPreview(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  try {
    while (text.length < 96 * 1024) {
      const chunk = await reader.read()
      if (chunk.done) break
      text += decoder.decode(chunk.value, { stream: true })
    }
  } finally { await reader.cancel().catch(() => {}) }
  return text + decoder.decode()
}

export function createMediaAccess(fetch: Fetch) {
  let verificationUntil = 0
  let verificationKeys = new Set<string>()
  let rateUntil = 0
  const failed = new Map<string, MediaFailure>()
  const record = (url: URL, failure: MediaFailure) => {
    if (failed.size >= 1000) failed.delete(failed.keys().next().value ?? '')
    failed.set(url.pathname, failure)
  }
  return {
    resetVerification() { verificationUntil = 0; verificationKeys = new Set(); failed.clear() },
    unsupported(url: URL) { record(url, 'unsupported') },
    status(url: unknown) { return failed.get(mediaUrl(url).pathname) },
    async get(url: URL, signal: AbortSignal, headers?: HeadersInit) {
      if (Date.now() < rateUntil || (Date.now() < verificationUntil && verificationKeys.has(url.pathname))) {
        const failure = Date.now() < rateUntil ? 'temporary' : 'verification'
        record(url, failure)
        return new Response(null, { status: failure === 'verification' ? 428 : 429 })
      }
      let detected: MediaFailure | undefined
      const guardedFetch: Fetch = async (address, init) => {
        const response = await fetch(mediaUrl(address).href, init)
        detected = mediaFailure(response.status, response.headers.get('location'), response.headers.get('cf-mitigated'))
        if (response.status === 429 || response.status === 503) {
          rateUntil = Math.max(rateUntil, Date.now() + Math.max(retryAfter(response.headers.get('retry-after')), 15000))
        }
        if (detected === 'verification') {
          verificationKeys.add(url.pathname)
          verificationUntil = Date.now() + 120000
          await response.body?.cancel()
          return new Response(null, { status: 428 })
        }
        return response
      }
      try {
        const { response } = await siteGet(guardedFetch, url, signal, headers)
        const type = response.headers.get('content-type') ?? ''
        if (/text\/html/i.test(type)) {
          if (isVerificationHtml(await contentPreview(response))) {
            verificationKeys.add(url.pathname)
          verificationUntil = Date.now() + 120000
            record(url, 'verification')
            return new Response(null, { status: 428 })
          }
          record(url, detected ?? 'temporary')
          return new Response(null, { status: response.ok ? 502 : response.status })
        }
        const failure = detected
        if (failure) record(url, failure)
        else failed.delete(url.pathname)
        return response
      } catch (error) {
        record(url, 'temporary')
        throw error
      }
    },
  }
}
