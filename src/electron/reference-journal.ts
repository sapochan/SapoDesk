import { randomUUID, createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validFilename } from '../shared/composer'
import type { FileChange, FileRecovery } from '../shared/files'
import { ensure, existing, identity, inspect } from './file-tree'
import { recoveryNotices } from './file-operations'

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
type Record = {
  rootId: string; batch: string; order: number; committed: boolean; changes: FileChange[]; identities: string[]
  moved?: [string, string][]
}
type Step = { changes: FileChange[]; moved?: Map<string, string> }

// O diário contém somente caminhos relativos. Sua leitura pode corrigir referências,
// nunca autorizar outra cópia, renomeação ou exclusão na pasta do usuário.
export function referenceJournal(base: string, directory: string, rootId: string) {
  const folder = join(directory, createHash('sha256').update(base).digest('hex'), 'referencias')
  let batch = randomUUID()
  let sequence = Date.now() * 1000
  const issued = new Set<string>()
  const name = (id: string) => {
    ensure(uuid.test(id))
    return join(folder, id + '.json')
  }
  const location = (relative: string) => join(base, ...relative.split('/').map(validFilename))
  async function persist(phase: 'prepare' | 'commit' | 'rollback', id: string, changes: FileChange[], identities: string[], moved?: [string, string][]) {
    const path = name(id)
    if (phase === 'rollback') {
      await unlink(path)
      issued.delete(id)
      return
    }
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const committed = phase === 'commit'
    sequence = Math.max(Date.now() * 1000, sequence + 1)
    const record: Record = { rootId, batch, order: sequence, committed, changes, identities, moved }
    const tmp = committed ? path + '.' + randomUUID() : path
    await writeFile(tmp, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true })
    if (committed) await rename(tmp, path)
    issued.add(id)
  }

  // Uma publicação interrompida entre os dois registros só vale se o inode
  // esperado puder ser confirmado. Se ambas as pontas existem, conservar a origem.
  // Resolver por operação preserva trocas simultâneas a↔b. Um movimento de
  // pasta posterior também altera a posição em que se deve conferir um filho.
  function translated(path: string, expected: string, later: Step[]) {
    for (let i = later.length - 1; i >= 0; i--) {
      const item = later[i].changes.find(c => c.from && (c.from === path || path.startsWith(c.from + '/')))
      if (item?.from) {
        if (!item.to) return
        path = item.to + path.slice(item.from.length)
        // Entre volumes o inode muda. Aceitar somente a relação de identidades
        // observada na cópia desta árvore e conferida antes da remoção.
        expected = later[i].moved?.get(expected) ?? expected
      }
    }
    return { path, expected }
  }
  async function reconcile(record: Record, later: Step[]) {
    const changes: FileChange[] = []
    const targets = new Set(record.changes.map(change => change.to))
    for (const [i, item] of record.changes.entries()) {
      const { from, to } = item
      ensure(from || to)
      if (from) location(from)
      if (to) location(to)
      if (to) {
        // Conferir também um registro confirmado. O nome pode ter sido reutilizado
        // antes do reinício, ou consumido por uma transação posterior do aplicativo.
        const actual = translated(to, record.identities[i], later)
        if (actual) {
          const target = await existing(location(actual.path))
          ensure(target && identity(target) === actual.expected)
        }
        if (!record.committed && from && !targets.has(from) && await existing(location(from))) {
          changes.push({ to })
          continue
        }
      } else if (!record.committed && from) ensure(!await existing(location(from)))
      changes.push(item)
    }
    return changes
  }

  async function recover(): Promise<FileRecovery> {
    const notices = await recoveryNotices(base, directory)
    const files = await readdir(folder).catch(e => {
      if (e.code === 'ENOENT') return []
      throw e
    })
    const groups = new Map<string, { ids: string[]; changes: FileChange[] }>()
    const records: { id: string; record: Record }[] = []
    for (const file of files) {
      const id = file.slice(0, -5)
      if (!file.endsWith('.json') || !uuid.test(id)) continue
      try {
        const path = name(id)
        ensure((await inspect(path)).isFile())
        const record: Record = JSON.parse(await readFile(path, 'utf8'))
        ensure(record.rootId === rootId && uuid.test(record.batch) && Array.isArray(record.changes)
          && record.changes.length === record.identities.length && typeof record.committed === 'boolean')
        records.push({ id, record })
      } catch { notices.push('Registro de referências indisponível. Confira a pasta.') }
    }
    const verified = []
    const later: Step[] = []
    for (const { id, record } of records.sort((a, b) => b.record.order - a.record.order)) {
      try {
        const changes = await reconcile(record, later)
        const moved = record.moved && new Map(record.moved)
        verified.push({ id, changes, batch: record.batch })
        later.push({ changes: [...changes].sort((a, b) => (b.from?.length ?? 0) - (a.from?.length ?? 0)), moved })
        sequence = Math.max(sequence, record.order)
      } catch { notices.push('Alteração interrompida sem confirmação. Confira os nomes e as referências.') }
    }
    for (const { id, changes, batch } of verified.reverse()) {
      const group = groups.get(batch) ?? { ids: [], changes: [] }
      group.ids.push(id)
      for (const change of changes) group.changes.push(change)
      groups.set(batch, group)
      issued.add(id)
    }
    return { notices: [...new Set(notices)], batches: [...groups.values()] }
  }
  return { persist, recover, begin() { batch = randomUUID() },
    async acknowledge(ids: string[]) {
      const accepted = []
      for (const id of ids) {
        if (!issued.has(id)) continue
        await unlink(name(id)).catch(e => { if (e.code !== 'ENOENT') throw e })
        issued.delete(id)
        accepted.push(id)
      }
      return accepted
    },
  }
}
