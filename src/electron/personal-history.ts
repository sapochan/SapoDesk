import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DeletionTarget, PersonalPost } from '../shared/composer'
import type { LocalProfile } from '../shared/profiles'
import { boardCode, postNumber } from '../shared/site'

export const legacyHistoryKey = 'chan.v2.personal-posts'

export function writePrivate(path: string, data: string) {
  const temporary = path + '-' + randomUUID()
  try {
    writeFileSync(temporary, data, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temporary, path)
  } finally { rmSync(temporary, { force: true }) }
}

export function personalHistory(base: string, active: LocalProfile) {
  const path = join(base, 'meus-posts.json')
  const key = (post: PersonalPost) => JSON.stringify([post.profileId, post.board, post.threadId, post.postId])
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (info && !info.isFile()) throw new Error('Armazenamento de Meus posts inválido.')
  const stored: PersonalPost[] = info ? JSON.parse(readFileSync(path, 'utf8')) : []
  const posts = new Map(stored.map(post => [key(post), post]))

  function commit(next: Map<string, PersonalPost>) {
    if (JSON.stringify([...posts]) === JSON.stringify([...next])) return
    writePrivate(path, JSON.stringify([...next.values()]))
    posts.clear()
    for (const [id, post] of next) posts.set(id, post)
  }

  function importRecords(raw: string | null, origin: LocalProfile) {
    if (raw === null) return
    const values: unknown = JSON.parse(raw)
    if (!Array.isArray(values)) throw new Error('Histórico antigo de Meus posts inválido.')
    const next = new Map(posts)
    for (const value of values) {
      if (!value || typeof value.excerpt !== 'string' || !Number.isFinite(value.date)) {
        throw new Error('Publicação antiga inválida.')
      }
      const post: PersonalPost = {
        board: boardCode(value.board), threadId: postNumber(value.threadId), postId: postNumber(value.postId),
        created: value.created === true, date: value.date, excerpt: value.excerpt,
        scopedPassword: value.scopedPassword === true ? true : undefined,
        deleted: value.deleted === true ? true : undefined,
        attachmentsDeleted: value.attachmentsDeleted === true ? true : undefined,
        profileId: origin.id, profileName: origin.name,
      }
      const id = key(post)
      const previous = next.get(id)
      next.set(id, previous ? {
        ...post, ...previous, deleted: previous.deleted || post.deleted,
        attachmentsDeleted: previous.attachmentsDeleted || post.attachmentsDeleted,
        scopedPassword: previous.scopedPassword || post.scopedPassword,
      } : post)
    }
    commit(next)
  }

  const list = () => [...posts.values()].sort((a, b) => b.date - a.date)
  return {
    list,
    active: async () => list().filter(post => post.profileId === active.id),
    importRecords,
    publish(post: PersonalPost) {
      const record = { ...post, profileId: active.id, profileName: active.name }
      commit(new Map(posts).set(key(record), record))
      return record
    },
    deleted(target: DeletionTarget) {
      const next = new Map(posts)
      for (const [id, post] of posts) {
        if (post.profileId === active.id && post.board === target.board && post.threadId === target.threadId
            && (target.kind === 'thread' || post.postId === target.postId)) {
          next.set(id, { ...post, ...(target.kind === 'attachments' ? { attachmentsDeleted: true } : { deleted: true }) })
        }
      }
      commit(next)
    },
  }
}
