export interface FormattingRule {
  label: string
  prefix: string
  suffix: string
  key: string
  multiline: boolean
  toolbar?: boolean
  line: boolean
}

export const defaultRules: FormattingRule[] = [
  { label: 'Negrito', prefix: "'''", suffix: "'''", key: 'b', multiline: false, line: false },
  { label: 'Itálico', prefix: "''", suffix: "''", key: 'i', multiline: false, line: false },
  { label: 'Sublinhado', prefix: '__', suffix: '__', key: 'u', multiline: false, line: false },
  { label: 'Riscado', prefix: '~~', suffix: '~~', key: 'd', multiline: false, line: false },
  { label: 'Spoiler', prefix: '**', suffix: '**', key: 's', multiline: false, line: false },
  { label: 'Código', prefix: '[code]', suffix: '[/code]', key: 'f', multiline: true, line: false },
  { label: 'Greentext', prefix: '>', suffix: '', key: '', multiline: false, line: true, toolbar: false },
  { label: 'Redtext', prefix: '<', suffix: '', key: '', multiline: false, line: true, toolbar: false },
  { label: 'Título', prefix: '==', suffix: '==', key: 'r', multiline: false, line: true },
]

export function insertText(body: string, start: number, end: number, text: string) {
  return { body: body.slice(0, start) + text + body.slice(end), start: start + text.length, end: start + text.length }
}

export function wrapText(body: string, start: number, end: number, rule: FormattingRule) {
  if (rule.line) {
    start = start > 0 ? body.lastIndexOf('\n', start - 1) + 1 : 0
    const newline = body.indexOf('\n', end)
    end = newline === -1 ? body.length : newline
  }
  const selected = body.slice(start, end)
  const wrapped = rule.multiline
    ? rule.prefix + selected + rule.suffix
    : selected.split('\n').map(line => rule.prefix + line + rule.suffix).join('\n')
  const cursor = start + rule.prefix.length
  return { body: body.slice(0, start) + wrapped + body.slice(end), start: cursor,
    end: selected ? start + wrapped.length - rule.suffix.length : cursor }
}

export function quoteText(postId: number, selection?: string): string {
  return '>>' + postId + '\n' + (selection?.trim()
    ? selection.replace(/\r\n?/g, '\n').split('\n').map(line => '>' + line).join('\n') + '\n' : '')
}

type RenderPiece = { text: string; kind?: string; parts?: RenderPiece[]; prefix?: string; suffix?: string }
const paired = [
  { prefix: '[code]', suffix: '[/code]', kind: 'code', multiline: true },
  { prefix: "'''", suffix: "'''", kind: 'bold' },
  { prefix: "''", suffix: "''", kind: 'italic' },
  { prefix: '__', suffix: '__', kind: 'underline' },
  { prefix: '~~', suffix: '~~', kind: 'strike' },
  { prefix: '**', suffix: '**', kind: 'spoiler' },
  { prefix: '==', suffix: '==', kind: 'heading', line: true },
]

export function previewPieces(value: string, depth = 0, allowLineColor = true): RenderPiece[] {
  if (depth > 12) return [{ text: value }]
  const pieces: RenderPiece[] = []
  let pos = 0
  let start = 0
  function insert(piece: RenderPiece, length: number) {
    if (pos > start) pieces.push({ text: value.slice(start, pos) })
    pieces.push(piece)
    pos += length
    start = pos
  }
  while (pos < value.length) {
    const atLine = !pos || value[pos - 1] === '\n'
    const tail = value.slice(pos)
    const quote = /^>>(?:>\/[\p{L}\w$-]+\/)?\d+(?!\d)/u.exec(tail)
    const link = /^https?:\/\/[^\s<>"]+/i.exec(tail)
    if (quote) { insert({ text: quote[0], kind: 'reference' }, quote[0].length); continue }
    if (link) { insert({ text: link[0], kind: 'link' }, link[0].length); continue }
    if (allowLineColor && atLine && (tail.startsWith('<') || (tail.startsWith('>') && !tail.startsWith('>>')))) {
      const end = value.indexOf('\n', pos)
      const content = value.slice(pos, end < 0 ? value.length : end)
      insert({ text: content, kind: tail.startsWith('<') ? 'redtext' : 'greentext', parts: previewPieces(content, depth + 1, false) }, content.length)
      continue
    }
    let found = false
    for (const rule of paired) {
      if (!tail.startsWith(rule.prefix) || (rule.line && !atLine)) continue
      const contentStart = pos + rule.prefix.length
      const end = value.indexOf(rule.suffix, contentStart)
      if (end <= contentStart || (rule.line && end + rule.suffix.length < value.length && value[end + rule.suffix.length] !== '\n')) continue
      const text = value.slice(contentStart, end)
      if (!rule.multiline && text.includes('\n')) continue
      const parts = rule.kind === 'code' ? undefined : previewPieces(text, depth + 1, false)
      insert({ text, parts, kind: rule.kind, prefix: rule.prefix, suffix: rule.suffix }, end + rule.suffix.length - pos)
      found = true
      break
    }
    if (!found) pos++
  }
  if (pos > start) pieces.push({ text: value.slice(start, pos) })
  return pieces
}

export function importVanillaRules(input: string): FormattingRule[] {
  const configuration: unknown = JSON.parse(input)
  if (!configuration || typeof configuration !== 'object') throw new Error('Configuração de regras inválida.')
  const items = Object.values(configuration)
  if (!items.length || items.length > 100) throw new Error('Informe de uma a cem regras.')
  return items.map(item => {
    if (!item || typeof item !== 'object') throw new Error('Regra inválida.')
    const value = item as Record<string, unknown>
    const label = typeof value.text === 'string' ? value.text.trim() : ''
    const prefix = typeof value.prefix === 'string' ? value.prefix : ''
    const suffix = typeof value.suffix === 'string' ? value.suffix : ''
    const key = typeof value.key === 'string' ? value.key.toLowerCase() : ''
    if (!label || label.length > 80 || (!prefix && !suffix) || prefix.length > 120 || suffix.length > 120 || key.length > 1) {
      throw new Error('Há uma regra com nome, delimitadores ou atalho inválidos.')
    }
    return { label, prefix, suffix, key, multiline: value.multiline === true, line: value.exclusiveline === true }
  })
}
