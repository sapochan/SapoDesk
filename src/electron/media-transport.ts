import { net, type Session } from 'electron'
import { retryAfter, type Fetch } from './adapter'
import { createMediaAccess, mediaUrl } from './media-origin'
import { compatibleMediaType, imageTypes, videoTypes } from './vichan'
import { extension, mimeByExtension } from '../shared/composer'

export function createManualSessionFetch(siteSession: Session): Fetch {
  const fallback = siteSession.fetch.bind(siteSession)
  return async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    // session.fetch rejeita o redirecionamento manual do POST de exclusão.
    // net.request permite observar o status sem seguir nem repetir o POST.
    const form = method === 'POST' && init.body instanceof URLSearchParams ? init.body : undefined
    if (init.redirect !== 'manual' || (method !== 'GET' && method !== 'HEAD' && !form)) {
      return fallback(url, init)
    }
    return new Promise<Response>((resolve, reject) => {
      if (init.signal?.aborted) {
        reject(init.signal.reason ?? new DOMException('Aborted', 'AbortError'))
        return
      }
      const req = net.request({ url, method, session: siteSession, redirect: 'manual', useSessionCookies: true })
      if (init.headers) {
        const entries = init.headers instanceof Headers
          ? init.headers.entries()
          : Array.isArray(init.headers) ? init.headers : Object.entries(init.headers)
        for (const [name, value] of entries) {
          if (value !== undefined) req.setHeader(name, String(value))
        }
      }
      // Resolver os cabeçalhos não conclui o corpo. Mantenha o sinal até end/cancel.
      let body: ReadableStreamDefaultController<Uint8Array> | undefined
      let settled = false
      const onAbort = () => {
        if (settled) return
        settled = true
        const reason = init.signal?.reason ?? new DOMException('Aborted', 'AbortError')
        if (body) body.error(reason)
        else reject(reason)
        req.abort()
      }
      init.signal?.addEventListener('abort', onAbort, { once: true })
      const finish = (action: () => void) => {
        if (settled) return
        settled = true
        init.signal?.removeEventListener('abort', onAbort)
        action()
      }
      const toHeaders = (raw: Record<string, string | string[]> | undefined) => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(raw ?? {})) {
          if (Array.isArray(value)) value.forEach(item => headers.append(name, item))
          else if (typeof value === 'string') headers.set(name, value)
        }
        return headers
      }
      req.on('redirect', (statusCode, _method, redirectUrl, responseHeaders) => {
        const headers = toHeaders(responseHeaders)
        if (redirectUrl && !headers.has('location')) headers.set('location', redirectUrl)
        finish(() => resolve(new Response(null, { status: statusCode, headers })))
        req.abort()
      })
      req.on('response', response => {
        if (settled) return
        const headers = toHeaders(response.headers)
        const status = response.statusCode ?? 200
        if ([204, 205, 304].includes(status) || method === 'HEAD') {
          response.on('data', () => {})
          finish(() => resolve(new Response(null, { status, headers })))
          return
        }
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            body = controller
            response.on('end', () => finish(() => controller.close()))
            response.on('aborted', () => finish(() => controller.error(new Error('Transferência interrompida.'))))
            response.on('error', error => finish(() => controller.error(error)))
            response.on('data', (chunk: Buffer) => {
              if (!settled) controller.enqueue(new Uint8Array(chunk))
            })
          },
          cancel() {
            finish(() => req.abort())
          },
        })
        resolve(new Response(stream, { status, headers }))
      })
      req.on('error', error => {
        finish(() => body ? body.error(error) : reject(new TypeError(error.message)))
      })
      if (form) {
        req.setHeader('Content-Type', 'application/x-www-form-urlencoded')
        req.write(form.toString())
      }
      req.end()
    })
  }
}

export function mediaHandler(media: ReturnType<typeof createMediaAccess>) {
  return async (request: Request) => {
    try {
      const url = new URL(request.url)
      if (request.method !== 'GET' || url.protocol !== 'chan-media:') return new Response(null, { status: 400 })
      const target = mediaUrl(url.href)
      const fileName = target.pathname.split('/').at(-1) ?? ''
      const lower = extension(fileName)
      const audio = Object.fromEntries(Object.entries(mimeByExtension).filter(([, type]) => type.startsWith('audio/')))
      const types = /\/(?:thumb|static)\//.test(target.pathname) ? imageTypes : { ...imageTypes, ...videoTypes, ...audio }
      if (!Object.hasOwn(types, lower)) {
        media.unsupported(target)
        return new Response(null, { status: 415, headers: { 'Cache-Control': 'no-store' } })
      }
      const range = request.headers.get('range')
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120000)])
      const headersToSend = range && /^bytes=(?:\d+-\d*|-\d+)$/.test(range) ? { Range: range } : undefined
      let response = await media.get(target, signal, headersToSend)
      if (response.status === 404 && /\/thumb\/.*\.jpg$/i.test(target.pathname)) {
        await response.body?.cancel()
        const alternate = new URL(target)
        alternate.pathname = target.pathname.slice(0, -4) + '.jpeg'
        try {
          response = await media.get(alternate, signal, headersToSend)
          media.setStatus(target, media.status(alternate.href))
        } catch (error) {
          media.setStatus(target, 'temporary')
          throw error
        }
      }
      const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if (!response.ok || !compatibleMediaType(contentType, types[lower])) {
        await response.body?.cancel()
        if (response.ok) media.unsupported(target)
        return new Response(null, { status: response.ok ? 415 : response.status >= 400 ? response.status : 502,
          headers: { 'Cache-Control': 'no-store' } })
      }
      const headers = new Headers({ 'Content-Type': types[lower], 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' })
      for (const name of ['Content-Range', 'Accept-Ranges', 'Content-Length']) {
        const value = response.headers.get(name)
        if (value && (name !== 'Content-Length' || !response.headers.has('content-encoding'))) headers.set(name, value)
      }
      if (!response.body) {
        media.setStatus(target, 'temporary')
        return new Response(null, { status: 502 })
      }
      const reader = response.body.getReader()
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const part = await reader.read()
            if (part.done) controller.close()
            else controller.enqueue(part.value)
          } catch (error) {
            if (!request.signal.aborted) media.setStatus(target, 'temporary')
            controller.error(error)
          }
        },
        cancel: () => reader.cancel(),
      })
      return new Response(stream, { status: response.status, headers })
    } catch {
      return new Response(null, { status: 502 })
    }
  }
}

export function isolatedCoverFetch(partition: Session): Fetch {
  partition.webRequest.onBeforeRequest(({ url, method }, done) => {
    done({ cancel: method !== 'GET' || !/^https:\/\/img\.youtube\.com\/vi\/[\w-]{11}\/0\.jpg$/.test(url) })
  })
  partition.webRequest.onBeforeSendHeaders(({ requestHeaders }, done) => {
    for (const key of Object.keys(requestHeaders)) {
      if (/^(cookie|authorization|proxy-authorization|referer|origin)$/i.test(key)) delete requestHeaders[key]
    }
    done({ requestHeaders })
  })
  return (url, init) => partition.fetch(url, init)
}

// Somente o ID entra na rota. O JPEG é buscado na partição externa efêmera.
export function youtubeCoverHandler(fetch: Fetch) {
  let blockedUntil = 0
  return async (request: Request) => {
    const match = /^chan-media:\/\/youtube\/([\w-]{11})\.jpg$/.exec(request.url)
    if (!match || request.method !== 'GET') return new Response(null, { status: 400 })
    if (Date.now() < blockedUntil) return new Response(null, { status: 429 })
    const limit = 1024 * 1024
    try {
      const response = await fetch('https://img.youtube.com/vi/' + match[1] + '/0.jpg', {
        method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      })
      if (response.status === 429 || response.status === 503) {
        blockedUntil = Date.now() + Math.max(60000, retryAfter(response.headers.get('retry-after')))
      }
      const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if (response.status !== 200 || type !== 'image/jpeg' || !response.body || Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel()
        return new Response(null, { status: 502 })
      }
      const reader = response.body.getReader()
      let size = 0
      const chunks: Uint8Array[] = []
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          size += chunk.value.byteLength
          if (size > limit) return new Response(null, { status: 413 })
          chunks.push(chunk.value)
        }
      } finally { await reader.cancel().catch(() => {}) }
      const bytes = Buffer.concat(chunks)
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return new Response(null, { status: 415 })
      return new Response(bytes, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } })
    } catch {
      return new Response(null, { status: 502 })
    }
  }
}
