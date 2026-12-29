// The caller supplies absolute, already scoped paths. Never traverse a link, even in
// an ancestor. Keep both parents open until mv exits: an ancestor renamed during
// the syscall cannot redirect publication through a replacement symlink.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { access, lstat, open, readdir, realpath, rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { validFilename } from '../shared/composer'

export const changed = 'O item mudou durante a operação. Atualize a pasta e confira os arquivos.'
export function ensure(value: unknown, message = changed): asserts value {
  if (!value) throw Error(message)
}

export const identity = (s: BigIntStats) => [s.dev, s.ino, s.birthtimeNs].join('/')
export const version = (s: BigIntStats) => [identity(s), s.size, s.mtimeNs, s.ctimeNs].join('/')
export const diskVersion = version
export const noFollow = constants.O_NOFOLLOW | constants.O_NONBLOCK
export const details = (path: string) => lstat(path, { bigint: true })

export async function inspect(path: string) {
  const info = await details(path)
  ensure(info.isFile() || info.isDirectory(), 'Links simbólicos e arquivos especiais não são permitidos.')
  ensure(resolve(path) === path && await realpath(path) === path, 'Caminho ambíguo ou com links.')
  return info
}

export async function existing(path: string) {
  try { return await inspect(path) }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}

// Use the verified parent descriptor for mutations. Replacing its pathname
// with a link after validation cannot redirect the syscall.
export async function anchored<T>(path: string, parent: string, check: () => void, fn: (at: string) => Promise<T>) {
  ensure(process.platform === 'linux', 'A operação requer suporte a descritores de diretório no Linux.')
  const fd = await open(dirname(path), noFollow | constants.O_DIRECTORY)
  try {
    ensure(identity(await fd.stat({ bigint: true })) === parent)
    ensure(identity(await inspect(dirname(path))) === parent)
    check()
    return await fn('/proc/self/fd/' + fd.fd + '/' + basename(path))
  } finally { await fd.close() }
}

// Node lacks renameat2(RENAME_NOREPLACE). Probe the actual options without
// supplying any filenames, and never fall back to stat + clobbering rename.
const mv = '/usr/bin/mv'
const flags = ['--no-copy', '--update=none-fail', '-T']
const unavailable = 'Não foi possível gravar com segurança. Requer Linux, /proc/self/fd e GNU mv com --no-copy --update=none-fail -T.'
type Support = { available: boolean; version?: string; reason?: string }
let support: Promise<Support> | undefined

async function detect(): Promise<Support> {
  const missing = { available: false, reason: unavailable }
  if (process.platform !== 'linux') return missing
  try {
    await access('/proc/self/fd')
    return await new Promise<Support>(resolve => {
      const child = spawn(mv, [...flags, '--version'], {
        stdio: ['ignore', 'pipe', 'ignore'], env: { LC_ALL: 'C' }, timeout: 3000,
      })
      let output = ''
      child.stdout.on('data', chunk => { if (output.length < 256) output += chunk })
      child.once('error', () => resolve(missing))
      child.once('close', code => {
        const version = /^mv \(GNU coreutils\) ([0-9.]+)/.exec(output)?.[1]
        resolve(code === 0 && version ? { version, available: true } : missing)
      })
    })
  } catch { return missing }
}

export function publicationSupport(refresh = false) {
  if (refresh || !support) support = detect()
  return support
}

export async function requirePublication() {
  ensure((await publicationSupport()).available, unavailable)
}

// A spawn followed by loss of the original name cannot be rolled back on
// the strength of an exception. The caller must retain its recovery record.
export class UncertainPublication extends Error {
  constructor(target: string, cause: unknown) {
    super('Gravação não confirmada. Confira o destino ' + basename(target) + '.', { cause })
  }
}

export async function exclusiveMove(from: string, to: string, source: string, targetParent: string, check: () => void,
  evidence?: Tree, after = check) {
  await requirePublication()
  const sameFile = evidence && top(evidence).hash && top(evidence).stamp === version(await inspect(from))
  const current = sameFile ? evidence : await snapshot(from, check)
  if (evidence) compare(evidence, current, 'history')
  const expected = evidence ?? current
  ensure(top(expected).id === source)
  const a = await open(dirname(from), noFollow | constants.O_DIRECTORY)
  let dispatched = false
  try {
    const b = await open(dirname(to), noFollow | constants.O_DIRECTORY)
    try {
      const sourceParent = identity(await a.stat({ bigint: true }))
      ensure(identity(await inspect(dirname(from))) === sourceParent)
      ensure(identity(await b.stat({ bigint: true })) === targetParent)
      ensure(identity(await inspect(dirname(to))) === targetParent)
      ensure(version(await inspect(from)) === top(current).stamp)
      check()
      await new Promise<void>((ok, fail) => {
        dispatched = true
        const child = spawn(mv, [...flags, '--',
          '/proc/self/fd/3/' + basename(from), '/proc/self/fd/4/' + basename(to)], {
          stdio: ['ignore', 'ignore', 'ignore', a.fd, b.fd], shell: false, env: { LC_ALL: 'C' },
        })
        child.once('error', fail)
        child.once('exit', code => code === 0 ? ok() :
          fail(Error('Renomeação exclusiva recusada. Verifique o destino, a permissão e o GNU mv.')))
      })
      // A zero exit alone does not establish that mv published anything.
      // Check the two pinned directories, names, every inode and every byte
      // before retiring another copy. Do not attempt an overwrite on failure.
      after()
      ensure(identity(await inspect(dirname(from))) === sourceParent)
      ensure(identity(await inspect(dirname(to))) === targetParent)
      ensure(!await existing(from), 'A origem permaneceu. Confira o destino antes de repetir.')
      compare(expected, await snapshot(to, after), 'history')
      await b.sync()
      if (sourceParent !== targetParent) await a.sync()
    } finally { await b.close() }
  } catch (error) {
    if (dispatched) {
      // Inspect the original parent descriptor, even after revocation. This
      // reads only a stat and cannot traverse a new ancestor or symlink.
      const original = '/proc/self/fd/' + a.fd + '/' + basename(from)
      const unchanged = await details(original).then(s => version(s) === top(current).stamp, () => false)
      if (!unchanged) throw new UncertainPublication(to, error)
    }
    throw error
  } finally {
    try { await a.close() }
    catch (error) { throw dispatched ? new UncertainPublication(to, error) : error }
  }
}

export type Tree = Map<string, { id: string; stamp: string; size: number; hash?: string }>
export const top = (tree: Tree) => tree.get('')!

export async function snapshot(root: string, check: () => void, sizesOnly = false, count?: (bytes: number) => void) {
  const items: Tree = new Map()
  async function visit(part: string, at: string, leaf = false) {
    check()
    const path = join(root, part)
    const stat = await inspect(path)
    if (leaf) ensure(stat.isFile())
    const id = identity(stat), stamp = version(stat)
    // A descendant belongs to the directory we opened, not to any later
    // occupant of the same pathname. This also applies to import sources.
    if (at !== path) ensure(version(await details(at)) === stamp)
    if (stat.isDirectory()) {
      if (!sizesOnly) items.set(part, { id, stamp, size: 0 })
      const dir = await open(at, noFollow | constants.O_DIRECTORY)
      try {
        ensure(version(await dir.stat({ bigint: true })) === stamp)
        const cursor = process.platform === 'linux' ? '/proc/self/fd/' + dir.fd : path
        // Conferir até quatro arquivos irmãos por vez. Nunca paralelizar ramos
        // recursivos ou fechar o descritor com leituras pendentes, mesmo em erro.
        const entries = await readdir(cursor, { withFileTypes: true })
        for (let i = 0; i < entries.length;) {
          const first = entries[i]
          if (sizesOnly || !first.isFile()) {
            await visit(join(part, validFilename(first.name)), join(cursor, first.name))
            i++
            continue
          }
          const batch: string[] = []
          while (batch.length < 4 && entries[i]?.isFile()) batch.push(validFilename(entries[i++].name))
          const results = await Promise.allSettled(batch.map(name => visit(join(part, name), join(cursor, name), true)))
          for (const result of results) if (result.status === 'rejected') throw result.reason
        }
      } finally { await dir.close() }
    } else {
      const size = Number(stat.size)
      count?.(size)
      if (!sizesOnly) {
        const hash = createHash('sha256')
        const handle = await open(at, noFollow)
        try {
          ensure(version(await handle.stat({ bigint: true })) === stamp)
          const buffer = Buffer.allocUnsafe(Math.min(size, 64 * 1024))
          for (let remaining = size; remaining > 0;) {
            check()
            const { bytesRead } = await handle.read(buffer, 0, Math.min(remaining, buffer.length))
            ensure(bytesRead > 0)
            hash.update(buffer.subarray(0, bytesRead))
            remaining -= bytesRead
          }
          ensure(version(await handle.stat({ bigint: true })) === stamp)
        } finally { await handle.close() }
        items.set(part, { id, stamp, size, hash: hash.digest('hex') })
      }
    }
    ensure(version(await details(path)) === stamp)
  }
  await visit('', root)
  return items
}

export function compare(before: Tree, after: Tree, mode: 'copy' | 'history' | 'exact' = 'exact') {
  ensure(before.size === after.size)
  for (const [part, a] of before) {
    const b = after.get(part)
    ensure(b && a.hash === b.hash && a.size === b.size)
    if (mode !== 'copy') ensure(a.id === b.id)
    if (mode === 'exact') ensure(a.stamp === b.stamp)
  }
}

// Only remove known children, from leaves up. A new file or replaced inode
// blocks removal; never use recursive rm on a path that may have changed.
export async function removeKnown(root: string, items: Map<string, string>, check: () => void, verified?: Tree,
  surviving?: { path: string; tree: Tree }) {
  for (const [part, id] of [...items].reverse()) {
    const path = join(root, part)
    const parent = identity(await inspect(dirname(path)))
    await anchored(path, parent, check, async at => {
      if (verified?.get(part)?.hash) {
        ensure(surviving)
        const peer = surviving.tree.get(part)
        ensure(peer && peer.hash === verified.get(part)?.hash)
        ensure(version(await inspect(join(surviving.path, part))) === peer.stamp)
      }
      const stat = await details(at)
      ensure(identity(stat) === id)
      if (verified && stat.isFile()) ensure(verified.get(part)?.stamp === version(stat))
      check()
      if (stat.isDirectory()) await rmdir(at)
      else await unlink(at)
    })
  }
}
