import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { archiveKey, captureThread, type ArchiveEntry, type ArchiveIndex, type ArchiveSave } from '../shared/archive'
import type { Post, Quote, Result, Thread } from '../shared/domain'
import { ROOT } from '../shared/site'
import type { Snapshot } from '../shared/updates'
import type { ArchiveActions } from './ArchiveContext'
import { request } from './Panel'
import { tabKey, useEventCallback, useLocal, type Target } from './state'

export const SAVED = '@saved'
export const LOCAL = '@local/'
export const targetFor = ({ board, threadId }: ArchiveEntry) => ({ board, threadId })

export function space(bytes: number) {
  const unit = bytes < 1024 ? 0 : bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3
  return (bytes / 1024 ** unit).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' ' + ['B', 'KB', 'MB', 'GB'][unit]
}

// A fila muda com muito mais frequência do que os marcadores e inscrições.
// Só a central e o indicador de progresso acompanham cada evento de mídia.
function archiveStore() {
  let index: ArchiveIndex | undefined
  let error = ''
  const listeners = new Set<() => void>()
  const cache = new Map<string, Promise<Thread | undefined>>()
  let revision = 0
  let identity = ''
  let references: ArchiveEntry[] = []
  async function reload() {
    const stamp = ++revision
    const result = await request(() => window.chan.archiveList())
    if (stamp !== revision) return
    error = result.ok ? result.value.warning ?? '' : result.error
    if (result.ok) {
      const next = result.value
      for (const key of cache.keys()) {
        const before = index?.entries.find(item => item.key === key)
        const after = next.entries.find(item => item.key === key)
        if (!after || before?.updatedAt !== after.updatedAt || before.pending !== after.pending) cache.delete(key)
      }
      index = next
      const signature = JSON.stringify(next.entries.map(entry => [entry.key, entry.postIds, entry.auto]))
      if (signature !== identity) {
        identity = signature
        references = next.entries
      }
    }
    listeners.forEach(notify => notify())
  }
  function read(key: string) {
    const pending = cache.get(key)
    if (pending) return pending
    const result = request(() => window.chan.archiveRead(key)).then(result => {
      if (result.ok) return result.value
      cache.delete(key)
    })
    if (cache.size >= 4) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
    return result
  }
  return {
    reload, read, index: () => index, error: () => error, references: () => references,
    get: (key: string) => index?.entries.find(item => item.key === key),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export type Archive = ReturnType<typeof useArchive>
type Options = {
  youtube: boolean
  readThread: (target: Target) => Promise<Result<Snapshot>>
  current: (target: Target) => Thread | undefined
  visible: (quote: Quote) => boolean
  open: ArchiveActions['open']
  notify: (message: string, error?: boolean) => void
}

export function useArchive(options: Options) {
  const [store] = useState(archiveStore)
  const [originals, setOriginals] = useLocal('archive-originals', true)
  const [checks, setChecks] = useState<Record<string, string>>({})
  const [confirmations, setConfirmations] = useState<ArchiveSave[]>([])
  const manual = useRef(new Set<string>())
  const entries = useSyncExternalStore(store.subscribe, store.references)
  useEffect(() => {
    void request(() => window.chan.archiveCovers(options.youtube))
  }, [options.youtube])
  useEffect(() => {
    const unsubscribe = window.chan.archiveEvents(store.reload)
    void store.reload()
    return unsubscribe
  }, [store])

  const references = useMemo(() => {
    const posts = new Map<string, string>()
    const threads = new Set<string>()
    const singles = new Set<string>()
    const auto: Target[] = []
    for (const entry of entries) {
      if (entry.origin !== ROOT) continue
      const key = tabKey(entry)
      if (entry.postId) singles.add(key)
      else {
        threads.add(key)
        if (entry.auto) auto.push(targetFor(entry))
      }
      for (const id of entry.postIds) {
        const address = key + ':' + id
        if (!entry.postId || !posts.has(address)) posts.set(address, entry.key)
      }
    }
    return { posts, threads, singles, auto }
  }, [entries])

  function status(key: string, message: string) {
    setChecks(current => (current[key] ?? '') === message ? current : { ...current, [key]: message })
  }
  async function run<T>(action: () => Promise<Result<T>>, success?: string) {
    const result = await request(action)
    if (!result.ok) options.notify(result.error, true)
    else if (success) options.notify(success)
    return result.ok
  }
  async function write(input: ArchiveSave) {
    const result = await request(() => window.chan.archiveSave(input))
    if (!result.ok) {
      if (input.automatic) status(archiveKey(input.thread.board, input.thread.id), result.error)
      else options.notify(result.error, true)
      return
    }
    if (!input.automatic) {
      const entry = result.value
      const title = entry.postId ? 'Post salvo' : !input.complete ? 'Falha ao obter o fio integral. Cópia disponível preservada'
        : input.existingOnly ? 'Arquivo atualizado' : 'Fio salvo'
      options.notify(title + (entry.pending ? ' · Acompanhe as mídias em Salvos.' : '.'))
    }
  }
  function save(input: ArchiveSave) {
    if (!input.automatic && !input.postId) {
      const files = [input.thread.op, ...input.thread.replies].flatMap(post => post.attachments)
      if (files.length >= 25 || input.originals && files.reduce((sum, file) => sum + (file.size ?? 0), 0) >= 50 * 1024 ** 2) {
        setConfirmations(previous => [...previous, input])
        return
      }
    }
    void write(input)
  }
  function confirm(choice?: boolean) {
    const [input, ...next] = confirmations
    setConfirmations(next)
    if (choice !== undefined) void write({ ...input, originals: choice, youtube: options.youtube })
  }

  const savePost = useEventCallback((target: Target, post: Post) => {
    if (target.threadId) save({ thread: { board: target.board, id: target.threadId, op: post, replies: [] },
      postId: post.id, originals, youtube: options.youtube, complete: true })
  })

  function capture(target: Target, result: Result<Snapshot>, fallback?: Thread, existing?: ArchiveEntry, automatic = false) {
    if (!target.threadId) return
    const key = archiveKey(target.board, target.threadId)
    const current = result.ok && !Array.isArray(result.value) && result.value.board === target.board &&
      result.value.id === target.threadId && result.value.op.id === target.threadId ? result.value : undefined
    const failure = result.ok ? 'O fio recebido não corresponde ao pedido.' : result.verificationRequired
      ? 'Verificação de acesso necessária.' : result.unavailable
        ? 'Fio indisponível no site. A cópia local foi mantida.' : result.error
    status(key, current ? '' : failure)
    if (!current && !fallback) {
      if (!automatic) options.notify(failure, true)
      return
    }
    const snapshot = captureThread(current, fallback)
    if (!snapshot) return
    save({ ...snapshot, originals: existing?.originals ?? originals,
      youtube: options.youtube, existingOnly: !!existing, automatic })
  }

  const observe = useEventCallback((target: Target, result: Result<Snapshot>) => {
    if (!target.threadId || manual.current.has(tabKey(target))) return
    const key = tabKey(target)
    const existing = references.threads.has(key) && store.get(archiveKey(target.board, target.threadId))
    if (existing && existing.auto) {
      capture(target, result, undefined, existing, true)
    } else if (references.singles.has(key) && result.ok && !Array.isArray(result.value)) {
      // A leitura normal também pode confirmar a ausência de um post salvo
      // avulso. Não assinar o fio nem armazenar o resto da conversa.
      const thread = result.value
      if (thread.board === target.board && thread.id === target.threadId && thread.countConfirmed) {
        void run(() => window.chan.archiveObserve(thread.board, thread.id, [thread.id, ...thread.replies.map(post => post.id)]))
      }
    }
  })
  const saveThread = useEventCallback(async (target: Target, fallback?: Thread, existing?: ArchiveEntry) => {
    const key = tabKey(target)
    if (!target.threadId || manual.current.has(key)) return
    const loaded = options.current(target)
    if (loaded) fallback = captureThread(loaded, fallback)?.thread
    manual.current.add(key)
    options.notify('Obtendo o fio completo de /' + target.board + '/ · #' + target.threadId + '…')
    try {
      const result = await options.readThread(target)
      capture(target, result, fallback, existing)
    } finally { manual.current.delete(key) }
  })
  const open = useEventCallback(options.open)
  const visible = useEventCallback(options.visible)
  const actions = useMemo<ArchiveActions>(() => ({
    open, saveThread, savePost, read: store.read,
    savedThread: target => references.threads.has(tabKey(target)),
    find: quote => {
      const key = references.posts.get(tabKey(quote) + ':' + quote.postId)
      return key && visible(quote) ? key : undefined
    },
  }), [open, saveThread, savePost, references, store, visible])
  return {
    actions, store, checks, targets: references.auto, observe, originals, setOriginals,
    pending: confirmations[0], confirm, run,
    refresh: (entry: ArchiveEntry) => saveThread(targetFor(entry), undefined, entry),
    retry: (entry: ArchiveEntry) => run(() => window.chan.archiveRetry(entry.key, options.youtube)),
  }
}
