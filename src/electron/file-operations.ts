import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readdir, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { validFilename } from '../shared/composer'
import type { ConflictAnswer, FileChange, FileConflict, FileOperation, FileProgress, FileReport } from '../shared/files'
import { anchored, compare, details, ensure, exclusiveMove, existing, identity, inspect, noFollow,
  removeKnown, requirePublication, snapshot, top, UncertainPublication, version, type Tree } from './file-tree'

interface Adapters {
  active(): boolean
  trash(absolute: string): Promise<void>
  conflict(info: FileConflict): Promise<ConflictAnswer>
  progress(info: FileProgress): void
  journal?: string
  rootId?: string
  persist?(phase: 'prepare' | 'commit' | 'rollback', id: string, changes: FileChange[], identities: string[], moved?: [string, string][]): Promise<void>
  fault?(stage: string, path: string): Promise<void>
}

type Move = { from: string; to: string; tree: Tree }
type Step =
  | { kind: 'rename'; moves: Move[] }
  | { kind: 'move'; move: Move; hidden?: boolean }
  | { kind: 'remove'; path: string; tree: Tree; original?: string; source?: Tree }
  | { kind: 'copy'; from: string; to: string; tree: Tree; source?: Tree }
  | { kind: 'mkdir'; path: string; id: string }

const descendants = (parent: string, item: string) => item === parent || item.startsWith(parent + sep)
const names = (path: unknown) => {
  ensure(typeof path === 'string' && !isAbsolute(path), 'Caminho inválido.')
  return path === '' ? [] : path.split('/').map(validFilename)
}
const temporary = (path: string, type = 'part') => join(dirname(path), '.sapodesk-' + randomUUID() + '.' + type)
const identities = (tree: Tree) => new Map([...tree].map(([part, item]) => [part, item.id]))
const errorText = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException)?.code
  if (code === 'ENOSPC') return 'Sem espaço no disco.'
  if (code === 'EACCES' || code === 'EPERM') return 'Acesso negado.'
  if (code === 'EEXIST') return 'O destino já existe.'
  if (code === 'ENOENT') return 'Arquivo ou pasta indisponível.'
  if (code) return 'Falha do sistema de arquivos (' + code + ').'
  return error instanceof Error ? error.message : 'Não foi possível concluir.'
}

interface Locator {
  part: string
  id: string
  to?: string
  external?: boolean
  from?: string
}

const journalDirectory = (root: string, directory: string) =>
  join(directory, createHash('sha256').update(root).digest('hex'))

// Read-only reconciliation. A locator is never permission to delete anything
// or to reopen an external source. In particular, do not replay a published
// copy merely because the original still exists after a crash.
export async function recoveryNotices(root: string, journal: string) {
  const dir = journalDirectory(root, journal)
  const files = await readdir(dir).catch(() => [])
  const notices: string[] = []
  for (const file of files) {
    if (!/^\.sapodesk-[0-9a-f-]{36}\.(?:part|backup)$/.test(file)) continue
    try {
      const marker = join(dir, file)
      const stat = await inspect(marker)
      if (!stat.isFile() || stat.size > 16_384) continue
      const input = await open(marker, noFollow)
      let raw: string
      try {
        ensure(version(await input.stat({ bigint: true })) === version(stat))
        raw = await input.readFile('utf8')
      } finally { await input.close() }
      const item: Locator = raw.startsWith('{') ? JSON.parse(raw) : { part: raw, id: '' }
      const path = join(root, ...names(item.part))
      if (basename(path) !== file) continue
      const part = await existing(path)
      const destination = item.to && await existing(join(root, ...names(item.to)))
      if (part && identity(part) === item.id) {
        const kind = file.endsWith('.backup') ? 'Versão anterior preservada' : 'Operação interrompida'
        const source = item.from && names(item.from).join('/')
        notices.push(kind + (source ? ' em ' + source : '') + '. Confira ' + item.part + ' com Ctrl+H.' +
          (item.external ? ' Selecione a origem externa novamente para importar.' : ''))
      } else if (destination && identity(destination) === item.id) {
        notices.push('Destino encontrado em ' + item.to + '. Confira o conteúdo e a origem antes de repetir.')
      } else if (part || destination) {
        notices.push('Identidade alterada ou não confirmada. Confira ' + (part ? item.part : item.to) + '.')
      }
    } catch { /* A damaged or untrusted locator must not be executed. */ }
  }
  return notices
}

export class FileOperations {
  private busy = false
  private stopped = false
  private rootId?: string
  private readonly undo: Step[][] = []
  private readonly redo: Step[][] = []
  private readonly parents = new Map<string, string>()
  private readonly rebound = new Map<string, string>()
  private readonly policy = new Map<FileConflict['kind'], ConflictAnswer>()
  private report!: FileReport
  private inverse: Step[] = []
  private progress!: FileProgress

  constructor(private readonly root: string, private readonly adapters: Adapters) { this.rootId = adapters.rootId }

  cancel() { if (this.busy) this.stopped = true }

  private active = () => {
    ensure(this.adapters.active(), 'A pasta aprovada mudou. Operação interrompida.')
  }

  private check = () => {
    this.active()
    ensure(!this.stopped, 'Operação cancelada.')
  }

  private local(value: unknown, allowRoot = false) {
    const path = join(this.root, ...names(value))
    ensure(allowRoot || path !== this.root, 'A própria raiz é protegida.')
    return path
  }

  private rel(path: string) {
    return descendants(this.root, path) ? relative(this.root, path).split(sep).join('/') : basename(path)
  }

  private async pin(path: string) {
    ensure(descendants(this.root, path))
    const info = await inspect(path)
    ensure(info.isDirectory(), 'Destino inválido.')
    const key = identity(info)
    const previous = this.parents.get(path)
    if (previous) ensure(previous === key)
    else this.parents.set(path, key)
    if (path === this.root) {
      this.rootId ??= key
      ensure(this.rootId === key)
    }
    this.active()
    return key
  }

  private async guard(path: string) {
    await this.pin(this.root)
    const parent = await this.pin(dirname(path))
    this.check()
    return parent
  }

  // A redo can recreate a copy (or a pruned directory) with a new inode.
  // Only rebind identities after a verified operation of our own.
  private rebind(before: Tree, after: Tree) {
    for (const [part, prior] of before) this.rebound.set(prior.id, after.get(part)!.id)
  }

  private updateHistory() {
    if (!this.rebound.size) return
    const update = (tree?: Tree) => {
      if (tree) for (const item of tree.values()) item.id = this.rebound.get(item.id) ?? item.id
    }
    for (const batch of [...this.undo, ...this.redo]) for (const step of batch) {
      if (step.kind === 'rename') step.moves.forEach(move => update(move.tree))
      else if (step.kind === 'move') update(step.move.tree)
      else if (step.kind === 'mkdir') step.id = this.rebound.get(step.id) ?? step.id
      else { update(step.tree); update(step.source) }
    }
    this.rebound.clear()
  }

  private emit() {
    this.adapters.progress({ ...this.progress, failures: this.report.failures.length })
  }

  private fail(path: string, error: unknown) {
    if (!this.stopped) this.report.failures.push({ path, error: errorText(error) })
  }

  private notice(message: string) {
    this.report.message = [this.report.message, message].filter(Boolean).join(' ')
  }

  private journal() {
    return this.adapters.journal && journalDirectory(this.root, this.adapters.journal)
  }

  // Prepare before making names visible. Once bytes are published a metadata
  // failure must leave the intent intact, not retry the disk mutation.
  private async logged(changes: FileChange[], ids: string[], perform: () => Promise<void>, moved?: [string, string][]) {
    const save = this.adapters.persist
    const id = randomUUID()
    await save?.('prepare', id, changes, ids, moved)
    try {
      this.check()
      await perform()
    } catch (error) {
      if (error instanceof UncertainPublication) {
        const paths = changes.slice(0, 3).map(c => [c.from, c.to].filter(Boolean).join(' → ')).join(', ')
        this.notice('Resultado incerto. Confira ' + paths + ' antes de repetir. Reinicie o aplicativo ou selecione novamente a raiz para conferir as referências.')
      } else await save?.('rollback', id, changes, ids).catch(() => this.notice('Confira os metadados pendentes.'))
      throw error
    }
    if (!save) return
    this.report.journalIds ??= []
    this.report.journalIds.push(id)
    try { await save('commit', id, changes, ids, moved) }
    catch { this.notice('Disco alterado. Metadados pendentes de reconciliação.') }
  }

  private async track(path: string, id: string, to?: string, from?: string) {
    await this.adapters.fault?.('beforePersist', path)
    const dir = this.journal()
    if (!dir) return
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const external = !!from && !descendants(this.root, from)
    const locator: Locator = { part: this.rel(path), to: to && this.rel(to), id, external,
      from: from && !external ? this.rel(from) : undefined }
    await writeFile(join(dir, basename(path)), JSON.stringify(locator), { mode: 0o600, flag: 'wx', flush: true })
  }

  private async untrack(path: string) {
    const dir = this.journal()
    if (dir) await unlink(join(dir, basename(path))).catch(() => {})
  }

  private async renameOne(from: string, to: string, id: string, recovering = false, evidence?: Tree) {
    const check = recovering ? this.active : this.check
    await this.pin(this.root)
    await this.pin(dirname(from))
    const parent = await this.pin(dirname(to))
    ensure(!(await existing(to)), 'O destino já existe.')
    await exclusiveMove(from, to, id, parent, check, evidence, this.active)
    this.parents.delete(from)
    this.parents.delete(to)
  }

  private async transferFile(from: string, path: string, expected: string, record: (id: string) => Promise<void>) {
    await this.adapters.fault?.('beforeRead', from)
    this.check()
    ensure(identity(await inspect(from)) === expected)
    const input = await open(from, noFollow)
    try {
      ensure(identity(await input.stat({ bigint: true })) === expected)
      await this.adapters.fault?.('beforeWrite', from)
      const output = await anchored(path, await this.guard(path), this.check, at => open(at, 'wx', 0o600))
      try {
        await record(identity(await output.stat({ bigint: true })))
        for await (const bytes of input.createReadStream({ autoClose: false, highWaterMark: 256 * 1024 })) {
          this.check()
          await output.writeFile(bytes)
          this.progress.bytes = (this.progress.bytes ?? 0) + bytes.length
          await this.adapters.fault?.('chunk', path)
          this.emit()
        }
        await output.sync()
      } finally { await output.close() }
    } finally { await input.close() }
  }

  // Copy privately, verify content and membership in both directions, then
  // publish the entire subtree with one no-clobber rename.
  private async copyTree(from: string, to: string, tree: Tree, prepare?: () => Promise<void>,
    move = false, historyId?: string) {
    const tmp = temporary(to)
    if (this.progress.total === 1 && this.progress.path === this.rel(from)) {
      this.progress.totalBytes = [...tree.values()].reduce((total, entry) => total + entry.size, 0)
    }
    const made = new Map<string, string>()
    let tracked = false
    let uncertain = false
    const record = async (part: string, id: string) => {
      made.set(part, id)
      if (!part) {
        await this.track(tmp, id, to, from)
        tracked = true
      }
    }
    try {
      for (const [part, item] of tree) {
        const source = join(from, part), path = join(tmp, part)
        if (item.hash === undefined) {
          await anchored(path, await this.guard(path), this.check, at => mkdir(at, { mode: 0o700 }))
          await record(part, identity(await inspect(path)))
          await this.pin(path)
        } else await this.transferFile(source, path, item.id, id => record(part, id))
      }
      await this.adapters.fault?.('verify', tmp)
      compare(tree, await snapshot(tmp, this.check), 'copy')
      await this.adapters.fault?.('afterVerify', tmp)
      await this.adapters.fault?.('beforeCommit', to)
      compare(tree, await snapshot(from, this.check))
      const verified = await snapshot(tmp, this.check)
      compare(tree, verified, 'copy')
      for (const [part, item] of verified) ensure(made.get(part) === item.id)
      await prepare?.()
      const change: FileChange = { to: this.rel(to) }
      if (historyId) change.historyId = historyId
      if (move) change.from = this.rel(from)
      let partial: unknown
      await this.logged([change], [top(verified).id], async () => {
        await this.renameOne(tmp, to, top(verified).id, false, verified)
        made.clear()
        try {
          await this.adapters.fault?.('afterPublish', to)
          if (move) {
            await this.adapters.fault?.('beforeRemove', from)
            compare(verified, await snapshot(to, this.check), 'history')
            compare(tree, await snapshot(from, this.check))
            await this.eraseVerified(from, tree, { from, to, tree: verified })
            this.rebind(tree, verified)
          }
        } catch (error) {
          if (error instanceof UncertainPublication) throw error
          // A failed retirement is only a successful copy if it still exists
          // with the exact bytes and identities that we published.
          compare(verified, await snapshot(to, this.active), 'history')
          delete change.from
          partial = error
        }
      }, move && this.adapters.persist ? [...tree].map(([part, source]) => [source.id, verified.get(part)!.id]) : undefined)
      if (partial) {
        this.created(to, verified, from, tree)
        this.notice('Cópia concluída. Confira a origem antes de repetir o movimento.')
        throw partial
      }
      return verified
    } catch (error) {
      uncertain = error instanceof UncertainPublication
      throw error
    } finally {
      if (made.size && !uncertain) {
        try {
          await removeKnown(tmp, made, this.active)
          made.clear()
        } catch { this.notice('Cópia incompleta preservada em ' + this.rel(tmp) + '.') }
      }
      if (!made.size && tracked && !uncertain) await this.untrack(tmp)
    }
  }

  private async eraseVerified(path: string, tree: Tree, destination?: Move) {
    compare(tree, await snapshot(path, this.check), 'history')
    const tmp = temporary(path)
    await this.track(tmp, top(tree).id, undefined, path)
    await this.renameOne(path, tmp, top(tree).id, false, tree)
    try {
      const verified = await snapshot(tmp, this.active)
      compare(tree, verified, 'history')
      const surviving = destination && { path: destination.to, tree: await snapshot(destination.to, this.active) }
      if (destination && surviving) {
        compare(destination.tree, surviving.tree, 'history')
        compare(verified, surviving.tree, 'copy')
      }
      await removeKnown(tmp, identities(tree), this.active, verified, surviving)
      await this.untrack(tmp)
    } catch (error) {
      try {
        await this.renameOne(tmp, path, top(tree).id, true)
        await this.untrack(tmp)
      } catch { this.notice('Verifique a origem preservada em ' + this.rel(tmp) + '.') }
      throw error
    }
  }

  private async move({ from, to, tree }: Move, hidden = false, prepare?: () => Promise<void>) {
    const source = top(tree)
    const parent = await this.guard(to)
    let cross = source.id.split('/')[0] !== parent.split('/')[0]
    try { await this.adapters.fault?.('beforeMove', from) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      cross = true
    }
    let next = tree
    if (cross) {
      next = await this.copyTree(from, to, tree, prepare, true)
    } else {
      await this.adapters.fault?.('beforeCommit', to)
      compare(tree, await snapshot(from, this.check))
      await prepare?.()
      await this.logged([{ from: this.rel(from), to: this.rel(to) }], [source.id],
        () => this.renameOne(from, to, source.id, false, tree))
    }
    this.inverse.push({ kind: 'move', move: { from: to, to: from, tree: next }, hidden })
    this.report.changes.push({ from: this.rel(from), to: this.rel(to) })
  }

  private created(path: string, tree: Tree, original?: string, source?: Tree) {
    this.inverse.push({ kind: 'remove', path, tree, original, source })
    this.report.changes.push({ to: this.rel(path) })
  }

  private async create(path: string, previous?: string) {
    await this.adapters.fault?.('beforeCommit', path)
    const ids = ['']
    const change: FileChange = { to: this.rel(path) }
    if (previous) change.historyId = previous
    await this.logged([change], ids, async () => {
      await anchored(path, await this.guard(path), this.check, at => mkdir(at))
      this.parents.delete(path)
      const tree = await snapshot(path, this.active)
      ensure(tree.size === 1 && !top(tree).hash)
      ids[0] = top(tree).id
      if (previous) this.rebound.set(previous, ids[0])
      this.created(path, tree)
      if (previous) this.report.changes.at(-1)!.historyId = previous
    })
  }

  private async freeName(path: string, directory: boolean) {
    const extension = directory ? '' : extname(path)
    const stem = basename(path, extension)
    for (let i = 1; i <= 100_000; i++) {
      this.check()
      let short = stem
      const suffix = ' (' + i + ')' + extension
      while (short && Buffer.byteLength(short + suffix) > 240) short = [...short].slice(0, -1).join('')
      const candidate = join(dirname(path), validFilename(short + suffix))
      if (!await existing(candidate)) return candidate
    }
    throw Error('Não há nome livre.')
  }

  private async decide(info: FileConflict) {
    const answer = this.policy.get(info.kind) ?? await this.adapters.conflict(info)
    if (answer.action === 'cancel') this.cancel()
    this.check()
    ensure(answer.action === 'both' || answer.action === 'skip' ||
      (answer.action === 'merge' && info.kind === 'directory') ||
      (answer.action === 'replace' && info.kind === 'file'), 'Escolha incompatível com o conflito.')
    if (answer.remaining) this.policy.set(info.kind, answer)
    return answer.action
  }

  private async transfer(from: string, to: string, move: boolean, duplicate = false, expected?: string) {
    if (move && from === to) return
    ensure(!descendants(from, dirname(to)), 'Uma pasta não pode ser transferida para si ou seus descendentes.')
    await this.guard(to)
    const tree = await snapshot(from, this.check)
    if (expected) ensure(top(tree).stamp === expected)
    const directory = top(tree).hash === undefined
    let backup: Move | undefined
    let prepare: (() => Promise<void>) | undefined
    if (duplicate || from === to) to = await this.freeName(to, directory)
    else {
      const target = await existing(to)
      if (target) {
        // Replacing a result of this very batch would give its inverse two
        // different identities for the same path. Keep both or skip instead.
        const published = this.report.changes.some(change => change.to === this.rel(to))
        const kind = published ? 'published' : directory !== target.isDirectory() ? 'mixed' : directory ? 'directory' : 'file'
        const original = kind === 'file' ? await snapshot(to, this.check) : undefined
        const action = await this.decide({ kind, source: this.rel(from), target: this.rel(to) })
        if (action === 'skip') { this.report.skipped.push(this.rel(from)); return }
        await this.guard(to)
        ensure(version(await inspect(to)) === version(target))
        compare(tree, await snapshot(from, this.check))
        if (original) compare(original, await snapshot(to, this.check))
        if (action === 'both') to = await this.freeName(to, directory)
        if (action === 'merge') {
          await this.pin(to)
          for (const part of tree.keys()) {
            if (!part || part.includes(sep)) continue
            this.check()
            await this.pin(to)
            ensure(identity(await inspect(from)) === top(tree).id)
            await this.transfer(join(from, part), join(to, part), move, false, tree.get(part)!.stamp)
          }
          if (move && !(await readdir(from)).length) {
            await this.guard(from)
            ensure(identity(await inspect(from)) === top(tree).id)
            this.check()
            await this.logged([{ from: this.rel(from), historyId: top(tree).id }], [top(tree).id], async () => {
              await anchored(from, await this.guard(from), this.check, async at => {
                ensure(identity(await details(at)) === top(tree).id)
                this.check()
                await rmdir(at)
              })
            })
            this.parents.delete(from)
            this.inverse.push({ kind: 'mkdir', path: from, id: top(tree).id })
            this.report.changes.push({ from: this.rel(from), historyId: top(tree).id })
          }
          return
        }
        if (action === 'replace' && original) {
          // Keep the old name and contents intact until the new file is
          // verified and ready. A late change voids the confirmation.
          prepare = async () => {
            const path = temporary(to, 'backup')
            compare(original, await snapshot(to, this.check))
            await this.track(path, top(original).id, undefined, to)
            try {
              await this.logged([{ from: this.rel(to), to: this.rel(path) }], [top(original).id],
                () => this.renameOne(to, path, top(original).id, false, original))
            } catch (error) {
              if (!await existing(path).catch(() => true)) await this.untrack(path)
              throw error
            }
            backup = { from: path, to, tree: original }
            this.inverse.push({ kind: 'move', move: backup, hidden: true })
            this.report.changes.push({ from: this.rel(to), to: this.rel(path) })
            await this.adapters.fault?.('afterBackup', path)
          }
        }
      }
    }
    try {
      if (move) await this.move({ from, to, tree }, false, prepare)
      else this.created(to, await this.copyTree(from, to, tree, prepare), from, tree)
      if (backup) {
        this.notice('Versão anterior preservada em ' + this.rel(backup.from) + ' (Ctrl+H).')
        await this.untrack(backup.from)
      }
    } catch (error) {
      if (backup) {
        try {
          await this.renameOne(backup.from, backup.to, top(backup.tree).id, true)
          await this.untrack(backup.from)
          this.inverse.pop()
          const restored = this.report.changes.pop()!
          const journalId = this.report.journalIds?.pop()
          if (journalId) await this.adapters.persist?.('rollback', journalId, [restored], [top(backup.tree).id])
            .catch(() => this.notice('Confira a recuperação dos metadados da versão anterior.'))
        } catch { this.notice('Recupere a versão anterior em ' + this.rel(backup.from) + ' (Ctrl+H).') }
      }
      throw error
    }
  }

  // Use two passes only for interdependent names. If interrupted, reverse
  // individual renames in reverse order without overwriting a competing item.
  private async rename(moves: Move[]) {
    const sources = new Set(moves.map(item => item.from))
    ensure(new Set(moves.map(item => item.to)).size === moves.length, 'Dois itens teriam o mesmo nome.')
    for (const { from, to, tree } of moves) {
      await this.guard(from)
      if (!sources.has(to)) ensure(!(await existing(to)), 'Já existe ' + this.rel(to) + '.')
      compare(tree, await snapshot(from, this.check), 'history')
    }
    if (!moves.length) return
    const changes = moves.map(({ from, to }) => ({ from: this.rel(from), to: this.rel(to) }))
    await this.logged(changes, moves.map(m => top(m.tree).id), () => this.renameBatch(moves))
    this.inverse.push({ kind: 'rename', moves: moves.map(({ from, to, tree }) => ({ from: to, to: from, tree })) })
    for (const change of changes) this.report.changes.push(change)
  }

  private async renameBatch(moves: Move[]) {
    const done: { from: string; to: string; id: string }[] = []
    const staged = new Map<string, string>()
    const shift = async (from: string, to: string, tree: Tree) => {
      await this.adapters.fault?.('beforeCommit', to)
      compare(tree, await snapshot(from, this.check), 'history')
      const id = top(tree).id
      await this.renameOne(from, to, id, false, tree)
      done.push({ from, to, id })
    }
    try {
      const targets = new Set(moves.map(item => item.to))
      for (const { from, to, tree } of moves) {
        if (!targets.has(from)) continue
        const tmp = temporary(from)
        await this.track(tmp, top(tree).id, to, from)
        staged.set(from, tmp)
        await shift(from, tmp, tree)
      }
      for (const { from, to, tree } of moves) await shift(staged.get(from) ?? from, to, tree)
    } catch (error) {
      let failure = error
      for (const { from, to, id } of done.reverse()) {
        try { await this.renameOne(to, from, id, true) }
        catch (rollback) {
          this.notice('Confira ' + this.rel(to) + ' antes de repetir.')
          failure = new UncertainPublication(to, rollback)
        }
      }
      throw failure
    } finally {
      for (const tmp of staged.values()) {
        if (this.adapters.active() && !await existing(tmp).catch(() => true)) await this.untrack(tmp)
      }
    }
  }

  // Undo of an import may not reuse authority for the original external path.
  // Move the verified local copy into private profile storage for redo.
  private async importHistory(from: string, to: string, tree: Tree) {
    const journal = this.journal()
    ensure(journal, 'Para desfazer esta importação, use a lixeira.')
    const cache = join(journal, 'refazer')
    await mkdir(cache, { recursive: true, mode: 0o700 })
    const removing = descendants(this.root, from)
    const path = removing ? from : to
    const backup = removing ? join(cache, randomUUID()) : from
    ensure(dirname(backup) === cache)
    await this.guard(path)
    compare(tree, await snapshot(from, this.check), 'history')
    const target = removing ? backup : to
    const parent = identity(await inspect(dirname(target)))
    ensure(parent.split('/')[0] === top(tree).id.split('/')[0], 'Refazer indisponível entre volumes. Use a lixeira.')
    const change = { [removing ? 'from' : 'to']: this.rel(path), historyId: top(tree).id }
    await this.logged([change], [top(tree).id],
      () => exclusiveMove(from, target, top(tree).id, parent, this.check, tree, this.active))
    if (removing) {
      this.inverse.push({ kind: 'copy', from: backup, to: path, tree })
      this.report.changes.push({ from: this.rel(path), historyId: top(tree).id })
    } else {
      this.created(path, tree, backup)
      this.report.changes.at(-1)!.historyId = top(tree).id
    }
  }

  private async replay(step: Step) {
    const path = step.kind === 'rename' ? step.moves[0].from : step.kind === 'move' ? step.move.from :
      step.kind === 'copy' ? step.to : step.path
    this.progress.path = this.rel(path)
    await this.adapters.fault?.('beforeUndo', path)
    await this.guard(path)
    switch (step.kind) {
      case 'mkdir': return this.create(path, step.id)
      case 'rename': return this.rename(step.moves)
      case 'move': {
        const current = await snapshot(path, this.check)
        compare(step.move.tree, current, 'history')
        return this.move({ ...step.move, tree: current }, step.hidden)
      }
      case 'remove': {
        if (step.original && !descendants(this.root, step.original)) return this.importHistory(path, '', step.tree)
        const other = step.original && step.source ? { from: path, to: step.original, tree: step.source } : undefined
        if (other) compare(other.tree, await snapshot(other.to, this.check), 'history')
        await this.logged([{ from: this.rel(path), historyId: top(step.tree).id }], [top(step.tree).id],
          () => this.eraseVerified(path, step.tree, other))
        this.inverse.push(step.original ?
          { kind: 'copy', from: step.original, to: path, tree: step.tree, source: step.source } :
          { kind: 'mkdir', path, id: top(step.tree).id })
        this.report.changes.push({ from: this.rel(path), historyId: top(step.tree).id })
        return
      }
      case 'copy': {
        if (!descendants(this.root, step.from)) return this.importHistory(step.from, path, step.tree)
        const current = await snapshot(step.from, this.check)
        ensure(step.source)
        compare(step.source, current, 'history')
        const copy = await this.copyTree(step.from, path, current, undefined, false, top(step.tree).id)
        this.rebind(step.tree, copy)
        this.created(path, copy, step.from, current)
        this.report.changes.at(-1)!.historyId = top(step.tree).id
      }
    }
  }

  private async item(kind: FileOperation['kind'], from: string, folder: string, expected?: string) {
    const path = this.rel(from)
    if (kind !== 'import') await this.guard(from)
    switch (kind) {
      case 'size': {
        let size = 0
        try {
          await snapshot(from, this.check, true, bytes => {
            size += bytes
            this.progress.bytes = (this.progress.bytes ?? 0) + bytes
            this.emit()
          })
        } catch (error) {
          this.notice('Tamanho parcial de ' + path + ': ' + size + ' B.')
          throw error
        }
        this.report.sizes![path] = size
        break
      }
      case 'trash': {
        const tree = await snapshot(from, this.check)
        if (expected) ensure(top(tree).stamp === expected)
        await this.adapters.fault?.('beforeTrash', from)
        await this.guard(from)
        compare(tree, await snapshot(from, this.check))
        this.check()
        await this.logged([{ from: path }], [top(tree).id], async () => {
          ensure(version(await inspect(from)) === top(tree).stamp)
          this.check()
          await this.adapters.trash(from)
          ensure(!await existing(from), 'A lixeira não confirmou o recebimento.')
        })
        this.report.changes.push({ from: path })
        this.report.message = 'Abra a Lixeira no gerenciador do sistema para restaurar.'
        break
      }
      case 'duplicate': return this.transfer(from, from, false, true, expected)
      case 'move':
      case 'copy':
      case 'import': return this.transfer(from, join(folder, validFilename(basename(from))), kind === 'move', false, expected)
      default: throw Error('Operação inválida.')
    }
  }

  private async process(op: FileOperation, external: string[]) {
    ensure(op && Array.isArray(op.paths) && op.paths.length <= 100_000 && Array.isArray(external), 'Operação inválida.')
    await this.pin(this.root)
    if (this.adapters.journal) {
      const notices = await recoveryNotices(this.root, this.adapters.journal)
      if (notices.length) this.notice(notices.join(' '))
    }
    if (['move', 'copy', 'rename', 'duplicate', 'import'].includes(op.kind)) await requirePublication()
    if (op.kind === 'undo' || op.kind === 'redo') {
      const history = op.kind === 'undo' ? this.undo : this.redo
      const batch = history.at(-1)
      ensure(batch?.length, 'Nenhuma operação disponível no histórico.')
      this.progress.total = batch.length
      this.emit()
      // A replacement spans two records. Validate the backup and replacement
      // before moving either of them out of the way.
      if (batch.some(step => step.kind === 'move' && step.hidden)) {
        for (const step of batch) {
          if (step.kind === 'move') compare(step.move.tree, await snapshot(step.move.from, this.check), 'history')
          if (step.kind === 'copy') compare(step.source ?? step.tree, await snapshot(step.from, this.check), 'history')
        }
      }
      while (batch.length) {
        this.check()
        await this.replay(batch.at(-1)!)
        batch.pop()
        this.progress.completed++
        this.emit()
      }
      history.pop()
      return
    }
    const hasDestination = ['move', 'copy', 'import', 'mkdir'].includes(op.kind)
    const folder = hasDestination ? this.local(op.destination, true) : this.root
    await this.pin(folder)
    if (hasDestination && op.destinationVersion !== undefined) {
      ensure(op.destinationVersion === version(await inspect(folder)), 'O destino mudou. Atualize a pasta antes de repetir.')
    }
    if (op.kind === 'mkdir') {
      ensure(Array.isArray(op.names) && op.names.length === 1)
      await this.create(join(folder, validFilename(op.names[0])))
      return
    }
    const paths = op.kind === 'import' ? external : op.paths.map(path => this.local(path))
    ensure(paths.length && paths.length <= 100_000, 'Selecione ao menos um item.')
    if (op.kind === 'import') {
      for (const path of paths) {
        ensure(typeof path === 'string' && isAbsolute(path) && dirname(path) !== path, 'Origem inválida.')
        ensure(!descendants(path, folder), 'Não é possível importar para uma pasta descendente.')
        validFilename(basename(path))
      }
    }
    const unique = new Set(paths)
    const roots = [...unique].filter(item => {
      for (let p = dirname(item); dirname(p) !== p; p = dirname(p)) if (unique.has(p)) return false
      return true
    })
    this.progress.total = roots.length
    this.emit()
    const expectedVersion = (path: string) => {
      const key = this.rel(path)
      if (op.kind === 'import' || op.kind === 'size' || !op.versions || !Object.hasOwn(op.versions, key)) return
      const stamp = op.versions[key]
      ensure(typeof stamp === 'string' && stamp.length > 0, 'Identidade inválida.')
      return stamp
    }
    if (op.kind === 'rename') {
      ensure(op.names && Array.isArray(op.names) && op.names.length === paths.length, 'Nomes inválidos.')
      const moves: Move[] = []
      const positions = new Map<string, number>()
      for (const [index, path] of paths.entries()) if (!positions.has(path)) positions.set(path, index)
      for (const from of roots) {
        const to = join(dirname(from), validFilename(op.names[positions.get(from)!]))
        if (from !== to) {
          const tree = await snapshot(from, this.check)
          const expected = expectedVersion(from)
          if (expected) ensure(top(tree).stamp === expected)
          moves.push({ from, to, tree })
        }
      }
      await this.rename(moves)
      this.progress.completed = roots.length
      this.emit()
      return
    }
    if (op.kind === 'size') this.report.sizes = Object.create(null)
    if (op.kind === 'copy' || op.kind === 'move') {
      ensure(!roots.some(path => descendants(path, folder)), 'Seleção contém a pasta de destino ou uma pasta ancestral.')
    }
    // Capture all selected identities before opening the first conflict dialog.
    // Never silently act on a different item that later occupied the same name.
    const selected = new Map<string, string | Error>()
    if (roots.length > 1 && op.kind !== 'size') {
      for (let i = 0; i < roots.length; i += 24) {
        this.check()
        await Promise.all(roots.slice(i, i + 24).map(async path => {
          try { selected.set(path, version(await inspect(path))) }
          catch (e) { selected.set(path, Error(errorText(e))) }
        }))
      }
    }
    for (const from of roots) {
      this.check()
      this.progress.path = this.rel(from)
      try {
        const expected = selected.get(from)
        if (expected instanceof Error) throw expected
        const requested = expectedVersion(from)
        if (expected || requested) {
          const current = version(await inspect(from))
          ensure((!expected || expected === current) && (!requested || requested === current))
        }
        await this.item(op.kind, from, folder, expected ?? requested)
        this.progress.completed++
      } catch (e) {
        this.fail(this.progress.path, e)
        if (!this.adapters.active() || this.stopped) break
      }
      this.emit()
    }
  }

  async run(op: FileOperation, external: string[] = []): Promise<FileReport> {
    ensure(!this.busy, 'Aguarde a operação em andamento.')
    this.busy = true
    this.stopped = false
    this.parents.clear()
    this.policy.clear()
    this.progress = { path: '', completed: 0, total: 1 }
    this.report = { changes: [], failures: [], skipped: [], cancelled: false }
    this.inverse = []
    try { await this.process(op, external) }
    catch (error) { this.fail(this.progress.path, error) }
    finally { this.busy = false }
    const { kind } = op ?? {}
    if (kind !== 'undo' && kind !== 'redo' && this.report.changes.length) this.redo.length = 0
    if (this.inverse.length) {
      const stack = kind === 'undo' ? this.redo : this.undo
      stack.push(this.inverse)
      if (stack.length > 64) stack.shift()
      // Preserve the latest batch even for large trees, limit older manifests.
      let retained = 0
      for (let i = stack.length - 1; i >= 0; i--) {
        for (const step of stack[i]) {
          if (step.kind === 'rename') for (const move of step.moves) retained += move.tree.size
          else if (step.kind === 'move') retained += step.move.tree.size
          else if (step.kind !== 'mkdir') retained += step.tree.size + (step.source?.size ?? 0)
          else retained++
        }
        if (retained > 100_000) { stack.splice(0, Math.min(i + 1, stack.length - 1)); break }
      }
    }
    this.updateHistory()
    this.report.cancelled = this.stopped
    return this.report
  }
}
