import type { Post, Result, Thread, ThreadSummary } from './domain'

import { navTabKey as tabKey } from './navigation'

export type Target = { board: string; threadId?: number }
export { tabKey }
export type Snapshot = Thread | ThreadSummary[]
type Publication = { threadId: number; postId: number; previousReplies?: number }
const publicationDelays = [400, 1000, 2000]

export function includesPublication(data: Snapshot, publication: Publication) {
  const { threadId, postId, previousReplies } = publication
  if (!Array.isArray(data)) {
    return data.id === threadId && (data.op.id === postId || data.replies.some(reply => reply.id === postId))
  }
  const entry = data.find(item => item.id === threadId)
  if (!entry) return false
  if (threadId === postId || entry.recentReplies?.some(reply => reply.id === postId)) return true
  // O catálogo pode fornecer só a contagem. O salto sempre depende do ID no fio.
  return entry.replies !== null && entry.replies > (previousReplies ?? 0)
}

function retryPublication(result: Result<Snapshot>, publication: Publication) {
  if (result.ok) return !includesPublication(result.value, publication)
  return !result.stopMonitoring && !result.verificationRequired && !result.globalCooldown && !result.retryAfterMs
}

type Failure = Extract<Result<Snapshot>, { ok: false }>
export type Interest = { target: Target; seconds: number; background: boolean }
type Task = {
  target: Target
  period: number
  last?: number
  due: number
  foreground?: boolean
  misses?: number
  failures: number
  blocked: number
  error?: Failure
  manual?: boolean
  pending?: Promise<Result<Snapshot>>
}

export const threadIntervals = [15, 30, 60, 120, 300]
export const catalogIntervals = [30, 60, 120, 300]

export function reconcile(previous: Snapshot | undefined, incoming: Snapshot): Snapshot {
  if (!previous) return incoming
  function reuse<T extends Post | ThreadSummary>(before: T[], after: T[]) {
    const byId = new Map(before.map(item => [item.id, item]))
    const next = after.map(item => {
      const old = byId.get(item.id)
      return old && (old === item || JSON.stringify(old) === JSON.stringify(item)) ? old : item
    })
    return next.length === before.length && next.every((item, i) => item === before[i]) ? before : next
  }
  if (Array.isArray(incoming)) return Array.isArray(previous) ? reuse(previous, incoming) : incoming
  if (Array.isArray(previous) || previous.id !== incoming.id || previous.board !== incoming.board) return incoming
  const op = reuse([previous.op], [incoming.op])[0]
  const replies = reuse(previous.replies, incoming.replies)
  return op === previous.op && replies === previous.replies && incoming.locked === previous.locked
    ? previous : { ...incoming, op, replies }
}

// One clock for the session. Manual loads and previews also join pending requests.
// Apenas a leitura aberta guarda ausências. O cache de transporte, o sino e
// Salvos continuam recebendo a resposta original, sem posts reconstruídos.
export function reconcileOpen(previous: Snapshot | undefined, incoming: Snapshot, now = Date.now()): Snapshot {
  if (!previous || Array.isArray(previous) || Array.isArray(incoming) ||
      previous.board !== incoming.board || previous.id !== incoming.id || incoming.op.id !== incoming.id)
    return reconcile(previous, incoming)

  // Caminho comum: a mesma sequência ou apenas respostas acrescentadas.
  const current = incoming.replies
  if (previous.replies.every((post, index) => post.id === current[index]?.id))
    return reconcile(previous, incoming)
  const present = new Set(current.map(post => post.id))
  const missing = previous.replies.filter(post => !present.has(post.id))
  if (!missing.length) return reconcile(previous, incoming)

  // Intercalar em tempo linear, sem mover as ausências para o fim do fio.
  const confirmed = incoming.countConfirmed === true && present.size === incoming.replies.length
  const retained = new Set(missing.map(post => post.id))
  const { board, id } = incoming
  function local(part: Post['comment'][number]) {
    const q = part.unavailableQuote
    return q && q.board === board && q.threadId === id && retained.has(q.postId)
  }
  function restore(post: Post) {
    if (!post.comment.some(local)) return post
    return { ...post, comment: post.comment.map(part => local(part)
      ? { ...part, quote: part.unavailableQuote, unavailableQuote: undefined } : part) }
  }
  const replies: Post[] = []
  let cursor = 0
  for (const post of previous.replies) {
    if (retained.has(post.id)) {
      replies.push(restore(confirmed && !post.removedAt ? { ...post, removedAt: now } : post))
    } else {
      replies.push(restore(incoming.replies[cursor++]))
    }
  }
  while (cursor < incoming.replies.length) replies.push(restore(incoming.replies[cursor++]))
  return reconcile(previous, { ...incoming, op: restore(incoming.op), replies })
}

export class Updates {
  private tasks = new Map<string, Task>()
  private timer?: ReturnType<typeof setTimeout>
  private globalUntil = 0
  private nextStart = 0
  private automatic = 0
  private queuedCatalogs = new Set<string>()
  private paused = false
  private revision = 0

  constructor(
    private load: (target: Target, fresh: boolean) => Promise<Result<Snapshot>>,
    private changed: (target: Target, result?: Result<Snapshot>, automatic?: boolean) => void,
  ) {}

  private task(target: Target) {
    const key = tabKey(target)
    let task = this.tasks.get(key)
    if (!task) {
      task = { target: { board: target.board, threadId: target.threadId }, period: 0, due: Date.now() + 3000, blocked: 0, failures: 0 }
      this.tasks.set(key, task)
    }
    return task
  }

  configure(interests: Interest[], paused = false) {
    this.paused = paused
    for (const task of this.tasks.values()) { task.period = 0; task.foreground = false }
    for (const { target, seconds, background } of interests) {
      if (!seconds) continue
      const task = this.task(target)
      if (!background) task.foreground = true
      const minimum = target.threadId === undefined ? catalogIntervals[0] : threadIntervals[0]
      const period = Math.max(minimum, background ? Math.max(60, seconds * 2) : seconds) * 1000
      task.period = Math.min(task.period || Infinity, period)
      if (task.last !== undefined) task.due = task.last + task.period
    }
    for (const [key, task] of this.tasks) {
      if (!task.period && !task.pending && task.blocked <= Date.now() && (task.last ?? 0) + 15000 < Date.now()) this.tasks.delete(key)
    }
    this.schedule()
  }

  restored() {
    this.revision++
    for (const task of this.tasks.values()) {
      if (!task.error?.verificationRequired) continue
      task.blocked = task.failures = 0
      task.due = Date.now()
      task.last = undefined
    }
    this.schedule()
  }

  deadline(target: Target) {
    const task = this.tasks.get(tabKey(target))
    if (!task?.period || task.pending || this.paused) return
    return Math.max(task.due, task.blocked, this.globalUntil, this.nextStart)
  }

  // Uma abertura/atualização da Overboard pode envolver dezenas de boards.
  // Compartilhar os dois lugares do agendador e descartar a fila obsoleta.
  loadCatalogs(boards: string[]) {
    this.queuedCatalogs = new Set(boards)
    this.schedule()
  }

  private schedule() {
    clearTimeout(this.timer)
    if (this.paused || this.automatic >= 2) return
    if (this.queuedCatalogs.size) {
      const board = this.queuedCatalogs.values().next().value!
      this.queuedCatalogs.delete(board)
      const joining = this.tasks.get(tabKey({ board }))?.pending
      this.automatic++
      void this.read({ board }).finally(() => { this.automatic--; this.schedule() })
      // Uma consulta compartilhada já estava agendada antes da fila.
      if (joining) this.schedule()
      return
    }
    // Entre os destinos já liberados para o próximo disparo, preferir o painel visível.
    const next = Math.max(Date.now(), this.nextStart, this.globalUntil)
    const rank = (task: Task) => Math.max(task.due, task.blocked) <= next && task.foreground
      ? -Infinity : Math.max(task.due, task.blocked)
    let first: Task | undefined
    for (const task of this.tasks.values()) {
      if (!task.period || task.pending) continue
      if (!first || rank(task) < rank(first) || (rank(task) === rank(first) && task.foreground && !first.foreground)) first = task
    }
    if (!first) return
    const wait = Math.max(first.due, first.blocked, this.globalUntil, this.nextStart) - Date.now()
    this.timer = setTimeout(() => {
      if (Date.now() < Math.max(first.due, first.blocked, this.globalUntil)) return this.schedule()
      this.nextStart = Date.now() + 2000
      this.automatic++
      void this.read(first.target, true).finally(() => { this.automatic--; this.schedule() })
    }, Math.min(2147483647, Math.max(0, wait)))
  }

  read(target: Target, automatic = false, publication?: Publication): Promise<Result<Snapshot>> {
    if (target.threadId === undefined) this.queuedCatalogs.delete(target.board)
    const task = this.task(target)
    if (task.pending && !publication) {
      if (!automatic) task.manual = true
      return task.pending
    }
    if (Date.now() < task.blocked && task.error && (!publication || !retryPublication(task.error, publication))) {
      this.changed(target, task.error, automatic)
      return Promise.resolve(task.error)
    }
    if (Date.now() < this.globalUntil) {
      const error: Failure = { ok: false, error: 'Aguarde o intervalo solicitado pelo servidor.', retryAfterMs: this.globalUntil - Date.now() }
      this.changed(target, error)
      return Promise.resolve(error)
    }
    const revision = this.revision
    task.manual = !automatic
    // Uma leitura iniciada antes da confirmação não pode satisfazer esta consulta.
    // Durante as tentativas, o relógio, a prévia e o botão Atualizar compartilham a promessa.
    const pending: Promise<Result<Snapshot>> = Promise.resolve().then(async () => {
      if (!publication) return this.load(target, false)
      const active = () => task.pending === pending && !this.paused && Date.now() >= this.globalUntil
      let result = await this.load(target, true)
      for (const delay of publicationDelays) {
        if (!active() || !retryPublication(result, publication)) break
        await new Promise(resolve => setTimeout(resolve, delay))
        if (!active()) break
        result = await this.load(target, true)
      }
      return result
    })
      .catch((): Failure => ({ ok: false, error: 'Não foi possível comunicar com o cliente.' }))
      .then(result => {
        if (task.pending !== pending) {
          return task.pending ?? { ok: false as const, error: 'Uma leitura mais recente já atualizou este destino.' }
        }
        task.pending = undefined
        task.last = Date.now()
        task.due = task.last + task.period
        // Somente respostas de rede contam. Repetir o clique durante o backoff
        // não converte uma falha isolada em encerramento do acompanhamento.
        task.misses = !result.ok && result.unavailable ? (task.misses ?? 0) + 1 : 0
        if (!result.ok && task.misses >= 3) result = { ...result, stopMonitoring: true }
        if (result.ok) {
          task.error = undefined
          task.failures = task.blocked = 0
        } else if (result.verificationRequired && revision !== this.revision) {
          task.last = undefined
          task.due = Date.now()
        } else {
          task.error = result
          task.failures++
          const delay = Math.min(result.unavailable ? 3600000 : 300000, (result.unavailable ? 300000 : 10000) * 2 ** (task.failures - 1))
          task.blocked = task.last + Math.max(delay, result.retryAfterMs ?? 0)
          if (result.globalCooldown) this.globalUntil = Math.max(this.globalUntil, task.last + (result.retryAfterMs ?? 0))
        }
        this.changed(target, result, !task.manual)
        this.schedule()
        return result
      })
    task.pending = pending
    this.changed(target, undefined, automatic)
    this.schedule()
    return pending
  }
}
