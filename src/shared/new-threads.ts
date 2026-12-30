import type { ThreadSummary } from './domain'
import { OVERBOARD } from './catalog'
import { navTabKey as tabKey } from './navigation'

export const newThreadMinutes = [15, 30, 60, 120, 0]
const maximum = 120 * 60_000

// Só o catálogo completo pode confirmar que um fio desapareceu. A Board
// nativa acrescenta uma página por vez ao mesmo histórico.
export type ThreadHistory = {
  since: number
  pending: Record<number, number> // criação do OP, nunca a última atividade
  seen: Record<number, number>
}

type HistoryStore = {
  values: Record<string, ThreadHistory>
  save: (key: string, history: ThreadHistory) => void
}

export class NewThreads {
  private duration = 0
  private active = new Map<string, Set<number>>()
  private listeners = new Map<string, Set<() => void>>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(private store: HistoryStore, private visited: Record<string, unknown>) {}

  configure(minutes: number) {
    this.duration = minutes * 60_000
    this.refresh()
  }

  stop = () => {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }

  refresh = () => {
    this.stop()
    const now = Date.now()
    for (const [key, history] of Object.entries(this.store.values)) {
      if (history?.pending && history.seen) this.publish(key, history, now)
    }
  }

  subscribe(key: string, listener: () => void) {
    const group = this.listeners.get(key) ?? new Set()
    group.add(listener)
    this.listeners.set(key, group)
    return () => {
      group.delete(listener)
      if (!group.size) this.listeners.delete(key)
    }
  }

  count(board: string, selection: string[] = []): number {
    if (board === OVERBOARD) return selection.reduce((sum, code) => sum + this.count(code), 0)
    return this.active.get(tabKey({ board }))?.size ?? 0
  }

  has(board: string, id: number) {
    return this.active.get(tabKey({ board }))?.has(id) ?? false
  }

  private publish(key: string, history: ThreadHistory, now: number) {
    const previous = this.active.get(key) ?? new Set<number>()
    const next = new Set<number>()
    let deadline = Infinity
    for (const [id, created] of Object.entries(history.pending)) {
      const expires = created + this.duration
      if (!(created > history.since && created <= now && expires > now) || this.visited[key + id]) continue
      next.add(Number(id))
      deadline = Math.min(deadline, expires)
    }
    // Um único prazo por board com novidades. A expiração só consulta seus OPs recentes.
    clearTimeout(this.timers.get(key))
    if (next.size) {
      this.timers.set(key, setTimeout(() => this.publish(key, history, Date.now()), deadline - now))
    } else {
      this.timers.delete(key)
    }
    this.active.set(key, next)
    const notify = (name: string) => this.listeners.get(name)?.forEach(listener => listener())
    for (const id of previous) if (!next.has(id)) notify(key + id)
    for (const id of next) if (!previous.has(id)) notify(key + id)
    if (previous.size !== next.size) notify(key)
  }

  sync(board: string, items: Pick<ThreadSummary, 'id' | 'op'>[], partial = false) {
    const key = tabKey({ board })
    const now = Date.now()
    const previous = this.store.values[key]
    if (!previous?.pending || !previous.seen || !Number.isFinite(previous.since)) {
      // Mesmo com relógios divergentes, nenhum OP da primeira carga é novidade.
      const seen: Record<number, number> = {}
      for (const { id, op } of items) {
        if (op.timestamp === null || op.timestamp > now - maximum) seen[id] = now
      }
      this.store.save(key, { since: now, pending: {}, seen })
      return
    }
    const { since } = previous
    const pending = { ...previous.pending }
    const seen = { ...previous.seen }
    let changed = false
    const missing = partial ? undefined : new Set(Object.keys(pending).map(Number))
    for (const { id, op } of items) {
      missing?.delete(id)
      const created = op.timestamp
      if (created !== null && created > since && created <= now && created > now - maximum
        && !seen[id] && !this.visited[key + id]) {
        if (pending[id] === undefined) {
          pending[id] = created
          changed = true
        }
      } else if (pending[id] !== undefined) {
        delete pending[id]
        changed = true
      }
    }
    for (const id of missing ?? []) {
      seen[id] = pending[id]
      delete pending[id]
      changed = true
    }
    for (const entries of [seen, pending]) {
      for (const [id, time] of Object.entries(entries)) {
        if (time <= now - maximum) {
          delete entries[Number(id)]
          changed = true
        }
      }
    }
    if (!changed) return
    const history = { since, pending, seen }
    this.store.save(key, history)
    this.publish(key, history, now)
  }

  markSeen(board: string, ids: number[]) {
    const key = tabKey({ board })
    const previous = this.store.values[key]
    if (!previous?.pending || !previous.seen) return
    const now = Date.now()
    const pending = { ...previous.pending }
    const seen = { ...previous.seen }
    let changed = false
    for (const id of ids) {
      if (seen[id]) continue
      // O usuário pode abrir um link antes da chegada do catálogo.
      seen[id] = pending[id] ?? now
      delete pending[id]
      changed = true
    }
    if (!changed) return
    const history = { since: previous.since, pending, seen }
    this.store.save(key, history)
    this.publish(key, history, now)
  }

  markAll(board: string) {
    const key = tabKey({ board })
    if (!this.store.values[key]) return
    const history = { since: Date.now(), pending: {}, seen: {} }
    this.store.save(key, history)
    this.publish(key, history, history.since)
  }
}
