// The caller supplies absolute, already scoped paths. Never traverse a link, even in
// an ancestor. Keep both parents open until mv exits: an ancestor renamed during
// the syscall cannot redirect publication through a replacement symlink.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, readdir, realpath, rmdir, unlink } from 'node:fs/promises'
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

// Node lacks renameat2(RENAME_NOREPLACE). Require the GNU no-copy variant.
// On unsupported platforms or missing coreutils, refuse rather than emulate
// exclusive rename with stat + rename (which silently clobbers on Unix).
export async function exclusiveMove(from: string, to: string, source: string, targetParent: string, check: () => void) {
  ensure(process.platform === 'linux', 'Esta plataforma não oferece renomeação exclusiva.')
  const flags = noFollow | constants.O_DIRECTORY
  const a = await open(dirname(from), flags)
  try {
    const b = await open(dirname(to), flags)
    try {
      ensure(identity(await a.stat({ bigint: true })) === identity(await inspect(dirname(from))))
      ensure(identity(await b.stat({ bigint: true })) === targetParent)
      ensure(identity(await inspect(dirname(to))) === targetParent)
      ensure(identity(await inspect(from)) === source)
      check()
      await new Promise<void>((ok, fail) => {
        const child = spawn('/usr/bin/mv', ['--no-copy', '--update=none-fail', '-T', '--',
          '/proc/self/fd/3/' + basename(from), '/proc/self/fd/4/' + basename(to)], {
          stdio: ['ignore', 'ignore', 'ignore', a.fd, b.fd], shell: false,
        })
        child.once('error', fail)
        child.once('exit', code => code === 0 ? ok() :
          fail(Error('Renomeação exclusiva recusada. Verifique o destino, a permissão e o GNU mv.')))
      })
    } finally { await b.close() }
  } finally { await a.close() }
}

export type Tree = Map<string, { id: string; stamp: string; size: number; hash?: string }>
export const top = (tree: Tree) => tree.get('')!

export async function snapshot(root: string, check: () => void, sizesOnly = false, count?: (bytes: number) => void) {
  const items: Tree = new Map()
  async function visit(part: string) {
    check()
    const path = join(root, part)
    const stat = await inspect(path)
    const id = identity(stat), stamp = version(stat)
    if (stat.isDirectory()) {
      if (!sizesOnly) items.set(part, { id, stamp, size: 0 })
      for (const name of await readdir(path)) await visit(join(part, validFilename(name)))
    } else {
      const size = Number(stat.size)
      count?.(size)
      if (!sizesOnly) {
        const hash = createHash('sha256')
        const handle = await open(path, noFollow)
        try {
          ensure(version(await handle.stat({ bigint: true })) === stamp)
          for await (const part of handle.createReadStream({ autoClose: false })) {
            check()
            hash.update(part)
          }
        } finally { await handle.close() }
        items.set(part, { id, stamp, size, hash: hash.digest('hex') })
      }
    }
    ensure(version(await details(path)) === stamp)
  }
  await visit('')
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
export async function removeKnown(root: string, items: Map<string, string>, check: () => void, verified?: Tree) {
  for (const [part, id] of [...items].reverse()) {
    const path = join(root, part)
    const parent = identity(await inspect(dirname(path)))
    await anchored(path, parent, check, async at => {
      const stat = await details(at)
      ensure(identity(stat) === id)
      if (verified && stat.isFile()) ensure(verified.get(part)?.stamp === version(stat))
      check()
      if (stat.isDirectory()) await rmdir(at)
      else await unlink(at)
    })
  }
}
