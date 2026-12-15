import { dialog, nativeImage, shell, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readFile, readdir, realpath, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileFormat } from './file-format'
import { extension, mimeByExtension, validFilename, type DraftFile, type LocalEntry } from '../shared/composer'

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
  download: (url: unknown) => Promise<{ bytes: Uint8Array; filename: string }>) {
  const cache = join(data, 'anexos')
  const config = join(data, 'pasta-midia.json')
  let approvedRoot: string | undefined
  const getDialog = (options: Electron.OpenDialogOptions) => {
    const window = parent()
    return window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)
  }

  async function root() {
    if (!approvedRoot) {
      try {
        const value: unknown = JSON.parse(await readFile(config, 'utf8'))
        if (typeof value === 'string' && isAbsolute(value)) approvedRoot = value
      } catch { /* A pasta ainda não foi escolhida. */ }
    }
    if (!approvedRoot || await realpath(approvedRoot).catch(() => '') !== approvedRoot) {
      throw new Error('Escolha uma pasta de mídia disponível.')
    }
    return approvedRoot
  }

  async function safePath(relativePath: unknown) {
    const base = await root()
    let path = base
    for (const part of relativeParts(relativePath)) {
      path = join(path, part)
      if ((await lstat(path)).isSymbolicLink()) throw new Error('Links simbólicos não podem ser usados.')
    }
    const canonical = await realpath(path)
    if (!inside(base, canonical) || canonical !== path) throw new Error('Caminho fora da pasta aprovada.')
    return canonical
  }

  async function add(name: unknown, input: Uint8Array): Promise<DraftFile> {
    const original = validFilename(name)
    if (!input.byteLength || input.byteLength > maxBytes) throw new Error('O arquivo está vazio ou excede 64 MiB.')
    const id = randomUUID()
    const { format, mime, outgoing } = fileFormat(original, input)
    const image = /^image\/(?:png|jpeg|gif|bmp|webp|avif)$/.test(mime) ? nativeImage.createFromBuffer(Buffer.from(input)) : undefined
    const size = image && !image.isEmpty() ? image.getSize() : undefined
    const info: DraftFile = { id, original, mime, format, outgoing, size: input.byteLength, ...(size ?? {}) }
    await mkdir(cache, { recursive: true, mode: 0o700 })
    await writeFile(dataFile(cache, id), input, { flag: 'wx', mode: 0o600 })
    await writeFile(metadataFile(cache, id), JSON.stringify(info), { flag: 'wx', mode: 0o600 })
    return info
  }

  async function addPath(path: string) {
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.size > maxBytes) throw new Error('Selecione arquivos regulares de até 64 MiB.')
      return await add(basename(path), await handle.readFile())
    } finally { await handle.close() }
  }

  async function cached(id: unknown) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('Anexo inválido.')
    return { info: JSON.parse(await readFile(metadataFile(cache, id), 'utf8')) as DraftFile, path: dataFile(cache, id) }
  }

  async function filePath(relativePath: unknown) {
    const path = await safePath(relativePath)
    if (!(await stat(path)).isFile()) throw new Error('Selecione um arquivo.')
    return path
  }

  async function digest(path: string) {
    const hash = createHash('sha256')
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      if (!(await handle.stat()).isFile()) throw new Error('Arquivo inválido.')
      for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk)
    } finally { await handle.close() }
    return hash.digest('hex')
  }

  return {
    cached, filePath,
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
      await writeFile(config, JSON.stringify(path), { mode: 0o600 })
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
      approvedRoot = undefined
      await unlink(config).catch(error => { if (error?.code !== 'ENOENT') throw error })
    },
    async list(relativePath: unknown, offset: unknown, search: unknown, sort: unknown, prioritized: unknown, tagged: unknown) {
      const path = await safePath(relativePath)
      const directory = relativeParts(relativePath).join('/')
      const start = typeof offset === 'number' && Number.isSafeInteger(offset) ? Math.max(0, offset) : 0
      const query = typeof search === 'string' ? search.toLocaleLowerCase('pt-BR').slice(0, 200) : ''
      const stringPaths = (value: unknown) => Array.isArray(value)
        ? value.slice(0, 10000).filter((item): item is string => typeof item === 'string' && item.length < 1200) : []
      const preferred = new Map(stringPaths(prioritized).map((item, index) => [item, index]))
      const tagMatches = Array.isArray(tagged) ? new Set(stringPaths(tagged)) : undefined
      const relativeEntry = (name: string) => [directory, name].filter(Boolean).join('/')
      const entries = (await readdir(path, { withFileTypes: true })).filter(entry =>
        (entry.isDirectory() || (entry.isFile() && (!tagMatches || tagMatches.has(relativeEntry(entry.name)))))
          && entry.name.toLocaleLowerCase('pt-BR').includes(query))
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory())
        || (preferred.get(relativeEntry(a.name)) ?? Infinity) - (preferred.get(relativeEntry(b.name)) ?? Infinity)
        || a.name.localeCompare(b.name, 'pt-BR'))
      const details = async (entry: typeof entries[number]): Promise<LocalEntry | undefined> => {
        const item = await lstat(join(path, entry.name)).catch(() => undefined)
        if (!item || item.isSymbolicLink()) return
        const rel = relativeEntry(entry.name)
        const mime = mimeByExtension[extension(entry.name)] ?? ''
        const preview = !item.isDirectory() && /^(?:image\/(?!svg)|video\/)/.test(mime)
          ? 'chan-file://library/' + rel.split('/').map(encodeURIComponent).join('/') : undefined
        return { name: entry.name, relative: rel, directory: item.isDirectory(), size: item.size, modified: item.mtimeMs, preview }
      }
      const page = entries.slice(start, start + 80)
      let rows: LocalEntry[] = []
      if (sort === 'size' || sort === 'date') {
        for (let i = 0; i < entries.length; i += 80) {
          rows.push(...(await Promise.all(entries.slice(i, i + 80).map(details))).filter(row => row !== undefined))
        }
        rows.sort((a, b) => Number(b.directory) - Number(a.directory)
          || (sort === 'size' ? b.size - a.size : b.modified - a.modified) || a.name.localeCompare(b.name, 'pt-BR'))
        rows = rows.slice(start, start + 80)
      } else rows = (await Promise.all(page.map(details))).filter(row => row !== undefined)
      const base = await root()
      return { root: basename(base) || base, rootId: createHash('sha256').update(base).digest('hex'), entries: rows, more: start + 80 < entries.length }
    },
    async duplicates(directory: unknown) {
      const path = await safePath(directory)
      const candidates = new Map<number, string[]>()
      for (const entry of await readdir(path, { withFileTypes: true })) {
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
          try {
            const fingerprint = await digest(await filePath([...relativeParts(directory), name].join('/')))
            const group = contents.get(fingerprint) ?? []
            group.push(name)
            contents.set(fingerprint, group)
          } catch { /* Arquivo removido ou indisponível. */ }
        }
        duplicates.push(...[...contents.values()].filter(group => group.length > 1))
      }
      return duplicates
    },
    async attach(relativePaths: unknown) {
      if (!Array.isArray(relativePaths) || relativePaths.length > 24) throw new Error('Seleção inválida.')
      const files: DraftFile[] = []
      for (const path of relativePaths) files.push(await addPath(await filePath(path)))
      return files
    },
    async save(directory: unknown, url: unknown, name: unknown) {
      const target = await safePath(directory)
      const filename = validFilename(name)
      const received = await download(url)
      const key = createHash('sha256').update(received.bytes).digest('hex')
      for (const entry of await readdir(target, { withFileTypes: true })) {
        if (!entry.isFile()) continue
        const path = join(target, entry.name)
        const info = await lstat(path).catch(() => undefined)
        if (info?.isFile() && info.size === received.bytes.length && await digest(path).catch(() => '') === key) {
          throw new Error('Arquivo duplicado: ' + entry.name)
        }
      }
      if (await safePath(directory) !== target) throw new Error('A pasta escolhida mudou. Confirme o destino e tente novamente.')
      const dest = join(target, filename)
      await writeFile(dest, received.bytes, { flag: 'wx' }).catch(error => {
        if (error?.code === 'EEXIST') throw new Error('Já existe um arquivo com esse nome.')
        throw error
      })
      return filename
    },
    async createFolder(directory: unknown, name: unknown) {
      await mkdir(join(await safePath(directory), validFilename(name)))
    },
    async rename(relativePath: unknown, name: unknown) {
      const source = await filePath(relativePath)
      const filename = validFilename(name)
      const destination = join(dirname(source), filename)
      if (destination === source) return relativeParts(relativePath).join('/')
      await link(source, destination).catch(error => {
        if (error?.code === 'EEXIST') throw new Error('Já existe um arquivo com esse nome.')
        throw error
      })
      try { await unlink(source) } catch (error) { await unlink(destination).catch(() => {}); throw error }
      return [...relativeParts(relativePath).slice(0, -1), filename].join('/')
    },
    async open(relativePath: unknown) {
      const path = await safePath(relativePath)
      if (!(await stat(path)).isDirectory()) throw new Error('Selecione uma pasta.')
      if (await shell.openPath(path)) throw new Error('Não foi possível abrir o gerenciador de arquivos.')
    },
  }
}
