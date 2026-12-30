import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import { get as http } from 'node:http'
import { get as https } from 'node:https'
import { extension, validFilename } from '../shared/composer'
import { imageLink, searchHost, type Engine } from '../shared/internet'
import { verifiedExtension } from './file-format'

export const maxImage = 64 * 1024 * 1024
export function searchUrl(engine: Engine, query: string, gif: boolean) {
  if (typeof query !== 'string' || !query.trim() || query.length > 500) throw Error('Informe uma pesquisa.')
  const q = query.trim()
  switch (engine) {
    case 'google': return 'https://www.google.com/search?udm=2&q=' + encodeURIComponent(q) + (gif ? '&tbs=itp:animated' : '')
    case 'bing': return 'https://www.bing.com/images/search?q=' + encodeURIComponent(q) + (gif ? '&qft=%2Bfilterui%3Aphoto-animatedgif' : '')
    case 'duckduckgo': return 'https://duckduckgo.com/?iax=images&ia=images&q=' + encodeURIComponent(q) + (gif ? '&iaf=type%3Agif' : '')
    default: throw Error('Mecanismo inválido.')
  }
}

const blocked = new BlockList()
for (const [base, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(base, bits)
export function publicAddress(address: string) {
  if (isIP(address) === 4) return !blocked.check(address)
  return isIP(address) === 6 && /^[23]/.test(address) && !/^(?:2001:(?:0*:|db8:)|2002:)/i.test(address)
}

export function webUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 16384 || !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)
    || /[\x00-\x20\x7f\\]/.test(value)) return
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/, '')
    if (url.username || url.password || url.port || !host.includes('.') || host.includes('..') || host.endsWith('.') || isIP(host) || /(^|\.)(localhost|local|internal|lan|home|onion|1500chan\.org)$/i.test(host)) return
    return url
  } catch { return }
}

export async function publicHost(hostname: string) {
  const records = await lookup(hostname, { all: true })
  if (!records.length || records.some(row => !publicAddress(row.address))) throw Error('Destino não público.')
  return records.find(row => row.family === 4) ?? records[0]
}

const preview = (url: URL) => url.hostname === 'th.bing.com' || /(^|\.)(gstatic\.com|mm\.bing\.net|duckduckgo\.com)$/.test(url.hostname)
  || /(?:^|[./_-])(?:thumb(?:nail)?s?|preview|small)(?:[./_-]|$)/i.test(url.pathname)
const embedded = (url: URL | undefined, key: string) => webUrl(url?.searchParams.get(key))

// Endereços de links públicos, menu nativo e arraste.
export function imageSource(src: string, link = '', page = '') {
  const image = webUrl(src), anchor = webUrl(link), current = webUrl(page)
  const provider = anchor && searchHost(anchor.hostname)
  const linked = (provider && (embedded(anchor, 'imgurl') ?? embedded(anchor, 'mediaurl') ?? embedded(anchor, 'murl')))
    || (anchor && imageLink(anchor.href) && !preview(anchor) && anchor)
    || (image?.hostname === 'external-content.duckduckgo.com' && embedded(image, 'u')) || undefined
  const full = linked?.hostname === 'th.bing.com' ? embedded(linked, 'riu') ?? linked : linked
  const origin = (provider && (embedded(anchor, 'imgrefurl') ?? embedded(anchor, 'rurl')))
    || (anchor && !provider && !imageLink(anchor.href) && anchor)
    || (current && !searchHost(current.hostname) && current.href !== image?.href ? current : undefined)
  const inline = /^data:image\/(?:gif|png|jpeg|webp|bmp|avif);base64,/i.test(src) && src.length < 8 * 1024 ** 2
  const url = full?.href ?? image?.href ?? (inline ? src : undefined)
  const thumbnail = full ? preview(full) : inline || !!image && preview(image)
  return { url, thumbnail, original: thumbnail ? undefined : full?.href, origin: origin?.href }
}

export function imageName(name: string, bytes: Buffer) {
  const type = verifiedExtension(bytes)
  if (!type || !['jpg', 'png', 'gif', 'bmp', 'webp', 'avif'].includes(type)) throw Error('O arquivo recebido não é uma imagem compatível.')
  if (type === 'gif' && bytes.at(-1) !== 0x3b) throw Error('GIF incompleto.')
  const ext = extension(name)
  const stem = ext ? name.slice(0, -ext.length - 1) : name
  try {
    if (/^\.|[\u202a-\u202e\u2066-\u2069]/.test(stem) || !stem) throw Error()
    return validFilename(stem + '.' + type)
  } catch { return 'imagem-' + Date.now() + '.' + type }
}

function request(url: URL, signal: AbortSignal) {
  return publicHost(url.hostname).then(record => new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    // Fixar o endereço validado para esta conexão, mantendo Host e TLS do domínio.
    const get = url.protocol === 'https:' ? https : http
    get(url, { signal, agent: false, family: record.family,
      lookup: (_host, _options, done) => done(null, record.address, record.family),
      headers: { Accept: 'image/*', 'User-Agent': 'SapoDesk/0.1 (desktop image importer)' },
    }, resolve).on('error', reject)
  }))
}

export async function fetchImage(input: string, signal: AbortSignal, progress: (size: number, total?: number) => void,
  connect = request, thumbnailHost?: (url: URL) => boolean) {
  const maximum = thumbnailHost ? 384 * 1024 : maxImage
  const tooLarge = thumbnailHost ? 'A miniatura excede 384 KiB.' : 'O arquivo excede 64 MiB.'
  let url = webUrl(input)
  for (let n = 0; n <= 5; n++) {
    signal.throwIfAborted()
    if (!url || thumbnailHost && !thumbnailHost(url)) throw Error('Informe uma URL pública HTTP ou HTTPS de imagem.')
    const response = await connect(url, signal).catch(() => { throw Error('Não foi possível conectar ao servidor da imagem.') })
    const status = response.statusCode
    try {
      if (status && [301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        const next = URL.parse(response.headers.location, url)
        url = next && !(url.protocol === 'https:' && next.protocol === 'http:') ? webUrl(next.href) : undefined
        continue
      }
      if (status !== 200) throw Error('Imagem indisponível (HTTP ' + status + ').')
      const total = Number(response.headers['content-length']) || undefined
      const chunks: Buffer[] = []
      let size = 0, last = 0
      if (total && total > maximum) throw Error(tooLarge)
      for await (const chunk of response) {
        signal.throwIfAborted()
        size += chunk.length
        if (size > maximum) throw Error(tooLarge)
        chunks.push(chunk)
        if (Date.now() - last >= 100) { progress(size, total); last = Date.now() }
      }
      signal.throwIfAborted()
      if (!size || total && size !== total) throw Error('Download incompleto.')
      let name = url.pathname.split('/').at(-1) ?? ''
      try { name = decodeURIComponent(name) } catch { name = '' }
      progress(size, total)
      return { bytes: Buffer.concat(chunks, size), name, thumbnail: preview(url) }
    } finally { response.destroy() }
  }
  throw Error('Muitos redirecionamentos.')
}
