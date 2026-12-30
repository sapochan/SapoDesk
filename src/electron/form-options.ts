import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { FormOptions, PostingTarget } from '../shared/composer'

const flavor = /flag|estadobola/i
const elements = (node: Tree.Node): Tree.Element[] => [
  ...('tagName' in node ? [node] : []),
  ...('childNodes' in node ? node.childNodes.flatMap(elements) : []),
]
const attr = (node: Tree.Element, name: string) => node.attrs.find(field => field.name === name)?.value
function text(node: Tree.Node): string {
  return 'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(text).join(' ') : ''
}

function postForm(node: Tree.Node): Tree.Element | undefined {
  if ('tagName' in node && node.tagName === 'form' && attr(node, 'name') === 'post'
      && attr(node, 'action') === '/post.php') return node
  if ('childNodes' in node) {
    for (const child of node.childNodes) {
      const form = postForm(child)
      if (form) return form
    }
  }
}

export function parseFormOptions(html: string | Tree.Document, target?: PostingTarget): FormOptions {
  const form = postForm(typeof html === 'string' ? parse(html) : html)
  if (!form) throw new Error('O formulário oficial não está disponível. Confira se o site pede verificação.')
  const nodes = elements(form)
  if (target) {
    const value = (name: string) => attr(nodes.find(node => attr(node, 'name') === name) ?? form, 'value') ?? ''
    if (value('board') !== target.board || value('thread') !== String(target.threadId ?? '')) {
      throw new Error('O formulário oficial não corresponde ao destino do rascunho.')
    }
  }
  const control = (name: string) => nodes.find(node => attr(node, 'name') === name && attr(node, 'type') !== 'hidden' && attr(node, 'disabled') === undefined)
  const options = (select?: Tree.Element) => select ? elements(select).filter(node => node.tagName === 'option')
    .map(node => ({ value: attr(node, 'value') ?? text(node).trim(), label: text(node).trim() })) : []
  const visible = text(form)
  const formats = /Allowed file types:\s*([a-z\d, ]+)|(?:formatos|tipos de arquivo)(?: permitidos)?\s*:\s*([a-z\d, ]+)/i.exec(visible)
  const size = /(?:Maximum size per file|Tamanho m[aá]ximo por arquivo)\s*:\s*([\d.,]+)\s*(Ki?B|Mi?B|Gi?B)(?:[^\d]+(\d+)\s*x\s*(\d+))?/i.exec(visible)
  const fileSelectors = nodes.filter(node => attr(node, 'type') === 'file')
  const count = /init_file_selector\(\s*(\d+)\s*\)/.exec(visible)
  const title = control('subject')
  const subject = title?.tagName === 'input' && (attr(title, 'type') || 'text').toLowerCase() === 'text'
    && attr(title, 'readonly') === undefined && attr(title, 'hidden') === undefined
  const limit = Number(title && attr(title, 'maxlength'))
  const email = control('email')
  const noCountry = control('no_country')
  const flag = nodes.find(node => node.tagName === 'select' && flavor.test(attr(node, 'name') ?? ''))
  return {
    subject, subjectLimit: subject && Number.isInteger(limit) && limit >= 0 ? Math.min(limit, 100) : undefined,
    email: [...new Set([
      ...(email?.tagName === 'input' && ['text', undefined].includes(attr(email, 'type')) ? ['sage', 'nonoko', 'noko'] : []),
      ...options(email).map(option => option.value).filter(value => /^(?:sage|nonoko|noko)$/.test(value)),
      ...['sage', 'nonoko', 'noko'].filter(name => attr(control(name) ?? form, 'type') === 'checkbox'),
    ])],
    noCountry: noCountry && attr(noCountry, 'type') === 'checkbox' ? { checked: attr(noCountry, 'checked') !== undefined } : undefined,
    flags: options(flag).filter(option => option.value),
    spoiler: !!control('spoiler'), embed: !!control('embed'), password: !!control('password'),
    files: Math.max(fileSelectors.length, Math.min(24, Number(count?.[1] ?? 0))),
    formats: (formats?.[1] ?? formats?.[2] ?? '').trim().toLowerCase().split(/\s*,\s*/).filter(Boolean),
    maxBytes: size ? Math.round(Number(size[1].replace(',', '.')) * 1024 ** ({ K: 1, M: 2, G: 3 }[size[2][0].toUpperCase()] ?? 0)) : undefined,
    maxWidth: size?.[3] ? Number(size[3]) : undefined, maxHeight: size?.[4] ? Number(size[4]) : undefined,
  }
}
