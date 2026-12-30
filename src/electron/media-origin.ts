import { siteGet, retryAfter, type Fetch } from './adapter'
import { compatibleMediaType, imageTypes, videoTypes } from './vichan'
import { boardPath, estadobolaPath, ROOT, siteUrl } from '../shared/site'
import { extension, mimeByExtension } from '../shared/composer'

export type MediaFailure = 'verification' | 'missing' | 'temporary' | 'unsupported'
export type MediaProbeResult = 'ok' | 'verification' | 'missing' | 'temporary'
export const verificationUrl = 'https://1500chan.org/404.html'

export function isVerificationLocation(location: string | null): boolean {
  if (!location) return false
  try {
    const parsed = new URL(location, ROOT)
    return ['http:', 'https:'].includes(parsed.protocol)
      && ['1500chan.org', 'www.1500chan.org'].includes(parsed.host)
      && !parsed.username && !parsed.password
      && (!parsed.port || (parsed.protocol === 'http:' && parsed.port === '80') || (parsed.protocol === 'https:' && parsed.port === '443'))
      && parsed.pathname === '/404.html'
  } catch {
    return false
  }
}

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

export function mediaFailure(status: number, location: string | null, mitigated: string | null): MediaFailure | undefined {
  if (isVerificationLocation(location)) return 'verification'
  if (status === 401 || status === 403 || mitigated === 'challenge') return 'verification'
  if (status === 404 || status === 410) return 'missing'
  if (status >= 300) return 'temporary'
}

export function isVerificationHtml(value: string): boolean {
  return /<form\b[^>]*\baction=(?:["'](?:https?:\/\/(?:www\.)?1500chan\.org)?\/contact\.php(?:\?[^"']*)?["']|(?:https?:\/\/(?:www\.)?1500chan\.org)?\/contact\.php(?:[?\s/>]))/i.test(value)
    && /\bname=(?:["']captcha["']|captcha(?=[\s/>]))/i.test(value)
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

export function createMediaAccess(fetch: Fetch, onVerification?: (url: URL) => void) {
  let verificationUntil = 0
  let rateUntil = 0
  const failed = new Map<string, MediaFailure>()
  const record = (url: URL, failure: MediaFailure) => {
    if (failed.size >= 1000) failed.delete(failed.keys().next().value ?? '')
    failed.set(url.pathname, failure)
  }
  const markVerification = (url: URL, notify: boolean) => {
    verificationUntil = Date.now() + 120000
    record(url, 'verification')
    if (notify) onVerification?.(url)
  }

  async function requestMedia(url: URL, signal: AbortSignal, headers: HeadersInit | undefined, notify: boolean): Promise<Response> {
    let detected: MediaFailure | undefined
    const guardedFetch: Fetch = async (address, init) => {
      const initial = mediaUrl(address)
      const response = await fetch(initial.href, { ...init, redirect: 'manual' })
      if (response.url && isVerificationLocation(response.url)) {
        await cancelBody(response)
        detected = 'verification'
        markVerification(url, notify)
        return new Response(null, { status: 428 })
      }
      let finalUrl = initial
      if (response.url) {
        try {
          finalUrl = siteUrl(response.url)
        } catch (error) {
          await cancelBody(response)
          throw error
        }
      }
      if (!['1500chan.org', 'www.1500chan.org'].includes(finalUrl.host) || finalUrl.protocol !== 'https:') {
        await cancelBody(response)
        throw new Error('Endereço fora do site oficial.')
      }
      detected = mediaFailure(response.status,
        finalUrl.pathname === '/404.html' ? finalUrl.href : response.headers.get('location'),
        response.headers.get('cf-mitigated'))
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
      if (/text\/html/i.test(type)) {
        const preview = await contentPreview(response)
        if (isVerificationHtml(preview) || isVerificationLocation(resolvedUrl.href)) {
          markVerification(url, notify)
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
        const response = await requestMedia(target, signal, { Range: 'bytes=0-2047' }, false)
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
        if (isVerificationHtml(sample) || /^\s*<(?:!doctype\s+html|html)\b/i.test(sample)) return 'verification'
        failed.delete(target.pathname)
        return 'ok'
      } catch {
        return 'temporary'
      }
    },
  }
}
