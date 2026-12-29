import { extension, mimeByExtension } from './composer'
import type { FileChange, FileOperation, FileProgress, FileReport, ScanResult } from './files'
import { formatBytes } from './files'

export type Entry = ScanResult['entries'][number] & { width?: number; height?: number; duration?: number }
export type Usage = Record<string, { count: number; date: number }>
export type Metadata = { tags: Record<string, string[]>; usage: Usage; pins: string[] }
export type Criteria = {
  query: string; ext: string; category: string; tag?: string; min?: string; max?: string
}
export const noFilter: Criteria = { query: '', ext: '', category: '' }
export const sortOptions = {
  name: 'Nome', size: 'Tamanho', date: 'Modificado', type: 'Tipo', ext: 'Extensão',
  duration: 'Duração', dimensions: 'Dimensões',
  created: 'Criação', recent: 'Uso recente', used: 'Frequência',
}
export type Sort = keyof typeof sortOptions
export type Ordering = { sort: Sort; descending: boolean; foldersFirst: boolean; natural: boolean }
export const defaultOrder: Ordering = { sort: 'name', descending: false, foldersFirst: true, natural: true }
export type Options = Ordering & { hidden: boolean; group: string }
export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/')
export const child = (parent: string, name: string) => parent ? parent + '/' + name : name
export const beneath = (path: string, base: string) => base === path || path.startsWith(base + '/')

export function movedPath(changes: FileChange[]) {
  const moves = new Map(changes.filter(c => c.from).map(c => [c.from, c.to]))
  return (path: string) => {
    for (let base = path; base; base = parentOf(base)) {
      if (moves.has(base)) {
        const dest = moves.get(base)
        return dest ? dest + path.slice(base.length) : undefined
      }
    }
    return path
  }
}

// Identidade gerada pelo motor para itens removidos e restaurados pelo histórico.
// Jamais associar dados ao novo ocupante de um caminho pelo nome apenas.
export function updatePaths(meta: Metadata, prefix: string, changes: FileChange[], saved?: Map<string, Metadata>) {
  const removed = new Map(changes.filter(c => c.historyId && c.from && !c.to).map(c => [c.from, c.historyId!]))
  const resolve = movedPath(changes)
  const targets = new Set(changes.flatMap(c => c.to ? [c.to] : []))
  function translated(key: string, field: keyof Metadata) {
    if (!key.startsWith(prefix)) return key
    const path = key.slice(prefix.length)
    const next = resolve(path)
    if (!next && saved) {
      for (let base = path; base; base = parentOf(base)) {
        const id = removed.get(base)
        if (!id) continue
        const historyKey = prefix + id
        const value = saved.get(historyKey) ?? { tags: {}, usage: {}, pins: [] }
        if (field === 'pins') value.pins.push(key)
        else if (field === 'usage') value.usage[key] = meta.usage[key]
        else value.tags[key] = meta.tags[key]
        saved.set(historyKey, value)
        if (saved.size > 10000) saved.delete(saved.keys().next().value!)
        break
      }
    }
    // Uma cópia ou substituição não herda uso e etiquetas do caminho antigo.
    if (next === path) {
      for (let base = path; base; base = parentOf(base)) if (targets.has(base)) return
    }
    return next && prefix + next
  }
  function update<T>(items: Record<string, T>, field: 'tags' | 'usage') {
    const result: Record<string, T> = {}
    for (const [key, item] of Object.entries(items)) {
      const next = translated(key, field)
      if (next) result[next] = item
    }
    return result
  }
  const result = {
    tags: update(meta.tags, 'tags'), usage: update(meta.usage, 'usage'),
    pins: meta.pins.map(path => translated(path, 'pins')).filter((path): path is string => !!path),
  }
  if (saved) for (const change of changes) {
    if (!change.historyId || !change.to) continue
    const key = prefix + change.historyId
    const restored = saved.get(key)
    if (!restored) continue
    Object.assign(result.tags, restored.tags)
    Object.assign(result.usage, restored.usage)
    result.pins.push(...restored.pins)
    saved.delete(key)
  }
  return result
}

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })
const alphabetic = new Intl.Collator('pt-BR', { numeric: false, sensitivity: 'base' })
const shortDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const sizeBands = ['Menos de 1 KiB', '1 KiB a menos de 1 MiB', '1 MiB a menos de 1 GiB', '1 GiB ou mais', 'Por calcular']
function sizeGroup(size: number | undefined) {
  if (size === undefined) return sizeBands[4]
  return sizeBands[size < 1024 ? 0 : size < 1024 ** 2 ? 1 : size < 1024 ** 3 ? 2 : 3]
}
const lower = (s: string) => s.toLocaleLowerCase('pt-BR')
export const categories = ['Pasta', 'GIF', 'Imagem', 'Vídeo', 'Áudio', 'Documento', 'Arquivo']
export function category(row: Entry) {
  if (row.directory) return 'Pasta'
  const ext = extension(row.name)
  const mime = mimeByExtension[ext]
  if (typeof mime !== 'string') return 'Arquivo'
  if (ext === 'gif') return 'GIF'
  if (mime?.startsWith('image/')) return 'Imagem'
  if (mime?.startsWith('video/')) return 'Vídeo'
  if (mime?.startsWith('audio/')) return 'Áudio'
  return mime ? 'Documento' : 'Arquivo'
}
export function bytes(row: Entry, sizes: Record<string, number>) {
  return row.directory ? Object.hasOwn(sizes, row.relative) ? sizes[row.relative] : undefined : row.size
}
export function property(row: Entry, key: Sort, meta: Metadata, prefix: string, sizes: Record<string, number>) {
  switch (key) {
    case 'name': return row.name
    case 'type': return category(row)
    case 'ext': return row.directory ? '' : extension(row.name)
    case 'size': return bytes(row, sizes)
    case 'date': return row.modified
    case 'created': return row.created
    case 'duration': return row.duration
    case 'dimensions': return row.width && row.height ? row.width * row.height : undefined
    case 'used': return meta.usage[prefix + row.relative]?.count ?? 0
    case 'recent': return meta.usage[prefix + row.relative]?.date
  }
}

export function display(value: number | string | undefined, key: Sort) {
  if (value === undefined || value === '') return '—'
  if (typeof value === 'string') return value
  if (key === 'size') return formatBytes(value)
  if (key === 'duration') {
    const seconds = Math.floor(value)
    const two = (n: number) => String(n).padStart(2, '0')
    const hours = Math.floor(seconds / 3600)
    return (hours ? hours + ':' : '') + two(Math.floor(seconds / 60) % 60) + ':' + two(seconds % 60)
  }
  return key === 'used' ? value : shortDate.format(value)
}

export function organize(rows: Entry[], meta: Metadata, prefix: string, sizes: Record<string, number>,
  options: Options, criteria: Criteria) {
  const { sort, descending, group, hidden, foldersFirst } = options
  const compareText = options.natural === false ? alphabetic : collator
  const { query, ext, tag = '', category: type, min, max } = criteria
  const term = lower(query.trim()), tagTerm = lower(tag.trim())
  const extensions = lower(ext).split(/[, ]+/).map(e => e.replace(/^\./, '')).filter(Boolean)
  const grouped = new Map<string, Entry[]>()
  for (const row of rows) {
    if (!hidden && /(^|\/)\./.test(row.relative)) continue
    const tags = meta.tags[prefix + row.relative]
    if (tagTerm && !tags?.some(t => lower(t).includes(tagTerm))) continue
    if (type && type !== category(row)) continue
    if (term && !lower(row.name).includes(term)) continue
    if (extensions.length && (row.directory || !extensions.includes(extension(row.name)))) continue
    const size = bytes(row, sizes)
    if ((min || max) && (size === undefined || min && size < +min * 1024 || max && size > +max * 1024)) continue
    let label = ''
    if (group === 'type') label = category(row)
    if (group === 'date') label = shortDate.format(row.modified).split(',')[0]
    if (group === 'size') label = sizeGroup(size)
    const list = grouped.get(label)
    if (list) list.push(row)
    else grouped.set(label, [row])
  }
  const values = new Map<Entry, string | number | undefined>()
  for (const list of grouped.values()) {
    for (const row of list) values.set(row, property(row, sort, meta, prefix, sizes))
    list.sort((a, b) => {
      if (foldersFirst && a.directory !== b.directory) return a.directory ? -1 : 1
      const left = values.get(a), right = values.get(b)
      if ((left === undefined) !== (right === undefined)) return left === undefined ? 1 : -1
      const difference = typeof left === 'number' && typeof right === 'number' ? left - right
        : compareText.compare(String(left), String(right))
      return (descending ? -difference : difference) || compareText.compare(a.name, b.name)
        || compareText.compare(a.relative, b.relative) || a.relative.localeCompare(b.relative)
    })
  }
  const groups = [...grouped.entries()].sort(([a], [b]) => {
    if (group !== 'size') return collator.compare(a, b)
    const difference = sizeBands.indexOf(a) - sizeBands.indexOf(b)
    if (a === sizeGroup(undefined) || b === sizeGroup(undefined)) return difference
    return sort === 'size' && descending ? -difference : difference
  })
  return { groups, rows: groups.flatMap(([, list]) => list) }
}

export function summarize(rows: Entry[], sizes: Record<string, number>) {
  let total = 0, unknown = 0
  for (const row of rows) {
    const size = bytes(row, sizes)
    if (size === undefined) unknown++
    else total += size
  }
  return [formatBytes(total), unknown ? unknown + (unknown === 1 ? ' pasta por calcular' : ' pastas por calcular') : ''].filter(Boolean).join(' · ')
}

export const operationNames: Record<FileOperation['kind'], string> = {
  mkdir: 'Criar pasta', rename: 'Renomear', duplicate: 'Duplicar', copy: 'Copiar', move: 'Mover', trash: 'Mover para a lixeira',
  import: 'Importar', size: 'Calcular tamanho', undo: 'Desfazer', redo: 'Refazer',
}

export function progressInfo(job: FileOperation, progress?: FileProgress) {
  const total = progress?.total || job.paths.length || undefined
  const done = progress?.completed ?? 0
  const failed = progress?.failures ?? 0
  const bytes = progress?.bytes ?? 0
  const totalBytes = progress?.totalBytes
  const byteLabel = job.kind === 'size' ? 'Contados' : 'Copiados'
  return {
    action: operationNames[job.kind],
    file: progress?.path || job.paths[done] || job.names?.[done] || '',
    destination: job.destination === undefined ? '' : '/' + job.destination,
    count: done + '/' + (total ?? '…') + (total === 1 ? ' item' : ' itens'),
    failures: failed + (failed === 1 ? ' falha' : ' falhas'),
    byteLabel: job.kind === 'size' || ['copy', 'import', 'duplicate'].includes(job.kind) || progress?.bytes !== undefined
      ? byteLabel + ' ' + formatBytes(bytes) + (totalBytes !== undefined ? ' de ' + formatBytes(totalBytes) : ' · total indeterminado')
      : '',
    value: totalBytes && totalBytes > 0 ? bytes : total ? done : undefined,
    maximum: totalBytes || total || 1,
  }
}

export function failureDetails(job: FileOperation, failures: FileReport['failures']) {
  const target = job.destination === undefined ? '' : '/' + job.destination
  return failures.map(({ path, error }) => {
    const source = path || job.paths.join(', ') || job.names?.join(', ')
    const detail = [source, target].filter(Boolean).join(' → ')
    return [operationNames[job.kind], detail, error].filter(Boolean).join(' — ')
  })
}

export function supportsCopy(action: string) {
  return ['all', 'copy', 'copyLink', 'copyMove', 'uninitialized'].includes(action)
}
