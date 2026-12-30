import { createHmac, randomBytes } from 'node:crypto'
import { siteUrl } from '../shared/site'

// Cada processo autoriza apenas os destinos que o parser encontrou. A assinatura
// é estável entre atualizações e não exige manter uma lista de URLs visitadas.
const key = randomBytes(32)
const sign = (href: string) => createHmac('sha256', key).update(href).digest('base64url')

function safeLink(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value || value.length > 8192 || /[\x00-\x20\x7f\\]|%(?![a-f\d]{2})/i.test(value)) return
  // Não aceitar credenciais vazias ou entradas que URL corrigiria como
  // "https:///host". Caminhos relativos continuam válidos no HTML oficial.
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(value)) {
    const authority = /^(?:https?:)?\/\/([^/?#]+)/i.exec(value)?.[1]
    if (!authority || authority.includes('@')) return
  }
  try {
    const url = new URL(value, base)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 8192) return url
  } catch { /* Endereço inválido. */ }
}

function external(url: URL) {
  return !['1500chan.org', 'www.1500chan.org'].includes(url.hostname.replace(/\.$/, ''))
}

export function commentLink(value: string | undefined, base: string) {
  const url = safeLink(value, base)
  if (!url) return
  if (!external(url)) return { href: url.href }
  try { siteUrl(base) } catch { return }
  return { href: url.href, linkProof: sign(url.href) }
}

export async function openCommentLink(value: unknown, proof: unknown, open: (url: string) => Promise<void>) {
  const url = safeLink(value)
  if (!url || url.href !== value || !external(url) || sign(url.href) !== proof) {
    throw new Error('Link de comentário inválido.')
  }
  await open(url.href)
}
