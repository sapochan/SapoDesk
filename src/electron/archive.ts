import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, open, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writePrivate } from './personal-history'
import { archiveKey, preservePost, type ArchiveEntry, type ArchiveIndex, type ArchiveSave } from '../shared/archive'
import { extension, mimeByExtension } from '../shared/composer'
import type { Post, Thread } from '../shared/domain'
import { attachmentKey, embedKey } from '../shared/notifications'
import { boardCode, officialPage, postNumber, ROOT } from '../shared/site'
import { check, cover, mergeArchive, normalize, type Snapshot } from './archive-data'
import { commentLink } from './comment-links'
import { noFollow } from './file-tree'
import { compatibleMediaType } from './vichan'

const digest = (key: string) => createHash('sha256').update(key).digest('hex')
const filename = (url: string) => digest(url) + '.' + extension(url)
const local = (name: string) => 'chan-file://archive/' + name
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const noSpace = 'Espaço insuficiente para salvar. Libere espaço e tente novamente.'
const mediaLimit = 64 * 1024 * 1024
const spaceError = (error: unknown) => ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException)?.code ?? '')
type Transport = (request: Request) => Promise<Response>
type Transfer = { url: string; owners: Set<string>; controller?: AbortController }
type Item = {
  info: ArchiveEntry
  bytes: number
  search: string
  files: Map<string, string>
  preview?: string
  missing: boolean
  removed: boolean
}

function index(snapshot: Snapshot, bytes: number): Item {
  const { thread: { board, id: threadId, op, replies }, postId, address, originals, auto, complete, savedAt, updatedAt } = snapshot
  const posts = [op, ...replies]
  const files = new Map<string, string>()
  const info: ArchiveEntry = {
    key: archiveKey(board, threadId, postId), origin: ROOT, board, threadId, postId,
    postIds: posts.map(post => post.id), address, title: op.subject.slice(0, 200),
    excerpt: op.comment.map(part => part.styles?.includes('spoiler') ? '[spoiler]' : part.text)
      .join('').replace(/\s+/g, ' ').trim().slice(0, 280),
    timestamp: op.timestamp, savedAt, updatedAt, originals, auto, complete, pending: 0, total: 0, running: false,
  }
  let preview: string | undefined
  for (const post of posts) {
    if (post.estadobola) files.set(post.estadobola.url, filename(post.estadobola.url))
    for (const [i, file] of post.attachments.entries()) {
      if (file.thumbnail) {
        files.set(file.thumbnail, filename(file.thumbnail))
        if (!preview && !file.spoiler) {
          preview = files.get(file.thumbnail)
          info.thumbnailKey = attachmentKey(info, post.id, i, file)
          info.thumbnailPostId = post.id
        }
      }
      if (originals) files.set(file.url, filename(file.url))
    }
    const youtube = snapshot.youtube && cover(post)
    if (youtube && post.embed) {
      files.set(youtube, filename(youtube))
      if (!preview) {
        preview = files.get(youtube)
        info.thumbnailKey = embedKey(info, post.id, post.embed)
        info.thumbnailPostId = post.id
      }
    }
  }
  info.total = files.size
  const search = fold(['/' + board + '/', '#' + threadId, ...posts.map(post => [
    '#' + post.id, post.subject, post.author, post.authorId, post.tripcode, post.comment.map(p => p.text).join(''),
    ...post.attachments.map(file => file.name),
  ].join(' '))].join('\n'))
  return { info, search, bytes, files, preview, missing: !!snapshot.missing.length, removed: !!op.removedAt }
}

class TransferError extends Error {}

// Transferir em fluxo. Um erro, cancelamento ou corpo truncado nunca publica
// um arquivo com o nome definitivo. O temporário pertence a este perfil.
async function download(get: Transport, url: string, temporary: string, signal: AbortSignal) {
  const response = await get(new Request(url, { signal }))
  const expected = mimeByExtension[extension(url)]
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (response.status !== 200 || !response.body || !expected || !compatibleMediaType(mime, expected)) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 428) throw new TransferError('O site solicita verificação para acessar as mídias.')
    if ([404, 410].includes(response.status)) throw new TransferError('Mídia indisponível no site.')
    throw new TransferError('Não foi possível obter uma ou mais mídias.')
  }
  const reader = response.body.getReader()
  const length = !response.headers.has('content-encoding') && response.headers.get('content-length')
  const tooLarge = 'Mídia acima do limite de 64 MiB.'
  try {
    if (Number(length) > mediaLimit) throw new TransferError(tooLarge)
    const file = await open(temporary, 'wx', 0o600)
    let bytes = 0
    try {
      for (;;) {
        signal.throwIfAborted()
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.length
        if (bytes > mediaLimit) throw new TransferError(tooLarge)
        await file.writeFile(chunk.value)
      }
      if (!bytes || length && bytes !== Number(length) || (await file.stat()).size !== bytes) {
        throw new TransferError('Download incompleto. Tente novamente.')
      }
      await file.sync()
      return bytes
    } finally { await file.close() }
  } finally { await reader.cancel().catch(() => {}) }
}

// Importação local, antes de abrir o índice compartilhado. Os nomes do
// arquivo identificam as mesmas URLs e chaves em todos os perfis.
export async function importArchive(data: string, base: string, backup: string,
  preserve: (source: string, destination: string) => Promise<boolean>) {
  const source = join(data, 'salvos')
  const stat = await lstat(source).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!stat) return
  check(stat.isDirectory())
  const root = join(base, 'salvos')
  await mkdir(root, { recursive: true, mode: 0o700 })
  check((await lstat(root)).isDirectory())
  const conflicts = join(backup, 'salvos')
  async function retain(path: string, name: string, destination = conflicts) {
    await mkdir(destination, { recursive: true, mode: 0o700 })
    check(await preserve(path, join(destination, name)))
  }
  async function snapshot(path: string, name: string) {
    const file = await open(path, noFollow)
    try {
      const value = JSON.parse(await file.readFile('utf8')) as Snapshot
      check(Number.isFinite(value.savedAt) && Number.isFinite(value.updatedAt) && Array.isArray(value.missing))
      check(digest(archiveKey(value.thread.board, value.thread.id, value.postId)) + '.json' === name)
      index(value, 0)
      return value
    } finally { await file.close() }
  }
  const names = new Set((await readdir(source)).filter(name => !/^\.sapodesk-[a-f0-9-]{36}\.part$/.test(name)))
  // Publicar os binários primeiro. Caminhos idênticos compartilham os mesmos
  // bytes. Versões divergentes ficam guardadas junto dos metadados de origem.
  const differentMedia = new Set<string>()
  for (const name of names) {
    if (/^[a-f0-9]{64}\.json$/.test(name)) continue
    const path = join(source, name)
    if (!(await preserve(path, join(root, name)))) {
      await retain(path, name)
      differentMedia.add(name)
    }
  }
  for (const name of [...names].filter(name => /^[a-f0-9]{64}\.json$/.test(name))) {
    const from = join(source, name)
    const to = join(root, name)
    const incoming = await snapshot(from, name)
    const incomingFiles = new Set(index(incoming, 0).files.values())
    const identical = await preserve(from, to)
    if (!identical || [...incomingFiles].some(file => differentMedia.has(file))) {
      await retain(from, name)
      for (const media of incomingFiles) {
        if (names.has(media) && !differentMedia.has(media)) await retain(join(root, media), media)
      }
    }
    if (identical) continue
    const current = await snapshot(to, name)
    // Guardar também a versão anterior do destino antes de publicar a união.
    const previous = join(conflicts, 'anterior-' + digest(JSON.stringify(current)))
    await retain(to, name, previous)
    for (const media of new Set(index(current, 0).files.values())) {
      const path = join(root, media)
      if ((await lstat(path).catch(error => {
        if (error.code !== 'ENOENT') throw error
      }))?.isFile()) await retain(path, media, previous)
    }
    const [old, recent] = incoming.updatedAt > current.updatedAt ? [current, incoming] : [incoming, current]
    const replies = new Map(old.thread.replies.map(post => [post.id, post]))
    for (const reply of recent.thread.replies) {
      const previous = replies.get(reply.id)
      replies.set(reply.id, previous ? preservePost(previous, reply, recent.complete) : reply)
    }
    const merged = {
      ...recent, complete: old.complete || recent.complete, originals: old.originals || recent.originals,
      youtube: old.youtube || recent.youtube, savedAt: Math.min(old.savedAt, recent.savedAt),
      thread: {
        ...recent.thread, op: preservePost(old.thread.op, recent.thread.op, recent.complete),
        replies: [...replies.values()].sort((a, b) => (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity) || a.id - b.id),
      },
    }
    if (JSON.stringify(current) !== JSON.stringify(merged)) writePrivate(to, JSON.stringify(merged))
    await snapshot(to, name)
  }
}

export function createArchive(profile: string, get: Transport, changed: () => void) {
  const root = join(profile, 'salvos')
  const metadata = (key: string) => join(root, digest(key) + '.json')
  const temp = () => join(root, '.sapodesk-' + randomUUID() + '.part')
  const items = new Map<string, Item>()
  const damaged = new Set<string>()
  const cache = new Map<string, Snapshot>()
  const sizes = new Map<string, number>()
  const tasks = new Map<string, Transfer>()
  let allowCovers = true
  let active = 0
  let notice: ReturnType<typeof setTimeout> | undefined
  const notify = () => {
    notice ??= setTimeout(() => { notice = undefined; changed() }, 150)
  }
  function remember(key: string, value: Snapshot) {
    cache.delete(key)
    cache.set(key, value)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
  }

  async function load(path: string) {
    const file = await open(path, noFollow)
    try {
      const data = await file.readFile()
      const value = JSON.parse(data.toString()) as Snapshot
      check(Number.isFinite(value.savedAt) && Number.isFinite(value.updatedAt) && Array.isArray(value.missing))
      const key = archiveKey(value.thread.board, value.thread.id, value.postId)
      check(metadata(key) === path)
      if (!items.has(key)) items.set(key, index(value, data.byteLength))
      remember(key, value)
      return value
    } finally { await file.close() }
  }
  function itemFor(key: unknown) {
    const item = typeof key === 'string' && items.get(key)
    if (!item) throw new Error('Arquivo salvo não encontrado.')
    return item
  }
  async function snapshotFor(key: unknown) {
    const item = itemFor(key)
    return cache.get(item.info.key) ?? load(metadata(item.info.key))
  }

  // O índice é reconstruível. Um único passe no início, sem ler os binários.
  async function start() {
    await mkdir(root, { recursive: true, mode: 0o700 })
    check((await lstat(root)).isDirectory())
    const names = await readdir(root)
    for (const name of names) {
      if (/^\.sapodesk-[a-f0-9-]{36}\.part$/.test(name)) await unlink(join(root, name)).catch(() => {})
      if (/^[a-f0-9]{64}\.json$/.test(name)) {
        const path = join(root, name)
        try { await load(path); damaged.delete(path) }
        catch { damaged.add(path) }
      }
    }
    const references = new Set<string>()
    for (const item of items.values()) for (const name of item.files.values()) references.add(name)
    const media = names.filter(name => references.has(name))
    for (let i = 0; i < media.length; i += 16) {
      await Promise.all(media.slice(i, i + 16).map(async name => {
        const file = await lstat(join(root, name))
        if (file.isFile() && file.size > 0) sizes.set(name, file.size)
      }))
    }
  }

  // Serializar apenas mutações de metadados e publicação local. Nenhuma
  // requisição de rede participa desta fila.
  let ready: Promise<void> | undefined
  let tail = Promise.resolve()
  function serial<T>(fn: () => Promise<T>) {
    const result = tail.then(async () => {
      await (ready ??= start().catch(error => { ready = undefined; throw error }))
      return fn()
    }).catch(error => {
      if (spaceError(error)) throw new Error(noSpace)
      if (error?.code || error instanceof SyntaxError) throw new Error('Falha de acesso ao armazenamento de Salvos.')
      throw error
    })
    tail = result.then(() => {}, () => {})
    return result
  }

  async function commit(value: Snapshot) {
    const key = archiveKey(value.thread.board, value.thread.id, value.postId)
    const path = metadata(key)
    if (damaged.has(path)) throw new Error('Esta cópia está ilegível e foi preservada em disco.')
    const temporary = temp()
    const data = JSON.stringify(value)
    try {
      await writeFile(temporary, data, { flag: 'wx', mode: 0o600, flush: true })
      if (items.has(key)) await rename(temporary, path)
      else await link(temporary, path)
    } finally { await unlink(temporary).catch(() => {}) }
    const item = index(value, Buffer.byteLength(data))
    item.info.error = items.get(key)?.info.error
    items.set(key, item)
    remember(key, value)
    notify()
    return item
  }

  function summary(item: Item): ArchiveEntry {
    let pending = 0
    let running = false
    let total = 0
    for (const [url, name] of item.files) {
      if (!allowCovers && url.startsWith('chan-media://youtube/') && !sizes.has(name)) continue
      total++
      if (!sizes.has(name)) pending++
      if (tasks.get(name)?.owners.has(item.info.key)) running = true
    }
    return {
      ...item.info, pending, total, running, error: pending ? item.info.error : undefined,
      thumbnail: item.preview && sizes.has(item.preview) ? local(item.preview) : undefined,
    }
  }

  async function transfer(name: string, task: Transfer, controller: AbortController) {
    const temporary = temp()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
    try {
      const size = await download(get, task.url, temporary, signal)
      await serial(async () => {
        signal.throwIfAborted()
        await link(temporary, join(root, name))
        sizes.set(name, size)
      })
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = spaceError(error) || error instanceof Error && error.message === noSpace ? noSpace
          : error instanceof TransferError ? error.message : 'Transferência interrompida. Tente novamente.'
        // Não consumir toda a fila e tráfego da sessão se o disco está cheio.
        if (message === noSpace) {
          for (const [id, pending] of tasks) {
            if (pending.controller) continue
            tasks.delete(id)
            for (const owner of pending.owners) {
              const item = items.get(owner)
              if (item) item.info.error = noSpace
            }
          }
        }
        for (const key of task.owners) {
          const item = items.get(key)
          if (item && item.info.error !== noSpace) item.info.error = message
        }
      }
    } finally {
      await unlink(temporary).catch(() => {})
      if (tasks.get(name) === task) tasks.delete(name)
      active--
      notify()
      pump()
    }
  }

  function pump() {
    for (const [name, task] of tasks) {
      if (active >= 3) return
      if (task.controller) continue
      active++
      task.controller = new AbortController()
      void transfer(name, task, task.controller)
    }
  }

  function enqueue(item: Item, youtube: boolean) {
    item.info.error = undefined
    let queued = false
    for (const [url, name] of item.files) {
      if (sizes.has(name) || !(youtube && allowCovers) && url.startsWith('chan-media://youtube/')) continue
      const task = tasks.get(name) ?? { url, owners: new Set<string>() }
      if (task.owners.has(item.info.key)) continue
      task.owners.add(item.info.key)
      tasks.set(name, task)
      queued = true
    }
    if (queued) { pump(); notify() }
  }

  function stop(key: string) {
    for (const [name, task] of tasks) {
      if (task.owners.delete(key) && !task.owners.size) {
        tasks.delete(name)
        task.controller?.abort()
      }
    }
  }

  // Uma observação integral do fio também vale para os posts avulsos já
  // salvos. Não criar assinaturas ou requisições por post.
  async function observePosts(code: string, id: number, ids: number[]) {
    const seen = new Set(ids)
    for (const item of items.values()) {
      const { key, board, threadId, postId } = item.info
      if (!postId || board !== code || threadId !== id) continue
      const missing = !seen.has(postId)
      if (missing ? item.removed : !item.missing && !item.removed) continue
      const value = await snapshotFor(key)
      const updatedAt = Date.now()
      const op = { ...value.thread.op, removedAt: missing && item.missing ? updatedAt : undefined }
      await commit({ ...value, thread: { ...value.thread, op }, missing: missing ? [postId] : [], updatedAt })
    }
  }

  async function save(input: ArchiveSave, extract = false) {
    const { thread, postId } = input
    const key = archiveKey(thread.board, thread.id, postId)
    const old = items.has(key) || input.existingOnly || input.automatic ? await snapshotFor(key) : undefined
    if (input.automatic && !old?.auto) return summary(itemFor(key))
    const address = officialPage(thread.board, thread.id) + (postId ? '#' + postId : '')
    const value = mergeArchive(input, address, old)
    const unchanged = old && input.automatic && JSON.stringify({ ...value, updatedAt: old.updatedAt }) === JSON.stringify(old)
    const item = unchanged ? itemFor(key) : await commit(value)
    if (!extract && !value.paused) enqueue(item, input.youtube)
    if (!postId && input.complete && thread.countConfirmed) {
      await observePosts(thread.board, thread.id, input.observed ?? [thread.id, ...thread.replies.map(post => post.id)])
    }
    return summary(item)
  }

  // As leituras retornam apenas URLs locais ou a string vazia. O endereço
  // original permanece como metadado, nunca como fallback automático.
  function read(snapshot: Snapshot): Thread {
    const { thread, postId } = snapshot
    const { files: refs, info } = itemFor(archiveKey(thread.board, thread.id, postId))
    const ids = new Set(info.postIds)
    const available = (url: string) => {
      const name = refs.get(url)
      return name && sizes.has(name) ? local(name) : ''
    }
    function restore(post: Post): Post {
      return {
        ...post, estadobola: post.estadobola && available(post.estadobola.url)
          ? { ...post.estadobola, url: available(post.estadobola.url) } : undefined,
        localCover: available(cover(post)) || undefined,
        comment: post.comment.map(part => {
          // Uma âncora quebrada no site pode pertencer à árvore local.
          const q = part.unavailableQuote
          if (q && q.board === thread.board && q.threadId === thread.id && ids.has(q.postId)) {
            return { ...part, quote: q, unavailableQuote: undefined }
          }
          return part.href ? { ...part, ...commentLink(part.href, ROOT) } : part
        }),
        attachments: post.attachments.map(file => ({
          ...file, originalUrl: file.url, url: available(file.url), thumbnail: available(file.thumbnail),
        })),
      }
    }
    return { ...thread, op: restore(thread.op), replies: thread.replies.map(restore) }
  }

  return {
    covers: async (enabled: unknown) => {
      check(typeof enabled === 'boolean')
      if (enabled === allowCovers) return
      allowCovers = enabled
      if (!enabled) {
        for (const [name, task] of tasks) {
          if (!task.url.startsWith('chan-media://youtube/')) continue
          tasks.delete(name)
          task.controller?.abort()
        }
      }
      notify()
    },
    observe: (board: unknown, id: unknown, ids: unknown) => serial(async () => {
      check(Array.isArray(ids) && ids[0] === id && new Set(ids).size === ids.length)
      await observePosts(boardCode(board), postNumber(id), ids.map(postNumber))
    }),
    save: (value: unknown) => serial(() => save(normalize(value))),
    extract: (key: unknown, id: unknown) => serial(async () => {
      const source = await snapshotFor(key)
      const postId = postNumber(id)
      const { thread, originals, youtube } = source
      const op = thread.op.id === postId ? thread.op : thread.replies.find(post => post.id === postId)
      check(op)
      return save({ thread: { ...thread, op, replies: [] }, postId, complete: true, originals, youtube }, true)
    }),
    list: (query: unknown = '') => serial(async (): Promise<ArchiveIndex> => {
      check(typeof query === 'string' && query.length <= 8192)
      const search = fold(query.trim())
      const number = /^#\d+$/.test(search) ? Number(search.slice(1)) : undefined
      const entries: ArchiveEntry[] = []
      let bytes = 0
      for (const size of sizes.values()) bytes += size
      for (const item of items.values()) {
        bytes += item.bytes
        const match = number === undefined ? item.search.includes(search)
          : item.info.threadId === number || item.info.postIds.includes(number)
        if (match) entries.push(summary(item))
      }
      if (damaged.size) return { bytes, entries,
        warning: 'Há cópias ilegíveis. As demais continuam disponíveis. As mídias serão preservadas até a recuperação dos arquivos.' }
      return { bytes, entries }
    }),
    read: (key: unknown) => serial(async () => read(await snapshotFor(key))),
    auto: (key: unknown, auto: unknown) => serial(async () => {
      const value = await snapshotFor(key)
      check(!value.postId && typeof auto === 'boolean')
      await commit({ ...value, auto })
    }),
    cancel: (key: unknown) => serial(async () => {
      const value = await snapshotFor(key)
      stop(itemFor(key).info.key)
      await commit({ ...value, paused: true })
    }),
    retry: (key: unknown, youtube: unknown) => serial(async () => {
      check(typeof youtube === 'boolean')
      const value = await snapshotFor(key)
      const item = value.paused || youtube && !value.youtube
        ? await commit({ ...value, paused: false, youtube: youtube || value.youtube }) : itemFor(key)
      enqueue(item, youtube)
    }),
    remove: (keys: unknown) => serial(async () => {
      check(Array.isArray(keys) && keys.every(key => items.has(key)))
      const removed = new Set<string>()
      try {
        for (const key of new Set(keys)) {
          const item = itemFor(key)
          await unlink(metadata(key))
          stop(key)
          items.delete(key)
          cache.delete(key)
          for (const name of item.files.values()) removed.add(name)
          notify()
        }
      } finally {
        for (const item of items.values()) for (const name of item.files.values()) removed.delete(name)
        for (const name of removed) {
          if (!sizes.has(name)) continue
          // Uma cópia ilegível ainda pode referenciar estes mesmos bytes.
          if (!damaged.size) await unlink(join(root, name))
          sizes.delete(name)
        }
      }
    }),
    resolve: (value: unknown) => {
      const name = typeof value === 'string' && /^chan-file:\/\/archive\/([a-f0-9]{64}\.[a-z0-9]+)$/.exec(value)?.[1]
      check(name && sizes.has(name))
      return { path: join(root, name), mime: mimeByExtension[extension(name)] }
    },
  }
}

export function registerArchive(archive: ReturnType<typeof createArchive>,
  register: (channel: string, handle: (...args: unknown[]) => Promise<unknown>) => void) {
  register('chan:archive-save', archive.save)
  register('chan:archive-extract', archive.extract)
  register('chan:archive-list', archive.list)
  register('chan:archive-read', archive.read)
  register('chan:archive-observe', archive.observe)
  register('chan:archive-auto', archive.auto)
  register('chan:archive-cancel', archive.cancel)
  register('chan:archive-retry', archive.retry)
  register('chan:archive-covers', archive.covers)
  register('chan:archive-remove', archive.remove)
}
