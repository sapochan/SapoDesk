import { parseEmbed } from '../shared/embed'
import { parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { Board, CommentPart, CommentStyle, Quote } from '../shared/domain'
import { boardCode, postNumber, siteUrl } from '../shared/site'

const ignoredTags = new Set(['script', 'style', 'iframe', 'template', 'object', 'svg', 'math', 'noscript'])

function* walk(node: Tree.Node): Generator<Tree.Node> {
  if ('tagName' in node && ignoredTags.has(node.tagName)) return
  yield node
  if ('childNodes' in node) {
    for (const child of node.childNodes) yield* walk(child)
  }
}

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

function attribute(node: Tree.Element, name: string): string | undefined {
  return node.attrs.find(attr => attr.name === name)?.value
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
  spoiler: 'spoiler', quote: 'greentext', unkfunc: 'greentext', heading: 'heading', underline: 'underline',
}

function safeColor(value: string | undefined) {
  const color = value?.trim()
  return color && /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgb(?:a)?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|black|white|purple|orange|yellow|blue|navy|red|lime|green|aqua|cyan|magenta|pink|teal|fuchsia|gray|grey|silver|maroon|olive)$/i.test(color) ? color : undefined
}

function safeLink(value: string | undefined, base: string) {
  if (!value) return
  try {
    const url = new URL(value, base)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Endereço inválido. */ }
}

export function embeddedMedia(value: string) {
  const direct = parseEmbed(value, true)
  if (direct) return direct
  // O vanilla também usa um contêiner com data-video para o player do YouTube.
  function read(node: Tree.Node): ReturnType<typeof parseEmbed> {
    if ('tagName' in node) {
      if (node.tagName === 'iframe') return parseEmbed(attribute(node, 'src') ?? '', true)
      if (ignoredTags.has(node.tagName)) return
      if ((attribute(node, 'class') ?? '').split(/\s+/).includes('video-container')) {
        const id = attribute(node, 'data-video') ?? ''
        if (/^[\w-]{11}$/.test(id)) return { provider: 'youtube', id }
      }
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) {
        const embed = read(child)
        if (embed) return embed
      }
    }
  }
  return value.includes('<') ? read(parseFragment(value)) : undefined
}

export function commentParts(html: string, base: string, local: Omit<Quote, 'postId'>): CommentPart[] {
  const parts: CommentPart[] = []
  type Appearance = Pick<CommentPart, 'color' | 'backgroundColor' | 'href'>
  function pushText(text: string, styles: CommentStyle[], link?: Quote, appearance: Appearance = {}) {
    const formatting = { ...(styles.length ? { styles } : {}), ...appearance }
    if (link) {
      parts.push({ text, quote: link, ...formatting })
      return
    }
    const pattern = />>(\d+)\b/g
    let position = 0
    for (const match of text.matchAll(pattern)) {
      const index = match.index
      const postId = Number(match[1])
      if (!Number.isSafeInteger(postId) || postId <= 0) continue
      if (position < index) parts.push({ text: text.slice(position, index), ...formatting })
      parts.push({ text: match[0], quote: { ...local, postId }, ...formatting })
      position = index + match[0].length
    }
    if (position < text.length) parts.push({ text: text.slice(position), ...formatting })
  }
  function read(node: Tree.Node, styles: CommentStyle[], link?: Quote, appearance: Appearance = {}) {
    if ('value' in node) return pushText(node.value, styles, link, appearance)
    if ('tagName' in node) {
      if (ignoredTags.has(node.tagName)) return
      if (node.tagName === 'br') return pushText('\n', styles)
      const tagStyle = Object.hasOwn(nativeTags, node.tagName) ? nativeTags[node.tagName] : undefined
      const classStyles = (attribute(node, 'class') ?? '').split(/\s+/).flatMap(name =>
        Object.hasOwn(nativeClasses, name) ? nativeClasses[name]! : [])
      styles = [...new Set([...styles, ...(tagStyle ? [tagStyle] : []), ...classStyles])]
      const inline = attribute(node, 'style') ?? ''
      const color = safeColor(/(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(inline)?.[1] ?? (node.tagName === 'font' ? attribute(node, 'color') : undefined))
      const backgroundColor = safeColor(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(inline)?.[1])
      if (color || backgroundColor) appearance = { ...appearance, ...(color ? { color } : {}), ...(backgroundColor ? { backgroundColor } : {}) }
      if (node.tagName === 'a') {
        const href = attribute(node, 'href')
        if (href && /^>>/.test(textOf(node).trim())) link = linkedQuote(href, base)
        const targetLink = !link && safeLink(href, base)
        if (targetLink) appearance = { ...appearance, href: targetLink }
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(child => read(child, styles, link, appearance))
    if ('tagName' in node && ['p', 'pre', 'div'].includes(node.tagName)) pushText('\n', styles)
  }
  read(parseFragment(html), [])
  return parts
}
