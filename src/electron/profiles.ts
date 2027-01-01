import type { App } from 'electron'
import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export const principalProfile = 'principal'

export function profileFromArgs(args: string[]): string {
  const selections = args.filter(arg => arg === '--profile' || arg.startsWith('--profile='))
  if (!selections.length) return principalProfile
  const id = selections[0].slice('--profile='.length)
  if (selections.length !== 1 || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) {
    throw new Error('Informe um único perfil com --profile=<id>, usando até 40 letras minúsculas, dígitos ou hífens.')
  }
  return id
}

export function startProfile(app: App, args: string[]) {
  const id = profileFromArgs(args)
  const base = app.getPath('userData')
  // O bloqueio pertence à instalação, antes de trocar o caminho do Chromium.
  if (!app.requestSingleInstanceLock()) return
  let data = base
  if (id !== principalProfile) {
    for (const name of ['profiles', 'local-' + id]) {
      data = join(data, name)
      mkdirSync(data, { recursive: true, mode: 0o700 })
      if (!lstatSync(data).isDirectory()) throw new Error('Diretório de perfis inválido.')
    }
    app.setPath('userData', data)
    app.setPath('sessionData', data)
  }
  return { id, base, data }
}
