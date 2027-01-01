import { app, safeStorage } from 'electron'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DeletionPasswordSettings, PersonalPost } from '../shared/composer'
import { boardCode, postNumber } from '../shared/site'

export function configureDeletionPasswordStorage() {
  const desktops = process.env.XDG_CURRENT_DESKTOP?.toLowerCase().split(':')
  if (process.platform === 'linux' && desktops?.includes('hyprland') && !app.commandLine.hasSwitch('password-store')) {
    // A seleção automática do Chromium no Hyprland pode cair em basic_text
    // mesmo com Secret Service disponível.
    app.commandLine.appendSwitch('password-store', 'gnome-libsecret')
  }
}

export function deletionPasswords(sharedPath: string) {
  const legacy = join(sharedPath, 'senha-exclusao.bin')
  const directory = join(sharedPath, 'senhas-exclusao')
  const preference = join(sharedPath, 'senha-padrao.bin')
  const sessionPasswords = new Map<string, string>()
  let sessionDefault = ''
  function available() {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (process.platform !== 'linux') return true
    const backend = safeStorage.getSelectedStorageBackend()
    return backend !== 'basic_text' && backend !== 'unknown'
  }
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
  function settings(): DeletionPasswordSettings {
    const secure = available()
    return { secure, defaultPassword: sessionDefault ? 'session' : secure && read(preference) ? 'saved' : 'none' }
  }
  return {
    settings,
    defaultPassword: () => sessionDefault || read(preference),
    setDefault(value: unknown) {
      if (typeof value !== 'string' || value.length > 18 || /[\r\n\0]/.test(value)) {
        throw new Error('Informe uma senha de exclusão de até 18 caracteres.')
      }
      if (!value) {
        rmSync(preference, { force: true })
        sessionDefault = ''
      } else if (available()) {
        try {
          mkdirSync(sharedPath, { recursive: true, mode: 0o700 })
          write(preference, safeStorage.encryptString(value))
          sessionDefault = ''
        } catch { sessionDefault = value }
      } else {
        sessionDefault = value
      }
      return settings()
    },
    passwordFor(post: PersonalPost) {
      const path = pathFor(post)
      return sessionPasswords.get(path) || read(path) || (post.scopedPassword ? '' : read(legacy))
    },
    save(post: PersonalPost, password: string) {
      if (!password || password.length > 18) return false
      const path = pathFor(post)
      // Sem chaveiro, a senha do post confirmado só dura nesta sessão.
      sessionPasswords.set(path, password)
      if (!available()) return false
      try {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        write(path, safeStorage.encryptString(password))
        sessionPasswords.delete(path)
      } catch { return false }
      return true
    },
  }
}
