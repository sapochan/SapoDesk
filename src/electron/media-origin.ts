import { siteGet, retryAfter, type Fetch } from './adapter'
import { isVerificationHtml } from './html'
import { compatibleMediaType, imageTypes, videoTypes } from './vichan'
import { boardPath, estadobolaPath, siteUrl } from '../shared/site'
import { extension, mimeByExtension } from '../shared/composer'

export type MediaFailure = 'verification' | 'missing' | 'temporary' | 'unsupported'
export type MediaProbeResult = 'ok' | 'verification' | 'missing' | 'temporary'
export const verificationUrl = 'https://1500chan.org/404.html'

export function mediaUrl(value: unknown): URL {
  if (typeof value !== 'string') throw new Error('Endereço de mídia inválido.')
  const url = new URL(value)
  if (url.protocol === 'chan-media:' && url.host === '1500chan' && !url.username && !url.password) {
    const search = /^\?retry=\d{1,16}$/.test(url.search) ? '' : url.search
    return mediaUrl('https://1500chan.org' + url.pathname + search + url.hash)
  }
  const official = siteUrl(value)
  if ((official.pathname === '/static/spoiler.png' || estadobolaPath.test(official.pathname)) && !official.search && !official.hash) return official
  const match = /^\/([^/]+)\/(src|thumb)\/([a-z\d_-]{1,100})\.([a-z\d]{1,12})$/i.exec(official.pathname)
  if (!match || official.search || official.hash || !Object.hasOwn(mimeByExtension, match[4].toLowerCase())) {
    throw new Error('Este endereço não aponta para um arquivo de mídia do 1500chan.')
  }
  official.pathname = boardPath(decodeURIComponent(match[1])) + '/' + match[2] + '/' + match[3] + '.' + match[4]
  return official
}

export function mediaFailure(status: number, mitigated: string | null): MediaFailure | undefined {
  if (status === 401 || status === 403 || mitigated === 'challenge') return 'verification'
  if (status === 404 || status === 410) return 'missing'
  if (status >= 300) return 'temporary'
}

async function cancelBody(response: Response | undefined) {
  await response?.body?.cancel().catch(() => {})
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

function expectedMediaType(target: URL): string | undefined {
  const lower = extension(target.pathname.split('/').at(-1) ?? '')
  if (/\/(?:thumb|static)\//.test(target.pathname)) return imageTypes[lower]
  const audio = mimeByExtension[lower]?.startsWith('audio/') ? mimeByExtension[lower] : undefined
  return imageTypes[lower] ?? videoTypes[lower] ?? audio
}

export function createMediaAccess(fetch: Fetch, onVerification?: (url: URL, page?: string) => void) {
  let verificationUntil = 0
  let rateUntil = 0
  const failed = new Map<string, MediaFailure>()
  const record = (url: URL, failure: MediaFailure) => {
    if (failed.size >= 1000) failed.delete(failed.keys().next().value ?? '')
    failed.set(url.pathname, failure)
  }
  const markVerification = (url: URL, notify: boolean, page?: string) => {
    verificationUntil = Date.now() + 120000
    record(url, 'verification')
    if (notify) onVerification?.(url, page)
  }

  async function requestMedia(url: URL, signal: AbortSignal, headers: HeadersInit | undefined, notify: boolean): Promise<Response> {
    let detected: MediaFailure | undefined
    const guardedFetch: Fetch = async (address, init) => {
      const initial = siteUrl(address)
      if (initial.pathname !== '/404.html') mediaUrl(address)
      const response = await fetch(initial.href, { ...init, redirect: 'manual' })
      detected = mediaFailure(response.status, response.headers.get('cf-mitigated'))
      if (response.status === 429 || response.status === 503) {
        rateUntil = Math.max(rateUntil, Date.now() + Math.max(retryAfter(response.headers.get('retry-after')), 15000))
      }
      if (detected === 'verification') {
        await cancelBody(response)
        markVerification(url, notify)
        return new Response(null, { status: 428 })
      }
      return response
    }
    try {
      const { response, url: resolvedUrl } = await siteGet(guardedFetch, url, signal, headers)
      if (response.status === 428) {
        record(url, 'verification')
        return response
      }
      const type = response.headers.get('content-type') ?? ''
      if (/text\/html/i.test(type) || response.status === 404 || response.status === 410) {
        const preview = await contentPreview(response)
        if (isVerificationHtml(preview, resolvedUrl.href)) {
          markVerification(url, notify, resolvedUrl.href)
          return new Response(null, { status: 428 })
        }
        record(url, detected ?? 'temporary')
        return new Response(null, { status: response.ok ? 502 : response.status })
      }
      if (response.ok) {
        try {
          mediaUrl(resolvedUrl.href)
        } catch {
          await cancelBody(response)
          record(url, 'temporary')
          return new Response(null, { status: 502 })
        }
      }
      if (!response.ok) {
        await cancelBody(response)
        record(url, detected ?? (response.status === 404 || response.status === 410 ? 'missing' : 'temporary'))
        return new Response(null, { status: response.status })
      }
      if (detected) record(url, detected)
      else failed.delete(url.pathname)
      return response
    } catch (error) {
      record(url, 'temporary')
      throw error
    }
  }

  return {
    clearCache() {
      for (const [path, failure] of failed) if (failure !== 'verification') failed.delete(path)
    },
    resetVerification() { verificationUntil = 0; failed.clear() },
    setStatus(url: URL, failure?: MediaFailure) {
      if (failure) record(url, failure)
      else failed.delete(url.pathname)
    },
    unsupported(url: URL) { record(url, 'unsupported') },
    status(url: unknown) { return failed.get(mediaUrl(url).pathname) },
    async get(url: URL, signal: AbortSignal, headers?: HeadersInit) {
      if (Date.now() < rateUntil || Date.now() < verificationUntil) {
        const failure = Date.now() < rateUntil ? 'temporary' : 'verification'
        record(url, failure)
        if (failure === 'verification') onVerification?.(url)
        return new Response(null, { status: failure === 'verification' ? 428 : 429 })
      }
      return requestMedia(url, signal, headers, true)
    },
    async probe(url: URL, signal: AbortSignal): Promise<MediaProbeResult> {
      if (Date.now() < rateUntil) return 'temporary'
      const target = mediaUrl(url.href)
      const expected = expectedMediaType(target)
      if (!expected) return 'temporary'
      try {
        const response = await requestMedia(target, signal, { Range: 'bytes=0-2047', 'Cache-Control': 'no-cache' }, false)
        if (response.status === 428) return 'verification'
        if (response.status === 404 || response.status === 410) return 'missing'
        const actual = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        if (!response.ok || !compatibleMediaType(actual, expected) || !response.body) {
          await cancelBody(response)
          return 'temporary'
        }
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let total = 0
        try {
          while (total < 2048) {
            const chunk = await reader.read()
            if (chunk.done) break
            if (chunk.value.byteLength) {
              chunks.push(chunk.value)
              total += chunk.value.byteLength
            }
          }
        } finally { await reader.cancel().catch(() => {}) }
        if (!total) return 'temporary'
        const sample = new TextDecoder().decode(Buffer.concat(chunks).subarray(0, 2048))
        if (/^\s*<(?:!doctype\s+html|html)\b/i.test(sample)) return 'temporary'
        failed.delete(target.pathname)
        return 'ok'
      } catch {
        return 'temporary'
      }
    },
  }
}
