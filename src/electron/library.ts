import { libraryManager } from './library-manager'
import { anchored, ensure, existing, identity, inspect, noFollow, exclusiveMove, version } from './file-tree'
import { dialog, nativeImage, shell, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { rename, lstat, mkdir, open, readFile, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileFormat } from './file-format'
import { extension, validFilename, type DraftFile } from '../shared/composer'

const maxBytes = 64 * 1024 * 1024
const idPattern = /^[a-f0-9-]{36}$/
const dataFile = (root: string, id: string) => join(root, id + '.bin')
const metadataFile = (root: string, id: string) => join(root, id + '.json')

export function inside(root: string, path: string): boolean {
  const part = relative(root, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}

export function relativeParts(value: unknown): string[] {
  if (typeof value !== 'string' || isAbsolute(value) || value.includes('\\')) throw new Error('Caminho inválido.')
  if (!value) return []
  return value.split('/').map(validFilename)
}

export function createLocalMedia(data: string, parent: () => BrowserWindow | null,
  download: (url: unknown) => Promise<{ bytes: Uint8Array; filename: string }>, profileBase = data, configBase = data) {
  const cache = join(data, 'anexos')
  const config = join(configBase, 'pasta-midia.json')
  let approvedRoot: string | undefined
  let duplicateJob: AbortController | undefined
  const cancelDuplicates = () => duplicateJob?.abort()
  const manager = libraryManager(data, parent, root, safePath)
  const permitted = (base: string) => dirname(base) !== base && !inside(base, profileBase) && !inside(profileBase, base)

  const getDialog = (options: Electron.OpenDialogOptions) => {
    const window = parent()
    return window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)
  }

  async function root() {
    const expected = manager.current()
    if (!approvedRoot) {
      try {
        const value: unknown = JSON.parse(await readFile(config, 'utf8'))
        if (expected === manager.current() && typeof value === 'string' && isAbsolute(value)) approvedRoot = value
      } catch { /* A pasta ainda não foi escolhida. */ }
    }
    if (!approvedRoot || !permitted(approvedRoot) || await realpath(approvedRoot).catch(() => '') !== approvedRoot) {
      throw new Error('Escolha uma pasta de mídia disponível.')
    }
    ensure(expected === manager.current())
    return approvedRoot
  }

  async function safePath(relativePath: unknown) {
    const expected = manager.current()
    const base = await manager.assertRoot(expected)
    let path = base
    for (const part of relativeParts(relativePath)) {
      path = join(path, part)
      if ((await lstat(path)).isSymbolicLink()) throw new Error('Links simbólicos não podem ser usados.')
    }
    const canonical = await realpath(path)
    if (!inside(base, canonical) || canonical !== path) throw new Error('Caminho fora da pasta aprovada.')
    ensure(expected === manager.current())
    return canonical
  }

  async function add(name: unknown, input: Uint8Array, dimensions?: Electron.Size): Promise<DraftFile> {
    const original = validFilename(name)
    if (!input.byteLength || input.byteLength > maxBytes) throw new Error('O arquivo está vazio ou excede 64 MiB.')
    const id = randomUUID()
    const { format, mime, outgoing } = fileFormat(original, input)
    const image = !dimensions && /^image\/(?:png|jpeg|gif|bmp|webp|avif)$/.test(mime) ? nativeImage.createFromBuffer(Buffer.from(input)) : undefined
    const size = dimensions ?? (image && !image.isEmpty() ? image.getSize() : undefined)
    const info: DraftFile = { id, original, mime, format, outgoing, size: input.byteLength, ...(size ?? {}) }
    await mkdir(cache, { recursive: true, mode: 0o700 })
    await writeFile(dataFile(cache, id), input, { flag: 'wx', mode: 0o600, flush: true })
    await writeFile(metadataFile(cache, id), JSON.stringify(info), { flag: 'wx', mode: 0o600, flush: true })
    return info
  }

  async function addPath(path: string, check?: () => void, expected?: string) {
    const file = await inspect(path)
    if (!file.isFile() || !file.size || file.size > maxBytes) throw new Error('Selecione arquivos regulares de até 64 MiB.')
    const before = version(file)
    if (expected !== undefined) ensure(expected === before, 'O arquivo mudou. Selecione-o novamente antes de anexar.')
    const handle = await open(path, noFollow)
    try {
      ensure(before === version(await handle.stat({ bigint: true })))
      // Bound the preview and draft cache even when the source keeps growing.
      const bytes = Buffer.allocUnsafe(Number(file.size))
      for (let offset = 0; offset < bytes.length;) {
        check?.()
        const { bytesRead } = await handle.read(bytes, offset, Math.min(256 * 1024, bytes.length - offset))
        ensure(bytesRead > 0, 'O arquivo foi truncado.')
        offset += bytesRead
      }
      ensure(before === version(await handle.stat({ bigint: true })) && before === version(await inspect(path)))
      check?.()
      return await add(basename(path), bytes)
    } finally { await handle.close() }
  }

  async function cached(id: unknown) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('Anexo inválido.')
    return { info: JSON.parse(await readFile(metadataFile(cache, id), 'utf8')) as DraftFile, path: dataFile(cache, id) }
  }

  async function filePath(relativePath: unknown) {
    const path = await safePath(relativePath)
    if (!(await inspect(path)).isFile()) throw new Error('Selecione um arquivo.')
    return path
  }

  async function digest(path: string, check: () => void) {
    check()
    const hash = createHash('sha256')
    const entry = await inspect(path)
    ensure(entry.isFile(), 'Arquivo inválido.')
    const before = version(entry)
    const handle = await open(path, noFollow)
    try {
      ensure(before === version(await handle.stat({ bigint: true })))
      for await (const chunk of handle.createReadStream({ autoClose: false })) {
        check()
        hash.update(chunk)
      }
      ensure(before === version(await handle.stat({ bigint: true })) && before === version(await inspect(path)))
    } finally { await handle.close() }
    return hash.digest('hex')
  }

  async function save(directory: unknown, receive: () => ReturnType<typeof download>, name: unknown, token: unknown = manager.current(), destinationVersion?: unknown) {
    await manager.assertRoot(token)
    const target = await safePath(directory)
    const folder = await inspect(target)
    if (destinationVersion !== undefined) ensure(version(folder) === destinationVersion)
    const parentId = identity(folder)
    const check = () => ensure(token === manager.current())
    const original = validFilename(name)
    ensure(!await existing(join(target, original)), 'Já existe um arquivo com esse nome.')
    check()
    const received = await receive()
    const format = (name: string) => extension(name).replace(/^jpeg$/, 'jpg')
    const filename = format(original) === format(received.filename) && !/[\u202a-\u202e\u2066-\u2069]/.test(original)
      ? original : validFilename(received.filename)
    ensure(parentId === identity(await inspect(target)))
    check()
    const key = createHash('sha256').update(received.bytes).digest('hex')
    for (const entry of await readdir(target, { withFileTypes: true })) {
      check()
      if (!entry.isFile()) continue
      const path = join(target, entry.name)
      const info = await lstat(path).catch(() => undefined)
      if (info?.isFile() && info.size === received.bytes.length && await digest(path, check).catch(() => '') === key) {
        throw new Error('Arquivo duplicado: ' + entry.name)
      }
    }
    if (await safePath(directory) !== target) throw new Error('A pasta escolhida mudou. Confirme o destino e tente novamente.')
    const dest = join(target, filename)
    const temporary = join(target, '.sapodesk-' + randomUUID() + '.part')
    const handle = await anchored(temporary, parentId, check, at => open(at, 'wx', 0o600))
    try {
      const id = identity(await handle.stat({ bigint: true }))
      try {
        ensure(parentId === identity(await inspect(target)))
        check()
        await handle.writeFile(received.bytes)
        await handle.sync()
        ensure(await digest(temporary, check) === key, 'Gravação incompleta.')
        await exclusiveMove(temporary, dest, id, parentId, check)
      } catch (e) {
        await anchored(temporary, parentId, check, async at => {
          if (identity(await lstat(at, { bigint: true })) === id) await unlink(at)
        }).catch(() => { /* A pasta ou o arquivo mudaram. Conservar os dados. */ })
        throw e
      }
    } finally { await handle.close() }
    return filename
  }

  return {
    add, cached, filePath, manager, cancelDuplicates,
    async discardRejected(id: string) {
      if (!idPattern.test(id)) return
      await Promise.allSettled([unlink(dataFile(cache, id)), unlink(metadataFile(cache, id))])
    },
    async chooseAttachments() {
      const selected = await getDialog({ title: 'Selecionar anexos', properties: ['openFile', 'multiSelections'] })
      const files: DraftFile[] = []
      for (const path of selected.filePaths.slice(0, 24)) files.push(await addPath(path))
      return files
    },
    async addAttachment(name: unknown, bytes: unknown) {
      if (!(bytes instanceof ArrayBuffer)) throw new Error('Arquivo inválido.')
      return add(name, new Uint8Array(bytes))
    },
    async importAttachment(url: unknown, name?: unknown) {
      const received = await download(url)
      return add(name === undefined ? received.filename : name, received.bytes)
    },
    async chooseLibrary() {
      const selected = await getDialog({ title: 'Escolher pasta de mídia', properties: ['openDirectory'] })
      if (!selected.filePaths[0]) return
      const path = await realpath(selected.filePaths[0])
      ensure(permitted(path) && (await inspect(path)).isDirectory(), 'Escolha uma pasta separada dos dados do aplicativo.')
      const tmp = config + '-' + randomUUID()
      await writeFile(tmp, JSON.stringify(path), { mode: 0o600, flag: 'wx', flush: true })
      await rename(tmp, config)
      cancelDuplicates()
      manager.invalidate()
      approvedRoot = path
      return basename(path) || path
    },
    async status() {
      try {
        const path = await root()
        return { configured: true, name: basename(path) || path }
      } catch {
        return { configured: false }
      }
    },
    async clear() {
      await unlink(config).catch(error => { if (error?.code !== 'ENOENT') throw error })
      cancelDuplicates()
      manager.invalidate()
      approvedRoot = undefined
    },
    async duplicates(directory: unknown) {
      cancelDuplicates()
      const job = new AbortController()
      duplicateJob = job
      const token = manager.current()
      const check = () => ensure(!job.signal.aborted && token === manager.current(), 'Verificação cancelada.')
      try {
        const path = await safePath(directory)
        const stamp = version(await inspect(path))
        const candidates = new Map<number, string[]>()
        for (const entry of await readdir(path, { withFileTypes: true })) {
          check()
          if (!entry.isFile()) continue
          const info = await lstat(join(path, entry.name)).catch(() => undefined)
          if (!info?.isFile()) continue
          const group = candidates.get(info.size) ?? []
          group.push(entry.name)
          candidates.set(info.size, group)
        }
        const duplicates: string[][] = []
        for (const sameSize of candidates.values()) {
          if (sameSize.length < 2) continue
          const contents = new Map<string, string[]>()
          for (const name of sameSize) {
            check()
            try {
              const fingerprint = await digest(join(path, validFilename(name)), check)
              const group = contents.get(fingerprint) ?? []
              group.push(name)
              contents.set(fingerprint, group)
            } catch { check() /* Arquivo removido ou indisponível. */ }
          }
          duplicates.push(...[...contents.values()].filter(group => group.length > 1))
        }
        ensure(stamp === version(await inspect(path)))
        check()
        return duplicates
      } finally { if (duplicateJob === job) duplicateJob = undefined }
    },
    async attach(relativePaths: unknown, token: unknown, versions: unknown) {
      await manager.assertRoot(token)
      if (!Array.isArray(relativePaths) || relativePaths.length > 24) throw new Error('Seleção inválida.')
      ensure(versions && typeof versions === 'object')
      const files: DraftFile[] = []
      for (const path of relativePaths) {
        ensure(token === manager.current())
        ensure(typeof path === 'string' && Object.hasOwn(versions, path))
        const expected = (versions as Record<string, unknown>)[path]
        ensure(typeof expected === 'string')
        files.push(await addPath(await filePath(path), () => ensure(token === manager.current()), expected))
      }
      ensure(token === manager.current())
      return files
    },
    save(directory: unknown, url: unknown, name: unknown, token?: unknown, version?: unknown) {
      return save(directory, () => download(url), name, token, version)
    },
    saveImage(directory: string, filename: string, bytes: Buffer, token: string, version?: string) {
      return save(directory, async () => ({ filename, bytes }), filename, token, version)
    },
    async open(relativePath: unknown) {
      const token = manager.current()
      const path = await safePath(relativePath)
      if (!(await inspect(path)).isDirectory()) throw new Error('Selecione uma pasta.')
      ensure(token === manager.current())
      if (await shell.openPath(path)) throw new Error('Não foi possível abrir o gerenciador de arquivos.')
    },
  }
}
