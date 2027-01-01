import { parseEmbed, youtubeId } from '../shared/embed'
import { parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { Board, CommentPart, CommentStyle, PostFlags, Quote } from '../shared/domain'
import { boardCode, estadobolaPath, postNumber, siteUrl } from '../shared/site'
import { commentLink } from './comment-links'

const ignoredTags = new Set(['script', 'style', 'iframe', 'template', 'object', 'svg', 'math', 'noscript'])

function* walk(node: Tree.Node): Generator<Tree.Node> {
  if ('tagName' in node && ignoredTags.has(node.tagName)) return
  yield node
  if ('childNodes' in node) {
    for (const child of node.childNodes) yield* walk(child)
  }
}

const messageBlocks = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'pre', 'section'])

function textOf(node: Tree.Node): string {
  let text = ''
  for (const child of walk(node)) {
    if ('value' in child) text += child.value
    else if ('tagName' in child && child.tagName === 'br') text += '\n'
  }
  return text
}

export function plainText(value: string): string {
  return textOf(parseFragment(value))
}

export function serverMessage(value: string): string {
  const lines: string[] = []
  function read(node: Tree.Node) {
    if ('value' in node) lines.push(node.value)
    const tag = 'tagName' in node ? node.tagName : ''
    if (ignoredTags.has(tag)) return
    const block = messageBlocks.has(tag)
    if (block || tag === 'br') lines.push('\n')
    if ('childNodes' in node) node.childNodes.forEach(read)
    if (block) lines.push('\n')
  }
  read(parseFragment(value))
  return lines.join('').replace(/[^\S\n]+/g, ' ')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n')
}

function attribute(node: Tree.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value
}

export function isVerificationHtml(html: string, address: string): boolean {
  if (!html.includes('contact.php') || !html.includes('captcha')) return false
  let page: URL
  try { page = siteUrl(address) } catch { return false }
  for (const node of walk(parse(html))) {
    if (!('tagName' in node) || node.tagName !== 'form' || attribute(node, 'name') !== 'contact'
        || attribute(node, 'method')?.toLowerCase() !== 'post') continue
    try {
      const action = siteUrl(attribute(node, 'action') ?? '', page.href)
      if (action.origin !== page.origin || action.pathname !== '/contact.php') continue
    } catch { continue }
    const fields = [...walk(node)].filter((child): child is Tree.Element =>
      'tagName' in child && (child.tagName === 'input' || child.tagName === 'textarea') && attribute(child, 'form') === undefined)
    const hasField = (name: string, tag: string) => {
      const matching = fields.filter(field => attribute(field, 'name') === name)
      return matching.length === 1 && matching[0].tagName === tag
        && (tag === 'textarea' || (attribute(matching[0], 'type') ?? 'text').toLowerCase() === 'text')
    }
    if (hasField('body', 'textarea') && ['email', 'name', 'captcha', 'check'].every(name => hasField(name, 'input'))) return true
  }
  return false
}

// A API JSON não contém o ícone. Só aceitar o cabeçalho nativo associado
// ao checkbox daquele post, nunca imagens do comentário ou da lista de anexos.
export function parsePostFlags(html: string | Tree.Document, ids?: Set<number>): PostFlags {
  const flags: PostFlags = {}
  if (typeof html === 'string' && !ids && !html.includes('/static/bolas/')) return flags
  const has = (element: Tree.Element, name: string) => attribute(element, 'class')?.split(/\s+/).includes(name)
  for (const node of walk(typeof html === 'string' ? parse(html) : html)) {
    if (!('tagName' in node) || node.tagName !== 'p' || !has(node, 'intro')) continue
    let owner: number | undefined
    let inBody = false
    for (let parent = node.parentNode; parent && 'tagName' in parent; parent = parent.parentNode) {
      if (has(parent, 'body')) {
        inBody = true
        break
      }
      const match = /^(?:reply|op)_(\d+)$/.exec(attribute(parent, 'id') ?? '')
      if (match) owner ??= Number(match[1])
    }
    if (inBody) continue
    for (const label of node.childNodes) {
      if (!('tagName' in label) || label.tagName !== 'label') continue
      const id = Number(/^delete_(\d+)$/.exec(attribute(label, 'for') ?? '')?.[1])
      if (!Number.isSafeInteger(id) || id < 1 || (owner !== undefined && owner !== id)) continue
      ids?.add(id)
      for (const img of label.childNodes) {
        if (!('tagName' in img) || img.tagName !== 'img' || !has(img, 'flag')) continue
        const path = attribute(img, 'src') ?? ''
        if (!estadobolaPath.test(path)) continue
        const size = (key: string) => {
          const value = Number(attribute(img, key))
          return Number.isInteger(value) && value > 0 && value <= 128 ? value : undefined
        }
        flags[id] = { url: 'chan-media://1500chan' + path, alt: (attribute(img, 'alt') ?? '').slice(0, 128),
          title: attribute(img, 'title')?.slice(0, 128), width: size('width'), height: size('height') }
      }
    }
  }
  return flags
}

export function navigationBoards(html: string, base: string): Board[] {
  const boards = new Map<string, Board>()
  for (const node of walk(parse(html))) {
    if (!('tagName' in node) || node.tagName !== 'a') continue
    const href = attribute(node, 'href')
    if (!href) continue
    try {
      const url = siteUrl(href, base)
      const match = /^\/([^/]+)(?:\/(?:index\.html|catalog\.html)?)?$/.exec(url.pathname)
      if (!match || url.search || url.hash || (!url.pathname.includes('/', 1) && !href.endsWith('/'))) continue
      const code = boardCode(decodeURIComponent(match[1]))
      const name = textOf(node).trim()
      if (name && !boards.has(code)) boards.set(code, { code, name: name.slice(0, 120) })
    } catch {
      // Navigation also contains external and non-board links.
    }
  }
  return [...boards.values()]
}

export function sidebarUrl(html: string, base: string): URL | undefined {
  const document = parse(html)
  function scan(node: Tree.Node): URL | undefined {
    if ('tagName' in node && (node.tagName === 'iframe' || node.tagName === 'frame')) {
      try {
        const url = siteUrl(attribute(node, 'src') ?? '', base)
        if (url.pathname === '/sidebar.html' && !url.search && !url.hash) return url
      } catch {
        return undefined
      }
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) {
        const match = scan(child)
        if (match) return match
      }
    }
  }
  return scan(document)
}

function linkedQuote(href: string, base: string): Quote | undefined {
  try {
    const url = siteUrl(href, base)
    const path = /^\/([^/]+)\/res\/(\d+)\.html$/.exec(url.pathname)
    const hash = /^#(?:p)?(\d+)$/.exec(url.hash)
    if (!path || !hash) return
    return {
      board: boardCode(decodeURIComponent(path[1])),
      threadId: postNumber(path[2]),
      postId: postNumber(hash[1]),
    }
  } catch {
    return undefined
  }
}

const nativeTags: Partial<Record<string, CommentStyle>> = {
  strong: 'bold', b: 'bold', em: 'italic', i: 'italic', del: 'strike', s: 'strike',
  strike: 'strike', u: 'underline', code: 'code', pre: 'code', h1: 'heading', h2: 'heading', h3: 'heading',
}
const nativeClasses: Partial<Record<string, CommentStyle>> = {
  spoiler: 'spoiler', quote: 'greentext', unkfunc: 'greentext', redtext: 'redtext', bluetext: 'bluetext',
  heading: 'heading', underline: 'underline',
}

export function safeColor(value: string | undefined) {
  const color = value?.trim()
  return color && /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgb(?:a)?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|black|white|purple|orange|yellow|blue|navy|red|lime|green|aqua|cyan|magenta|pink|teal|fuchsia|gray|grey|silver|maroon|olive)$/i.test(color) ? color : undefined
}

export function embeddedMedia(value: string) {
  const direct = parseEmbed(value, true)
  if (direct) return direct
  // O vanilla também usa um contêiner com data-video para o player do YouTube.
  function read(node: Tree.Node, spoiler = false): ReturnType<typeof parseEmbed> {
    if ('tagName' in node) {
      const classes = (attribute(node, 'class') ?? '').split(/\s+/)
      spoiler ||= classes.includes('spoiler')
      if (node.tagName === 'iframe') {
        const embed = parseEmbed(attribute(node, 'src') ?? '', true)
        return embed && spoiler ? { ...embed, spoiler } : embed
      }
      if (ignoredTags.has(node.tagName)) return
      if (classes.includes('video-container')) {
        const id = attribute(node, 'data-video') ?? ''
        if (youtubeId(id)) return { provider: 'youtube', id, ...(spoiler ? { spoiler } : {}) }
      }
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) {
        const embed = read(child, spoiler)
        if (embed) return embed
      }
    }
  }
  return value.includes('<') ? read(parseFragment(value)) : undefined
}

// "com" é HTML, inclusive quando contém somente texto. Uma sequência >>123
// sem âncora não indica uma relação entre posts (nem mesmo em greentext).
export function commentParts(html: string, base: string): CommentPart[] {
  const parts: CommentPart[] = []
  type Appearance = Pick<CommentPart, 'color' | 'backgroundColor' | 'href' | 'linkProof' | 'unavailableQuote'>
  function pushText(text: string, styles: CommentStyle[], link?: Quote, appearance: Appearance = {}) {
    if (text) parts.push({ text, ...(link ? { quote: link } : {}), ...(styles.length ? { styles } : {}), ...appearance })
  }
  function read(node: Tree.Node, styles: CommentStyle[], link?: Quote, appearance: Appearance = {}) {
    if ('value' in node) return pushText(node.value, styles, link, appearance)
    if ('tagName' in node) {
      if (ignoredTags.has(node.tagName)) return
      if (node.tagName === 'br') return pushText('\n', styles)
      const tagStyle = Object.hasOwn(nativeTags, node.tagName) ? nativeTags[node.tagName] : undefined
      const classes = (attribute(node, 'class') ?? '').split(/\s+/)
      const classStyles = classes.flatMap(name =>
        Object.hasOwn(nativeClasses, name) ? nativeClasses[name]! : [])
      styles = [...new Set([...styles, ...(tagStyle ? [tagStyle] : []), ...classStyles])]
      const inline = attribute(node, 'style') ?? ''
      const color = safeColor(/(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(inline)?.[1] ?? (node.tagName === 'font' ? attribute(node, 'color') : undefined))
      const backgroundColor = safeColor(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(inline)?.[1])
      if (color || backgroundColor) appearance = { ...appearance, ...(color ? { color } : {}), ...(backgroundColor ? { backgroundColor } : {}) }
      if (!link && !appearance.href && classes.includes('deadlink')) {
        // O destino morto serve só para procurar uma cópia. Sem href, aceitar
        // apenas o marcador local explícito, nunca números soltos no comentário.
        const text = textOf(node).trim()
        const href = attribute(node, 'href') ?? (/^>>\d+$/.test(text) ? '#' + text.slice(2) : '')
        const unavailableQuote = href && text.startsWith('>>') && linkedQuote(href, base)
        if (unavailableQuote) appearance = { ...appearance, unavailableQuote }
      } else if (node.tagName === 'a' && !classes.includes('deadlink')) {
        const href = attribute(node, 'href')
        if (href && /^>>/.test(textOf(node).trim())) link = linkedQuote(href, base)
        const targetLink = !link && commentLink(href, base)
        if (targetLink) appearance = { ...appearance, ...targetLink }
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(child => read(child, styles, link, appearance))
    if ('tagName' in node && ['p', 'pre', 'div'].includes(node.tagName)) pushText('\n', styles)
  }
  read(parseFragment(html), [])
  return parts
}
