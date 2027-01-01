import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, lstat, mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LocalProfile } from '../shared/profiles'
import { principalProfile } from '../shared/profiles'
import { importArchive } from './archive'
import { readLegacyHistory } from './legacy-history'
import { personalHistory, writePrivate } from './personal-history'

const legacyViteOrigin = 'http://127.0.0.1:5173/'

export async function directoryExists(path: string) {
  const info = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (info && !info.isDirectory()) throw new Error('Diretório antigo inválido.')
  return Boolean(info)
}

async function hash(path: string) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

export async function preserveFile(source: string, destination: string) {
  const before = await lstat(source)
  if (!before.isFile()) throw new Error('Arquivo antigo inválido.')
  try {
    await link(source, destination)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const after = await lstat(destination)
  if (!after.isFile() || before.size !== after.size) return false
  return before.ino === after.ino && before.dev === after.dev || await hash(source) === await hash(destination)
}

export function legacyCollection(base: string, history: ReturnType<typeof personalHistory>, origins: string[]) {
  const passwordRoot = join(base, 'credenciais-de-exclusao')
  const imported = join(base, 'acervo-importado')
  const passwordPath = (id: string) => join(passwordRoot, id)

  async function migrate(profile: LocalProfile, data: string) {
    const marker = join(imported, profile.id + '.json')
    const version = await readFile(marker, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (version === '2') return
    if (!(await directoryExists(data))) return

    const historyOrigins = version === '1' ? [legacyViteOrigin] : [legacyViteOrigin, ...origins]
    for (const records of await readLegacyHistory(data, historyOrigins)) history.importRecords(records, profile)
    if (version === '1') {
      // O acervo e as credenciais já foram importados. Só faltava esta origem.
      writePrivate(marker, '2')
      return
    }
    await mkdir(imported, { recursive: true, mode: 0o700 })
    if (profile.id !== principalProfile) {
      const backup = join(imported, profile.id)
      await importArchive(data, base, backup, preserveFile)

      const oldConfig = join(data, 'pasta-midia.json')
      const configured = await lstat(oldConfig).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })
      if (configured) {
        await mkdir(backup, { recursive: true, mode: 0o700 })
        if (!(await preserveFile(oldConfig, join(backup, 'pasta-midia.json')))) throw new Error('Configuração de biblioteca divergente.')
        await preserveFile(oldConfig, join(base, 'pasta-midia.json'))
      }
    }

    const destination = passwordPath(profile.id)
    await mkdir(destination, { recursive: true, mode: 0o700 })
    const scoped = join(data, 'senhas-exclusao')
    if (await directoryExists(scoped)) {
      const saved = join(destination, 'senhas-exclusao')
      await mkdir(saved, { mode: 0o700, recursive: true })
      for (const name of await readdir(scoped)) {
        if (!(await preserveFile(join(scoped, name), join(saved, name)))) throw new Error('Credenciais antigas divergentes.')
      }
    }
    const legacy = join(data, 'senha-exclusao.bin')
    const hasLegacy = await lstat(legacy).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (hasLegacy && !(await preserveFile(legacy, join(destination, 'senha-exclusao.bin')))) {
      throw new Error('Credencial antiga divergente.')
    }
    writePrivate(marker, '2')
  }

  return { migrate, passwordPath }
}
