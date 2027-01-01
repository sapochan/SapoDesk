import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { type Fetch, retryAfter, siteGet } from './adapter'
import { isVerificationHtml } from './html'
import { parseThread } from './vichan'
import { boardCode, boardPath, officialPage, postNumber, siteUrl } from '../shared/site'
import type { DeletionTarget, PersonalPost } from '../shared/composer'

const attr = (node: Tree.Element, name: string) => node.attrs.find(item => item.name === name)?.value
function* tags(node: Tree.Node): Generator<Tree.Element> {
  if ('tagName' in node) yield node
  if ('childNodes' in node) for (const child of node.childNodes) yield* tags(child)
}
function text(node: Tree.Node): string {
  return 'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(text).join(' ') : ''
}

export function ownDeletion(value: unknown, history: PersonalPost[]): DeletionTarget {
  if (!value || typeof value !== 'object') throw new Error('Publicação inválida.')
  const item = value as DeletionTarget
  const board = boardCode(item.board)
  const threadId = postNumber(item.threadId)
  const id = postNumber(item.postId)
  const { kind } = item
  if (!['post', 'thread', 'attachments'].includes(kind) || (kind === 'post' && id === threadId)
      || (kind === 'thread' && id !== threadId)) throw new Error('Tipo de exclusão incompatível.')
  if (!history.some(post => post.board === board && post.threadId === threadId && post.postId === id
      && !post.deleted && (kind !== 'thread' || post.created))) throw new Error('Exclusão disponível somente para publicações próprias confirmadas.')
  return { board, threadId, postId: id, kind }
}

export function deletionForm(html: string, target: DeletionTarget, password: string) {
  const form = [...tags(parse(html))].find(node => node.tagName === 'form'
    && attr(node, 'name') === 'postcontrols' && attr(node, 'method')?.toLowerCase() === 'post'
    && attr(node, 'action') === '/post.php')
  if (!form || isVerificationHtml(html, officialPage(target.board, target.threadId)))
    throw new Error('O formulário oficial de exclusão está indisponível. Confira o site.')
  const fields = [...tags(form)].filter(node => node.tagName === 'input' && attr(node, 'disabled') === undefined)
  const find = (name: string) => fields.find(node => attr(node, 'name') === name)
  const selection = find('delete_' + target.postId)
  const submit = find('delete')
  if (!selection || !submit || attr(find('board') ?? form, 'value') !== target.board || !find('password')
      || (target.kind === 'attachments' && !find('file'))) throw new Error('A publicação não está disponível no formulário oficial de exclusão.')
  const body = attr(form, 'enctype')?.toLowerCase() === 'multipart/form-data' ? new FormData() : new URLSearchParams()
  for (const node of fields) {
    const name = attr(node, 'name')
    if (name && attr(node, 'type') === 'hidden' && !['password', 'file', 'delete'].includes(name) && !/^delete_/.test(name)) {
      body.append(name, attr(node, 'value') ?? '')
    }
  }
  body.set('board', target.board)
  body.set('delete_' + target.postId, attr(selection, 'value') ?? 'on')
  if (target.kind === 'attachments') body.set('file', attr(find('file')!, 'value') ?? 'on')
  body.set('password', password)
  body.set('delete', attr(submit, 'value') ?? 'Delete')
  const reason = find('reason')
  if (reason && attr(reason, 'type') === 'text') body.set('reason', attr(reason, 'value') ?? '')
  return body
}

function deletionPost(payload: unknown, target: DeletionTarget) {
  // Validar o fio inteiro antes de usar a ausência de um post como evidência.
  parseThread(payload, target.board, target.threadId)
  type FileInfo = { tim?: unknown; filedeleted?: unknown }
  const { posts } = payload as { posts: (FileInfo & { no: unknown; extra_files?: FileInfo[] })[] }
  const post = posts.find(item => Number(item.no) === target.postId)
  if (!post) return
  // O leitor ignora formatos desconhecidos. Um tim ativo ainda impede a confirmação.
  const extra = post.extra_files ?? []
  if (!Array.isArray(extra) || extra.some(file => !file || typeof file !== 'object' || Array.isArray(file))) {
    throw new Error('A lista de anexos está incompleta.')
  }
  const files = [post, ...extra]
  return { hasFiles: files.some(file =>
    !!file.tim && file.filedeleted !== 1 && file.filedeleted !== '1' && file.filedeleted !== true) }
}

export function deletionEvidence(payload: unknown, target: DeletionTarget): boolean {
  try {
    const post = deletionPost(payload, target)
    if (target.kind === 'post') return !post
    return target.kind === 'attachments' && post?.hasFiles === false
  } catch { return false }
}

export function createDeletion(fetch: Fetch, history: () => Promise<PersonalPost[]>, storedPassword: (post: PersonalPost) => string | Promise<string>) {
  const pending = new Set<string>()
  let availableAt = 0
  return async (value: unknown, input: unknown) => {
    const posts = await history()
    const target = ownDeletion(value, posts)
    if (availableAt > Date.now()) throw new Error('Aguarde o intervalo solicitado pelo servidor antes de excluir.')
    const key = target.board + ':' + target.threadId
    if (pending.has(key)) throw new Error('Já há uma exclusão em andamento neste fio.')
    pending.add(key)
    try {
      const password = typeof input === 'string' && input ? input : await storedPassword(posts.find(post => post.board === target.board && post.postId === target.postId
        && post.threadId === target.threadId && !post.deleted)!)
      if (!password || password.length > 18) throw new Error('Informe a senha de exclusão usada nesta publicação.')
      const page = officialPage(target.board, target.threadId)
      const before = await siteGet(fetch, new URL(page), AbortSignal.timeout(15000), { 'Cache-Control': 'no-cache' })
      if (before.response.status !== 200 || before.url.pathname !== new URL(page).pathname) {
        await before.response.body?.cancel()
        throw new Error('Abra o site oficial para verificar o acesso antes de excluir.')
      }
      const body = deletionForm(await before.response.text(), target, password)
      const thread = siteUrl(boardPath(target.board) + '/res/' + target.threadId + '.json', before.url.href)
      const readStatus = () => fetch(thread.href, { method: 'GET', credentials: 'include',
        redirect: 'manual', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(12000) })
      if (target.kind !== 'post') {
        const initial = await readStatus()
        const post = initial.status === 200 ? await initial.json().then(data => deletionPost(data, target)).catch(() => undefined) : undefined
        if (!post) throw new Error('O estado do fio não pôde ser conferido. Use o formulário no site oficial.')
        if (target.kind === 'attachments' && !post.hasFiles) {
          throw new Error('Não há anexos disponíveis para excluir nesta publicação.')
        }
      }
      const response = await fetch(siteUrl('/post.php', before.url.href).href, {
        method: 'POST', body, credentials: 'include', redirect: 'manual',
        headers: { Origin: before.url.origin, Referer: before.url.href },
        signal: AbortSignal.timeout(25000),
      }).catch(() => { throw new Error('O servidor não confirmou a exclusão. Confira o fio antes de tentar novamente.') })
      if (response.status === 429) {
        availableAt = Date.now() + Math.max(60000, retryAfter(response.headers.get('retry-after')))
        throw new Error('O site limitou as exclusões. Aguarde antes de tentar novamente.')
      }
      if (response.status === 401 || response.status === 403 || response.headers.get('cf-mitigated') === 'challenge') {
        throw new Error('O site recusou a exclusão ou exige verificação. Confira o acesso no site oficial.')
      }
      const location = response.headers.get('location')
      if (location) {
        try { siteUrl(location) } catch { throw new Error('O site redirecionou a exclusão. Confira o resultado na página oficial.') }
      }
      const reply = await response.text()
      if (isVerificationHtml(reply, response.url || siteUrl('/post.php').href)) throw new Error('A exclusão exige verificação no site oficial.')
      const failed = [...tags(parse(reply))].find(node => node.tagName === 'h2' || attr(node, 'class') === 'error')
      if (!response.ok && ![301, 302, 303].includes(response.status) || /<h1[^>]*>\s*(?:Error|Erro)\s*<\/h1>/i.test(reply)) {
        throw new Error(failed ? text(failed).trim().split(password).join('•••').slice(0, 300) : 'O servidor recusou a exclusão (' + response.status + ').')
      }
      const check = await readStatus()
        .catch(() => { throw new Error('A exclusão não foi confirmada. Confira o fio antes de tentar novamente.') })
      const result = await check.text()
      if (!isVerificationHtml(result, check.url || thread.href) && !check.headers.get('cf-mitigated')) {
        if (target.kind === 'thread' && check.status === 404 && [200, 302, 303].includes(response.status)) return target
        if (check.status === 200) {
          try { if (deletionEvidence(JSON.parse(result), target)) return target } catch { /* Resposta inconclusiva. */ }
        }
      }
      throw new Error('A exclusão não foi confirmada. Confira a publicação no site antes de tentar novamente.')
    } finally { pending.delete(key) }
  }
}
