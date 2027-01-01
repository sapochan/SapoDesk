import type { BrowserWindow, OnBeforeRequestListenerDetails } from 'electron'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { deletionPasswords } from './deletion-passwords'
import { extension, submissionMedia, validFilename, type Draft, type DraftFile, type FormOptions, type PersonalPost, type PostingEvent, type PostingTarget } from '../shared/composer'
import { boardCode, officialPage, postNumber, siteUrl } from '../shared/site'
import { retryAfter } from './adapter'
import { serverMessage } from './html'
import type { FlagDiagnostics } from './posting-diagnostics'

export { parseFormOptions } from './form-options'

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

// No rascunho, noCountry=true significa privacidade. No 1500chan, o
// checkbox chamado no_country tem o rótulo positivo "Estadobolas".
function preparePostFlags(form: HTMLFormElement, draft: Pick<Draft, 'flag' | 'noCountry'>) {
  const country = form.querySelector<HTMLInputElement>('input[type=checkbox][name=no_country]:not(:disabled)')
  if (country) country.checked = draft.noCountry === false
  const flag = form.querySelector<HTMLSelectElement>('select[name]:not(:disabled):is([name*="flag" i], [name*="estadobola" i])')
  if (flag) flag.value = draft.flag
  const valid = (draft.noCountry !== false || !!country)
    && (!draft.flag || (flag?.value === draft.flag && !flag.selectedOptions[0]?.matches(':disabled')))
  return { valid, country, flag }
}

// A serialização pode ocorrer depois de scripts da página modificarem o formulário.
function writePostFlags(data: FormData, draft: Pick<Draft, 'flag' | 'noCountry'>, countryValue: string | undefined, flagName: string) {
  if (draft.noCountry === false && countryValue !== undefined) data.set('no_country', countryValue)
  else data.delete('no_country')
  data.delete('user_flag')
  if (flagName) {
    if (draft.flag) data.set(flagName, draft.flag)
    else data.delete(flagName)
  }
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
  origin?: string
  timer?: ReturnType<typeof setInterval>
}

export function createPosting(dataPath: string,
  options: (target: PostingTarget, force: boolean) => Promise<FormOptions>,
  open: (url: string, hidden: boolean) => { window: BrowserWindow; loaded: Promise<void> },
  cached: (id: unknown) => Promise<{ info: DraftFile; path: string }>, notify: (event: PostingEvent) => void,
  passwordPath = dataPath, diagnostics?: FlagDiagnostics) {
  const reviews = new Map<number, Review>()
  const opening = new Set<string>()
  let availableAt = 0
  const passwords = deletionPasswords(passwordPath)

  function allowPostRequest(webContentsId: number, request?: OnBeforeRequestListenerDetails): boolean {
    const review = reviews.get(webContentsId)
    if (!review) return true
    if (!review.staged || review.attempted || Date.now() < availableAt) return false
    review.attempted = true
    review.since = Date.now()
    if (request) diagnostics?.observe(request, webContentsId, review.target)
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
        const heading = document.querySelector('h1')?.textContent.trim() ?? ''
        const errorPage = location.pathname === '/post.php' && /^(erro|error|n[ãa]o floode)[!.]?$/i.test(heading)
          ? document.body.innerHTML : null
        return [root.getAttribute(${JSON.stringify('data-' + token)}), root.getAttribute(${JSON.stringify('data-progress-' + token)}), errorPage]
      })()`)
      if (review.uncertain || window.isDestroyed()) return
      if (result?.[1] !== null && /^\d{1,3}$/.test(result?.[1] ?? '')) {
        notify({ target, state: 'progress', percent: Math.min(100, Number(result[1])) })
      }
      if (result?.[0] || result?.[2]) {
        const value = result[0] ? JSON.parse(result[0]) : { error: result[2] }
        if (typeof value.error === 'string') {
          if (value.status === 429) availableAt = Date.now() + Math.max(60000, retryAfter(typeof value.retryAfter === 'string' ? value.retryAfter : null))
          const detail = serverMessage(value.error)
          if (/\bn[ãa]o (?:floode|fa[çc]a flood)\b|\bflood (?:detect(?:ed|ado)|prevention)\b|^flood[.!:]?(?:\n|$)/im.test(detail)) {
            clearInterval(review.timer)
            reviews.delete(window.webContents.id)
            window.destroy()
            notify({ target, state: 'flood', detail: detail.slice(0, 600) })
            return
          }
          review.uncertain = true
          emit(review, 'error', detail.slice(0, 600) || 'O servidor recusou a publicação. Confira o formulário oficial.')
          return
        }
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
    inspectFlags(id: number, origin: string, token: unknown, stage: unknown, automatic: unknown, manual: unknown, changes: unknown) {
      const review = reviews.get(id)
      if (!diagnostics || !review || review.origin !== origin || review.token !== token) return
      if ((stage !== 'formdata' && stage !== 'ajaxSend') || typeof automatic !== 'boolean' || typeof manual !== 'boolean'
          || !Array.isArray(changes) || changes.length !== 8
          || !changes.every(value => Number.isInteger(value) && value >= 0 && value <= 10000)) return
      const fields = ([noCountry, noCountryOn, userFlag, userFlagSet]: number[]) =>
        ({ noCountry, noCountryOn, userFlag, userFlagSet })
      diagnostics.record(stage, { review: id, automatic, manual, before: fields(changes.slice(0, 4)), after: fields(changes.slice(4)) })
    },
    passwordSettings: passwords.settings,
    setDefaultPassword: passwords.setDefault,
    storedPassword: passwords.passwordFor,
    confirm(webContentsId: number, origin: string, token: unknown, result: unknown, password: unknown) {
      const review = reviews.get(webContentsId)
      if (!review?.attempted || review.token !== token || review.origin !== origin) return
      let post: PersonalPost
      try {
        const excerpt = (result as { excerpt?: unknown } | null)?.excerpt
        post = confirmation(review.target, result, typeof excerpt === 'string' ? excerpt.slice(0, 200) : review.draft.body.slice(0, 200))
      } catch { return }
      if (diagnostics) {
        diagnostics.record('confirmed', { review: webContentsId, board: post.board, thread: post.threadId, post: post.postId })
        void diagnostics.inspectHeader(post.board, post.threadId, post.postId)
      }
      post.scopedPassword = true
      const hasPassword = typeof password === 'string' && password.length > 0 && password.length <= 18
      const passwordSaved = hasPassword && passwords.save(post, password)
      clearInterval(review.timer)
      reviews.delete(webContentsId)
      notify({ target: review.target, state: 'confirmed', post, draft: review.draft, passwordSaved,
        passwordInMemory: hasPassword && !passwordSaved })
      review.window.close()
    },
    async options(input: unknown, force: unknown = false) {
      return options(verifiedTarget(input), force === true)
    },
    async review(input: unknown, value: unknown, pass: unknown, direct = false) {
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
        const password = (typeof pass === 'string' ? pass.slice(0, 18) : '')
          || passwords.defaultPassword()
        const generatedPassword = randomBytes(12).toString('base64url')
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
        review.origin = current.origin
        const payload = { board: target.board, thread: String(target.threadId ?? ''), draft: {
          body: draft.body, subject: draft.subject, email: draft.email, flag: draft.flag,
          embed: media.embed, spoiler: media.spoiler, noCountry: draft.noCountry, password,
        }, files, token, generatedPassword, origin: current.origin, diagnoseFlags: !!diagnostics }
        diagnostics?.record('draft', { review: id, board: target.board, thread: target.threadId, direct,
          automatic: draft.noCountry === false, manual: draft.flag !== '' })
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
            const writeFlags = ${writePostFlags.toString()}
            const flags = prepareFlags(form, p.draft)
            const privacy = { noCountry: p.draft.noCountry, flag: p.draft.flag }
            const countryValue = flags.country?.value
            const flagName = flags.flag?.name ?? ''
            const counts = data => {
              const noCountry = data.getAll('no_country')
              const userFlag = data.getAll('user_flag')
              return [noCountry.length, noCountry.filter(value => value === 'on').length,
                userFlag.length, userFlag.filter(value => value !== '').length]
            }
            const applyPrivacy = (data, stage) => {
              const before = p.diagnoseFlags ? counts(data) : []
              writeFlags(data, privacy, countryValue, flagName)
              if (p.diagnoseFlags) window.sapoPostingFlags?.(p.token, stage,
                privacy.noCountry === false, privacy.flag !== '', [...before, ...counts(data)])
            }
            const isReviewForm = candidate => candidate instanceof HTMLFormElement
              && (candidate === form || candidate.matches('form#quick-reply[name=post]'))
              && candidate.action === form.action && candidate.method === 'post'
              && candidate.elements.namedItem('board')?.value === p.board
              && (candidate.elements.namedItem('thread')?.value || '') === p.thread
            const syncFlags = () => {
              for (const candidate of [form, document.querySelector('form#quick-reply[name=post]')]) {
                if (isReviewForm(candidate)) prepareFlags(candidate, privacy)
              }
            }
            // O site pode clonar o formulário da revisão para a resposta
            // rápida. Somente escolhas manuais naquele destino valem para o envio.
            syncFlags()
            document.addEventListener('change', event => {
              const field = event.target
              if (!event.isTrusted || !isReviewForm(field?.form) || field.matches(':disabled')) return
              if (field.name === 'no_country' && field.type === 'checkbox') privacy.noCountry = !field.checked
              else if (field.name === flagName && field instanceof HTMLSelectElement) privacy.flag = field.value
              else return
              syncFlags()
            })
            const modeControl = ['sage', 'nonoko', 'noko'].includes(p.draft.email) ? form.elements.namedItem(p.draft.email) : null
            const modes = ['sage', 'nonoko', 'noko']
            for (const mode of modes) {
              const checkbox = form.elements.namedItem(mode)
              if (checkbox?.type === 'checkbox' && !checkbox.disabled) checkbox.checked = mode === p.draft.email
            }
            const modeApplied = modeControl?.type === 'checkbox'
              ? set('email', '') && set(p.draft.email, true) : set('email', p.draft.email)
            if (!set('body', p.draft.body) || !set('subject', p.draft.subject) || !modeApplied
                || !flags.valid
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
            // dopost copia a senha para localStorage antes de construir FormData.
            // Preservar a preferência do site e manter a senha do cliente fora dele.
            const dopost = window.dopost
            if (typeof dopost === 'function') {
              window.dopost = function(candidate) {
                const field = isReviewForm(candidate) && candidate.elements.namedItem('password')
                if (!field || field.type !== 'password') return dopost.apply(this, arguments)
                field.removeAttribute('name')
                try { return dopost.apply(this, arguments) }
                finally { field.name = 'password' }
              }
            }
            document.addEventListener('formdata', ({ target, formData }) => {
              if (!isReviewForm(target)) return
              applyPrivacy(formData, 'formdata')
              if (formData.get('password') === '') {
                formData.set('password', p.generatedPassword)
              }
            })
            if (window.jQuery) {
              const $ = window.jQuery
              let submitted
              const isPost = settings => String(settings.type).toUpperCase() === 'POST'
                && new URL(settings.url, location.href).href === form.action
              $(document).on('ajaxSend.' + p.token, (_event, xhr, settings) => {
                if (!isPost(settings) || !(settings.data instanceof FormData)
                    || settings.data.get('board') !== p.board
                    || (settings.data.get('thread') || '') !== p.thread) return
                applyPrivacy(settings.data, 'ajaxSend')
                submitted = {
                  xhr, body: String(settings.data.get('body') ?? '').slice(0, 200),
                  password: settings.data.get('password'),
                }
              })
              $(document).on('ajax_after_post.' + p.token, (_event, result) => {
                if (result?.id && result?.redirect) window.sapoPostingConfirmation(p.token, {
                  id: result.id, redirect: result.redirect, excerpt: submitted?.body ?? p.draft.body.slice(0, 200),
                }, submitted?.password)
              })
              $(document).on('ajaxComplete.' + p.token, (_event, xhr, settings) => {
                if (!isPost(settings)) return
                if (typeof xhr.responseJSON?.error === 'string') {
                  const password = (submitted?.xhr === xhr && submitted.password) || p.draft.password
                  const error = password ? xhr.responseJSON.error.split(password).join('•••') : xhr.responseJSON.error
                  document.documentElement.setAttribute('data-' + p.token,
                    JSON.stringify({ error, status: xhr.status, retryAfter: xhr.getResponseHeader('Retry-After') }))
                }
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
