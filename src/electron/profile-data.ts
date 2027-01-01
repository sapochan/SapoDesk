import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { directoryExists, preserveFile } from './legacy-collection'

// O LocalStorage da janela do aplicativo contém a biblioteca de preferências,
// rascunhos e leitura. A sessão oficial usa exclusivamente outra partição.
const personalPaths = ['Local Storage', 'anexos', 'operacoes', 'download-folder.json']

export function profileData(base: string) {
  const root = join(base, 'perfis-preservados')
  const backup = (id: string) => join(root, id)

  async function copyTree(from: string, to: string) {
    const info = await lstat(from).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!info) return
    if (info.isDirectory()) {
      await mkdir(to, { mode: 0o700 })
      for (const name of await readdir(from)) await copyTree(join(from, name), join(to, name))
    } else if (!(await preserveFile(from, to))) {
      throw new Error('Não foi possível verificar os dados pessoais preservados.')
    }
  }

  return {
    async preserve(id: string, data: string) {
      await mkdir(root, { recursive: true, mode: 0o700 })
      await directoryExists(root)
      const target = backup(id)
      const staging = join(root, '.tmp-' + randomUUID())
      await mkdir(staging, { mode: 0o700 })
      try {
        if (await directoryExists(data)) {
          for (const name of personalPaths) await copyTree(join(data, name), join(staging, name))
        }
        if (await directoryExists(target)) await rm(target, { recursive: true })
        await rename(staging, target)
      } finally { await rm(staging, { recursive: true, force: true }) }
    },
    async restore(id: string, data: string, activate: () => void) {
      const source = backup(id)
      await directoryExists(root)
      await mkdir(join(base, 'profiles'), { recursive: true, mode: 0o700 })
      await directoryExists(join(base, 'profiles'))
      if (await directoryExists(source)) {
        if (await directoryExists(data)) throw new Error('O diretório do perfil já existe.')
        await rename(source, data)
      } else if (!(await directoryExists(data))) throw new Error('Dados pessoais preservados indisponíveis.')
      try { activate() }
      catch (error) {
        await rename(data, source)
        throw error
      }
    },
  }
}
