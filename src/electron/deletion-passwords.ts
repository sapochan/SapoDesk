import { safeStorage } from 'electron'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PersonalPost } from '../shared/composer'
import { boardCode, postNumber } from '../shared/site'

export function deletionPasswords(dataPath: string, sharedPath = dataPath) {
  const legacy = join(sharedPath, 'senha-exclusao.bin')
  const directory = join(sharedPath, 'senhas-exclusao')
  const recent = join(directory, 'recente.bin')
  const sessionPasswords = new Map<string, string>()
  const available = () => safeStorage.isEncryptionAvailable()
    && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  const pathFor = (post: Pick<PersonalPost, 'board' | 'postId'>) =>
    join(directory, Buffer.from(boardCode(post.board)).toString('hex') + '-' + postNumber(post.postId) + '.bin')
  function read(path: string) {
    try { return available() ? safeStorage.decryptString(readFileSync(path)) : '' } catch { return '' }
  }
  function write(path: string, encrypted: Buffer) {
    const temporary = path + '.' + crypto.randomUUID()
    try {
      writeFileSync(temporary, encrypted, { flag: 'wx', mode: 0o600 })
      renameSync(temporary, path)
    } finally { rmSync(temporary, { force: true }) }
  }
  return {
    available,
    reusable: () => read(recent) || read(legacy),
    passwordFor(post: PersonalPost) {
      const path = pathFor(post)
      return sessionPasswords.get(path) || read(path) || (post.scopedPassword ? '' : read(legacy))
    },
    save(post: PersonalPost, password: string, reuse: boolean) {
      if (!password || password.length > 18) return false
      const path = pathFor(post)
      // Sem chaveiro, a senha do post confirmado só dura nesta sessão.
      sessionPasswords.set(path, password)
      if (!available()) return false
      let encrypted: Buffer
      try {
        encrypted = safeStorage.encryptString(password)
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        write(path, encrypted)
        sessionPasswords.delete(path)
      } catch { return false }
      if (reuse) {
        try { write(recent, encrypted) } catch { /* A senha do post já foi guardada. */ }
      }
      return true
    },
    forget() {
      sessionPasswords.clear()
      rmSync(legacy, { force: true })
      rmSync(directory, { recursive: true, force: true })
      if (sharedPath !== dataPath) {
        rmSync(join(dataPath, 'senha-exclusao.bin'), { force: true })
        rmSync(join(dataPath, 'senhas-exclusao'), { recursive: true, force: true })
      }
    },
  }
}
