import { safeStorage, type BrowserWindow, type Session } from 'electron'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { extension, submissionMedia, validFilename, type Draft, type DraftFile, type FormOptions, type PersonalPost, type PostingEvent, type PostingTarget } from '../shared/composer'
import { boardCode, officialPage, postNumber, siteUrl } from '../shared/site'
import { retryAfter, siteGet, type Fetch } from './adapter'
import { isVerificationHtml, isVerificationLocation } from './media-origin'

const flavor = /flag|estadobola/i
const elements = (node: Tree.Node): Tree.Element[] => [
  ...('tagName' in node ? [node] : []),
  ...('childNodes' in node ? node.childNodes.flatMap(elements) : []),
]
const attr = (node: Tree.Element, name: string) => node.attrs.find(field => field.name === name)?.value
function text(node: Tree.Node): string {
  return 'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(text).join(' ') : ''
}

export function parseFormOptions(html: string, target?: PostingTarget): FormOptions {
  const form = elements(parse(html)).find(element => element.tagName === 'form' && attr(element, 'name') === 'post'
    && attr(element, 'action') === '/post.php')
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

export function verifiedTarget(value: unknown): PostingTarget {
  if (typeof value !== 'object' || value === null) throw new Error('Destino inválido.')
  const target = value as Partial<PostingTarget>
  return { board: boardCode(target.board), threadId: target.threadId === undefined ? undefined : postNumber(target.threadId) }
}

function draftInput(value: unknown): Draft {
  if (typeof value !== 'object' || value === null) throw new Error('Rascunho inválido.')
  const draft = value as Draft
  const string = (field: unknown, max: number) => {
    if (typeof field !== 'string' || field.length > max) throw new Error('Um campo do rascunho excede o limite.')
    return field
  }
  if (!Array.isArray(draft.files) || draft.files.length > 24) throw new Error('Anexos inválidos.')
  return { body: string(draft.body, 200000), subject: string(draft.subject, 100), embed: string(draft.embed, 120),
    mediaMode: draft.mediaMode === 'embed' || draft.mediaMode === 'file' ? draft.mediaMode : undefined,
    noCountry: typeof draft.noCountry === 'boolean' ? draft.noCountry : undefined,
    email: string(draft.email, 24), flag: string(draft.flag, 200), spoiler: draft.spoiler === true, files: draft.files }
}

export function confirmation(target: PostingTarget, data: unknown, excerpt: string): PersonalPost {
  if (!data || typeof data !== 'object') throw new Error('Resposta do envio inconclusiva.')
  const result = data as { id?: unknown; redirect?: unknown }
  const id = postNumber(result.id)
  if (typeof result.redirect !== 'string') throw new Error('O servidor não informou o destino do post.')
  const url = siteUrl(result.redirect)
  const board = /^\/([^/]+)\/(?:res\/(\d+)\.html|(?:index\.html)?)$/.exec(url.pathname)
  if (!board || decodeURIComponent(board[1]) !== target.board) throw new Error('O servidor informou outro destino.')
  const threadId = target.threadId ?? id
  if ((board[2] && Number(board[2]) !== threadId) || (url.hash && !new RegExp('^#(?:p|reply_)?' + id + '$').test(url.hash))) {
    throw new Error('O servidor informou outro post.')
  }
  return { board: target.board, threadId, postId: id, created: target.threadId === undefined, date: Date.now(), excerpt }
}

// Executada na janela do formulário oficial. O vanilla usa new FormData(form):
// no_country marcado envia o valor nativo (normalmente "on") e suprime a bandeira.
export function preparePostFlags(form: HTMLFormElement, draft: Pick<Draft, 'flag' | 'noCountry'>) {
  const country = form.elements.namedItem('no_country')
  if (country) {
    if (!(country instanceof HTMLInputElement) || country.type !== 'checkbox' || country.matches(':disabled')) return false
    country.checked = draft.noCountry !== false
  } else if (draft.noCountry !== undefined) return false
  const flag = [...form.querySelectorAll('select')].find(control => /flag|estadobola/i.test(control.name))
  if (flag && !flag.matches(':disabled')) {
    flag.value = draft.flag
    if (flag.value !== draft.flag) return false
  } else if (draft.flag) return false
  return true
}

interface Review {
  window: BrowserWindow
  target: PostingTarget
  draft: Draft
  attempted: boolean
  since: number
  staged: boolean
  uncertain: boolean
  checking?: boolean
  token: string
  timer?: ReturnType<typeof setInterval>
}

export function createPosting(dataPath: string, session: Session, fetch: Fetch,
  open: (url: string, hidden: boolean) => { window: BrowserWindow; loaded: Promise<void> },
  cached: (id: unknown) => Promise<{ info: DraftFile; path: string }>, notify: (event: PostingEvent) => void,
  onVerification?: (board: string) => void) {
  const reviews = new Map<number, Review>()
  const opening = new Set<string>()
  let availableAt = 0
  const secrets = join(dataPath, 'senha-exclusao.bin')
  const encryption = () => safeStorage.isEncryptionAvailable()
    && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')

  function allowPostRequest(webContentsId: number): boolean {
    const review = reviews.get(webContentsId)
    if (!review) return true
    if (!review.staged || review.attempted || Date.now() < availableAt) return false
    review.attempted = true
    review.since = Date.now()
    notify({ target: review.target, state: 'progress', percent: 0 })
    return true
  }

  function emit(review: Review, state: 'review' | 'closed' | 'uncertain' | 'error', message: string) {
    if ((state === 'error' || state === 'uncertain') && !review.window.isDestroyed()) review.window.show()
    notify({ target: review.target, state, message })
  }

  async function monitor(review: Review) {
    const { window, target, token } = review
    if (!review.attempted || review.uncertain || window.isDestroyed()) return
    if (review.checking) {
      if (Date.now() - review.since > 45000) {
        review.uncertain = true
        emit(review, 'uncertain', 'O formulário não confirmou o envio. Confira o fio antes de uma nova tentativa.')
      }
      return
    }
    review.checking = true
    try {
      siteUrl(window.webContents.getURL())
      const result = await window.webContents.executeJavaScript(`(() => {
        const root = document.documentElement
        const explicitError = location.pathname === '/post.php' && /^(erro|error)$/i.test(document.querySelector('h1')?.textContent.trim() ?? '')
          ? document.querySelector('h2')?.textContent.trim() : ''
        return [sessionStorage.getItem(${JSON.stringify(token)}) || root.getAttribute(${JSON.stringify('data-' + token)}), root.getAttribute(${JSON.stringify('data-progress-' + token)}), explicitError]
      })()`)
      if (result?.[1] !== null && /^\d{1,3}$/.test(result?.[1] ?? '')) {
        notify({ target, state: 'progress', percent: Math.min(100, Number(result[1])) })
      }
      if (result?.[2] && !result?.[0]) {
        review.uncertain = true
        emit(review, 'error', String(result[2]).slice(0, 600))
        return
      }
      if (result?.[0]) {
        const value = JSON.parse(result[0])
        if (typeof value.error === 'string') {
          if (value.status === 429) availableAt = Date.now() + Math.max(60000, retryAfter(typeof value.retryAfter === 'string' ? value.retryAfter : null))
          review.uncertain = true
          emit(review, 'error', value.error.slice(0, 600))
          return
        }
        const post = confirmation(target, value, typeof value.excerpt === 'string' ? value.excerpt.slice(0, 200) : review.draft.body.slice(0, 200))
        clearInterval(review.timer)
        reviews.delete(window.webContents.id)
        notify({ target, state: 'confirmed', post, draft: review.draft })
        window.close()
        return
      }
    } catch { /* Uma navegação sem resposta observável não comprova o envio. */ }
    finally { review.checking = false }
    if (review.uncertain) return
    if (Date.now() - review.since > 45000) {
      review.uncertain = true
      emit(review, 'uncertain', 'O envio não pôde ser confirmado. Confira o fio no site antes de tentar novamente.')
    }
  }

  return {
    allowPostRequest,
    encryption,
    async storedPassword() {
      if (!encryption()) return ''
      try { return safeStorage.decryptString(await readFile(secrets)) } catch { return '' }
    },
    async forgetPassword() {
      await unlink(secrets).catch(error => { if (error?.code !== 'ENOENT') throw error })
    },
    async options(input: unknown) {
      const target = verifiedTarget(input)
      const { response, url } = await siteGet(fetch, new URL(officialPage(target.board, target.threadId)), AbortSignal.timeout(15000))
      if (!response.ok || response.headers.get('cf-mitigated') === 'challenge' || isVerificationLocation(url.href)) {
        await response.body?.cancel().catch(() => {})
        if (response.status === 401 || response.status === 403 || response.headers.get('cf-mitigated') === 'challenge' || isVerificationLocation(url.href)) {
          onVerification?.(target.board)
        }
        throw new Error('Confira a verificação no site oficial.')
      }
      const html = await response.text()
      if (isVerificationHtml(html)) {
        onVerification?.(target.board)
        throw new Error('Confira a verificação no site oficial.')
      }
      return parseFormOptions(html, target)
    },
    async review(input: unknown, value: unknown, pass: unknown, remember: unknown, direct = false) {
      const target = verifiedTarget(input)
      if (availableAt > Date.now()) throw new Error('Aguarde o intervalo solicitado pelo servidor antes de publicar.')
      const draft = draftInput(value)
      const media = submissionMedia(draft)
      const destination = officialPage(target.board, target.threadId)
      if (opening.has(destination)) throw new Error('A revisão do formulário já está sendo preparada.')
      const existing = [...reviews.values()].find(item => officialPage(item.target.board, item.target.threadId) === destination)
      if (existing) {
        existing.window.focus()
        throw new Error('Finalize ou feche a revisão já aberta antes de preparar outra.')
      }
      opening.add(destination)
      try {
        let password = typeof pass === 'string' ? pass.slice(0, 18) : ''
        if (password && remember === true && encryption()) {
          await writeFile(secrets, safeStorage.encryptString(password), { mode: 0o600 })
        } else if (!password && remember === true && encryption()) {
          try { password = safeStorage.decryptString(await readFile(secrets)) } catch { /* Sem senha guardada. */ }
        }
        let total = 0
        const files = []
        for (const requested of media.files) {
          const { info, path } = await cached(requested.id)
          const name = validFilename(requested.outgoing ?? info.outgoing ?? info.original)
          if (extension(name) !== (info.format ?? extension(info.original))) throw new Error('A extensão do anexo precisa corresponder ao original.')
          total += info.size
          if (total > 96 * 1024 * 1024) throw new Error('O conjunto de anexos excede o limite local de 96 MiB para revisão.')
          files.push({ name, mime: info.mime, data: (await readFile(path)).toString('base64') })
        }
        const { window, loaded } = open(destination, direct)
        const id = window.webContents.id
        const token = 'chan-' + crypto.randomUUID()
        const review: Review = { window, target, draft, attempted: false, since: 0, staged: false, uncertain: false, token }
        reviews.set(id, review)
        window.once('closed', () => {
          clearInterval(review.timer)
          if (!reviews.delete(id)) return
          if (review.attempted) emit(review, 'uncertain', 'A janela fechou sem confirmar o envio. O rascunho foi mantido.')
          else emit(review, 'closed', 'Revisão fechada. O rascunho foi mantido.')
        })
        await loaded.catch(() => { throw new Error('A janela oficial não carregou. Confira a verificação no site e tente novamente.') })
        const current = siteUrl(window.webContents.getURL())
        const path = new URL(destination).pathname
        if (current.pathname !== path && !(target.threadId === undefined && current.pathname === path + 'index.html')) {
          window.show()
          throw new Error('O site abriu outra página. Conclua a verificação e feche a revisão antes de preparar novamente.')
        }
        const payload = { board: target.board, thread: String(target.threadId ?? ''), draft: {
          body: draft.body, subject: draft.subject, email: draft.email, flag: draft.flag,
          embed: media.embed, spoiler: media.spoiler, noCountry: draft.noCountry, password,
        }, files, token, origin: current.origin }
        const status = await window.webContents.executeJavaScript(`
          ((p) => {
            if (location.origin !== p.origin) return 'origem'
            const form = document.querySelector('form[name=post]')
            if (!form || new URL(form.action).origin !== location.origin || new URL(form.action).pathname !== '/post.php'
                || form.method.toLowerCase() !== 'post' || form.elements.namedItem('board')?.value !== p.board
                || (form.elements.namedItem('thread')?.value || '') !== p.thread) return 'formulario'
            const set = (name, value) => {
              const field = form.elements.namedItem(name)
              if (name === 'subject' && (field?.type !== 'text' || field.readOnly || field.hidden || field.matches(':disabled'))) return !value
              if (!field || field.disabled || field.type === 'hidden' || (field.maxLength >= 0 && typeof value === 'string' && value.length > field.maxLength)) return !value
              if (field.type === 'checkbox') field.checked = !!value
              else {
                if (field.tagName === 'SELECT' && value && ![...field.options].some(option => option.value === value)) return false
                field.value = value
              }
              return true
            }
            const prepareFlags = ${preparePostFlags.toString()}
            const modeControl = ['sage', 'nonoko', 'noko'].includes(p.draft.email) ? form.elements.namedItem(p.draft.email) : null
            const modes = ['sage', 'nonoko', 'noko']
            for (const mode of modes) {
              const checkbox = form.elements.namedItem(mode)
              if (checkbox?.type === 'checkbox' && !checkbox.disabled) checkbox.checked = mode === p.draft.email
            }
            const modeApplied = modeControl?.type === 'checkbox'
              ? set('email', '') && set(p.draft.email, true) : set('email', p.draft.email)
            if (!set('body', p.draft.body) || !set('subject', p.draft.subject) || !modeApplied
                || !prepareFlags(form, p.draft)
                || !set('spoiler', p.draft.spoiler) || !set('embed', p.draft.embed) || !set('password', p.draft.password)) return 'campos'
            if (p.files.length) {
              const transfers = p.files.map(file => new File([Uint8Array.from(atob(file.data), ch => ch.charCodeAt(0))], file.name, { type: file.mime }))
              const dropzone = form.querySelector('.dropzone')
              const controls = [...form.querySelectorAll('input[type=file]')]
              if (dropzone) {
                const transfer = new DataTransfer()
                transfers.forEach(file => transfer.items.add(file))
                dropzone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }))
                if (form.querySelectorAll('.tmb-container').length !== transfers.length) return 'anexos'
              } else if (controls.length >= transfers.length || controls[0]?.multiple) {
                const multi = controls[0]?.multiple
                for (let index = 0; index < (multi ? 1 : transfers.length); index++) {
                  const transfer = new DataTransfer()
                  for (const file of multi ? transfers : [transfers[index]]) transfer.items.add(file)
                  controls[index].files = transfer.files
                }
              } else return 'anexos'
            }
            let sentBody = p.draft.body
            form.addEventListener('submit', () => { sentBody = form.elements.namedItem('body')?.value || '' }, true)
            if (window.jQuery) {
              const $ = window.jQuery
              $(document).on('ajax_after_post.' + p.token, (_event, result) => {
                if (result?.id && result?.redirect) sessionStorage.setItem(p.token, JSON.stringify({
                  id: result.id, redirect: result.redirect, excerpt: sentBody.slice(0, 200)
                }))
              })
              $(document).on('ajaxComplete.' + p.token, (_event, xhr, settings) => {
                if (String(settings.type).toUpperCase() !== 'POST' || new URL(settings.url, location.href).pathname !== '/post.php') return
                if (typeof xhr.responseJSON?.error === 'string') document.documentElement.setAttribute('data-' + p.token,
                  JSON.stringify({ error: xhr.responseJSON.error }))
                else if (xhr.status === 429) document.documentElement.setAttribute('data-' + p.token,
                  JSON.stringify({ status: 429, retryAfter: xhr.getResponseHeader('Retry-After'), error: 'O site limitou as requisições. Aguarde antes de tentar novamente.' }))
                else if (xhr.status === 403 || xhr.status === 401) document.documentElement.setAttribute('data-' + p.token,
                  JSON.stringify({ error: 'Acesso restrito. Confira a verificação na página oficial.' }))
              })
            }
            new MutationObserver(() => {
              const field = form.querySelector('input[type=submit]')
              const percent = field?.value.match(/(\\d{1,3})%/)
              if (percent) document.documentElement.setAttribute('data-progress-' + p.token, percent[1])
            }).observe(form, { subtree: true, attributes: true, attributeFilter: ['value'] })
            form.scrollIntoView({ block: 'start' })
            return 'ok'
          })(${JSON.stringify(payload)})
        `)
        if (status !== 'ok') {
          window.show()
          if (status === 'formulario' || status === 'origem') {
            throw new Error('O formulário de publicação não está disponível. Verifique a página oficial e prepare o envio novamente.')
          }
          throw new Error('O formulário oficial não aceitou todos os campos ou anexos. Feche a revisão e atualize Formatos e limites antes de tentar novamente.')
        }
        review.staged = true
        review.timer = setInterval(() => { void monitor(review) }, 700)
        if (direct) {
          try {
            const launched = await window.webContents.executeJavaScript(`
              ((origin, path, board, thread) => {
                if (location.origin !== origin || location.pathname !== path) return false
                const form = document.querySelector('form[name=post]')
                if (!form || !window.jQuery || form.method !== 'post' || new URL(form.action).origin !== origin
                    || new URL(form.action).pathname !== '/post.php' || form.elements.namedItem('board')?.value !== board
                    || (form.elements.namedItem('thread')?.value || '') !== thread) return false
                const visible = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
                if ([...form.querySelectorAll('input[name*="captcha" i], iframe[src*="captcha" i], [class*="captcha" i]')]
                    .some(visible) || !form.checkValidity()) return false
                const submit = form.querySelector('input[type=submit][name=post]:not(:disabled), button[type=submit][name=post]:not(:disabled)')
                if (!submit || !visible(submit)) return false
                form.requestSubmit(submit)
                return true
              })(${JSON.stringify(current.origin)}, ${JSON.stringify(current.pathname)}, ${JSON.stringify(payload.board)}, ${JSON.stringify(payload.thread)})
            `, true)
            if (!launched) {
              window.show()
              emit(review, 'review', 'O formulário exige revisão ou verificação. Continue manualmente na janela oficial.')
              return
            }
            setTimeout(() => {
              if (window.isDestroyed() || review.attempted) return
              window.show()
              emit(review, 'review', 'O site não iniciou o envio direto. Confira o formulário oficial.')
            }, 2500)
            return
          } catch {
            if (!window.isDestroyed()) window.show()
            if (review.attempted) return
            emit(review, 'review', 'O envio direto não iniciou. Confira o formulário oficial.')
            return
          }
        }
        emit(review, 'review', 'Revise os dados e envie manualmente na janela do site.')
      } finally { opening.delete(destination) }
    },
  }
}
