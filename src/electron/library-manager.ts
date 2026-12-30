import { clipboard, dialog, shell, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { lstat, readdir, statfs } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { extension, mimeByExtension, validFilename } from '../shared/composer'
import type { ConflictAnswer, FileConflict, FileOperation, ScanResult } from '../shared/files'
import { referenceJournal } from './reference-journal'
import { FileOperations } from './file-operations'
import { ensure, identity, inspect, version } from './file-tree'

async function resolveConflict(win: BrowserWindow | null, info: FileConflict): Promise<ConflictAnswer> {
  if (!win) return { action: 'cancel' }
  const directory = info.kind === 'directory'
  const buttons = ['Manter ambos', 'Pular', 'Cancelar']
  if (directory || info.kind === 'file') buttons.push(directory ? 'Mesclar' : 'Substituir…')
  const { response, checkboxChecked } = await dialog.showMessageBox(win, {
    type: 'question', buttons, defaultId: 0, cancelId: 2,
    message: info.kind === 'published' ? 'Este lote já criou o destino' : 'O destino já existe',
    detail: info.source + ' → ' + info.target,
    checkboxLabel: 'Aplicar aos demais conflitos do mesmo tipo',
  })
  if (response === 3 && !directory && (await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Cancelar', 'Substituir'], defaultId: 0, cancelId: 0,
    message: 'Confirmar substituição de ' + info.target + '?',
    detail: 'A versão anterior ficará em um arquivo oculto .backup nesta pasta.' +
      (checkboxChecked ? ' Vale para os demais conflitos entre arquivos deste lote.' : ''),
  })).response !== 1) return { action: 'cancel' }
  return { action: (['both', 'skip', 'cancel', directory ? 'merge' : 'replace'] as const)[response], remaining: checkboxChecked }
}

export function libraryManager(data: string, parent: () => BrowserWindow | null, root: () => Promise<string>,
  safePath: (relative: unknown) => Promise<string>) {
  let token = randomUUID()
  let engine: FileOperations | undefined
  let busy = false
  let journal: ReturnType<typeof referenceJournal> | undefined
  const references = (base: string) => journal ??= referenceJournal(base, join(data, 'operacoes'), rootIdentity)
  let rootIdentity = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const scans = new Map<string, AbortController>()
  const watchers = new Map<string, FSWatcher>()
  const cache = new Map<string, ScanResult>()
  const release = async () => {
    for (const job of scans.values()) job.abort()
    scans.clear()
    for (const monitor of watchers.values()) monitor.close()
    watchers.clear()
    clearTimeout(timer)
    cache.clear()
  }
  function invalidate() {
    engine?.cancel()
    token = randomUUID()
    rootIdentity = ''
    engine = undefined
    journal = undefined
    void release()
    parent()?.webContents.send('chan:files-changed')
  }
  async function assertRoot(expected: unknown) {
    ensure(expected === token, 'A pasta mudou. Atualize a biblioteca.')
    const base = await root()
    const id = identity(await inspect(base))
    ensure(expected === token && (!rootIdentity || id === rootIdentity), 'Escolha a pasta novamente.')
    rootIdentity = id
    return base
  }
  const changed = () => {
    cache.clear()
    clearTimeout(timer)
    timer = setTimeout(() => parent()?.webContents.send('chan:files-changed'), 180)
  }
  function stop(panel: unknown) {
    ensure(typeof panel === 'string' && ['left', 'right', 'tree', 'destination', 'editor', 'picker'].includes(panel))
    scans.get(panel)?.abort()
    scans.delete(panel)
    if (watchers.has(panel)) cache.clear()
    watchers.get(panel)?.close()
    watchers.delete(panel)
  }
  async function scan(path: unknown, recursive: unknown, panel: unknown, fresh: unknown) {
    ensure(typeof path === 'string' && typeof recursive === 'boolean' && typeof panel === 'string')
    const expected = token
    stop(panel)
    ensure(scans.size < 8 && expected === token)
    const job = new AbortController()
    scans.set(panel, job)
    const check = () => ensure(!job.signal.aborted && expected === token, 'Busca cancelada.')
    try {
      const base = await assertRoot(expected)
      const directory = await safePath(path)
      const stamp = await inspect(directory)
      ensure(stamp.isDirectory(), 'Selecione uma pasta.')
      check()
      const onlyFolders = panel === 'tree' || panel === 'destination'
      const key = [path, onlyFolders, recursive, identity(stamp), stamp.mtimeNs].join(':')
      ensure(watchers.size < 8)
      try {
        const monitor = watch(directory, { persistent: false }, changed)
        monitor.on('error', () => { monitor.close(); cache.clear() })
        watchers.set(panel, monitor)
      } catch { /* Em volumes sem notificações, F5 relê a pasta. */ }
      if (!fresh && !recursive && cache.has(key)) return cache.get(key)!
      const entries: ScanResult['entries'] = []
      const queue = [path]
      while (queue.length) {
        check()
        const relative = queue.pop()!
        const folder = await safePath(relative)
        const list = await readdir(folder, { withFileTypes: true })
        check()
        for (let i = 0; i < list.length; i += 24) {
          check()
          const batch = await Promise.all(list.slice(i, i + 24).map(async file => {
            if (!file.isDirectory() && (onlyFolders || !file.isFile())) return
            try { validFilename(file.name) } catch { return }
            const stat = await lstat(join(folder, file.name), { bigint: true }).catch(() => undefined)
            if (!stat || !(stat.isFile() || stat.isDirectory())) return
            const name = file.name
            const rel = relative ? relative + '/' + name : name
            const mime = Object.hasOwn(mimeByExtension, extension(name)) ? mimeByExtension[extension(name)] : ''
            const preview = stat.isFile() && /^(image\/(?!svg)|video\/|audio\/)/.test(mime)
              ? 'chan-file://library/' + rel.split('/').map(encodeURIComponent).join('/') +
                '?v=' + expected + '.' + encodeURIComponent(version(stat)) : undefined
            return { relative: rel, name, version: version(stat), modified: Number(stat.mtimeMs), created: Number(stat.birthtimeMs) || undefined,
              size: stat.isDirectory() ? 0 : Number(stat.size), directory: stat.isDirectory(), preview }
          }))
          for (const item of batch) if (item) {
            entries.push(item)
            if (recursive && item.directory) queue.push(item.relative)
          }
          ensure(entries.length <= 100000, 'Mais de 100 mil entradas. Pesquise em uma subpasta.')
        }
      }
      const disk = await statfs(base).catch(() => undefined)
      ensure(identity(await inspect(directory)) === identity(stamp))
      check()
      const result: ScanResult = { entries, version: version(stamp), more: false, token: expected, root: basename(base) || base,
        rootId: createHash('sha256').update(base).digest('hex'), free: disk && disk.bavail * disk.bsize }
      if (!recursive && entries.length <= 12000) {
        if (cache.size >= 4) cache.delete(cache.keys().next().value!)
        cache.set(key, result)
      }
      return result
    } finally { if (scans.get(panel) === job) scans.delete(panel) }
  }
  async function run(expected: unknown, input: unknown, dropped?: unknown) {
    ensure(!busy, 'Há uma operação em andamento.')
    busy = true
    try {
      const base = await assertRoot(expected)
      const op = input as FileOperation
      ensure(op && ['mkdir', 'rename', 'duplicate', 'copy', 'move', 'trash', 'import', 'size', 'undo', 'redo'].includes(op.kind)
        && Array.isArray(op.paths) && op.paths.length <= 100000)
      let external: string[] | undefined
      if (op.kind === 'import') {
        const win = parent()
        ensure(win)
        const dest = await safePath(op.destination)
        const before = identity(await inspect(dest))
        const files = dropped ?? (await dialog.showOpenDialog(win, { title: 'Copiar para a biblioteca',
          properties: [op.directories ? 'openDirectory' : 'openFile', 'multiSelections'] })).filePaths
        ensure(Array.isArray(files) && files.length <= 10000 && files.every(p => typeof p === 'string'))
        external = files
        if (!files.length) return { changes: [], skipped: [], cancelled: true, failures: [] }
        ensure(await assertRoot(expected) === base && identity(await inspect(dest)) === before)
      }
      ensure(expected === token)
      let last = 0
      const records = references(base)
      records.begin()
      engine ??= new FileOperations(base, {
        persist: records.persist,
        rootId: rootIdentity,
        active: () => expected === token,
        trash: path => shell.trashItem(path),
        journal: join(data, 'operacoes'),
        conflict: info => resolveConflict(parent(), info),
        progress: event => {
          if (Date.now() - last < 65 && event.completed < event.total) return
          last = Date.now()
          parent()?.webContents.send('chan:file-progress', event)
        },
      })
      return await engine.run(op, external)
    } finally { busy = false; cache.clear() }
  }
  return {
    async recover(expected: unknown) {
      const base = await assertRoot(expected)
      ensure(!busy, 'Aguarde a operação antes de conferir os metadados.')
      const result = await references(base).recover()
      ensure(expected === token && !busy)
      return result
    },
    async acknowledge(expected: unknown, ids: unknown) {
      const base = await assertRoot(expected)
      ensure(Array.isArray(ids) && ids.every(item => typeof item === 'string'))
      parent()?.webContents.session.flushStorageData()
      return references(base).acknowledge(ids)
    },
    scan, async cancelScan(panel: unknown) { stop(panel) }, release, invalidate, assertRoot, current: () => token,
    operate: (token: unknown, op: unknown) => run(token, op),
    drop: (token: unknown, destination: unknown, paths: unknown, destinationVersion: unknown) =>
      run(token, { kind: 'import', paths: [], destination, destinationVersion }, paths),
    async cancel() { engine?.cancel() },
    async reveal(expected: unknown, path: unknown) {
      await assertRoot(expected)
      const file = await safePath(path)
      ensure(expected === token)
      shell.showItemInFolder(file)
    },
    async copyPaths(expected: unknown, paths: unknown) {
      await assertRoot(expected)
      ensure(Array.isArray(paths) && paths.length <= 100000)
      const result = []
      for (const path of paths) result.push(await safePath(path))
      ensure(expected === token)
      clipboard.writeText(result.join('\n'))
    },
  }
}
