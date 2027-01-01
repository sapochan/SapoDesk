import type { App } from 'electron'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { principalProfile, profileNameLimit, type LocalProfile, type ProfileList } from '../shared/profiles'

export { principalProfile }
const profileId = /^[a-z0-9][a-z0-9-]{0,39}$/

function hasProfileOption(arg: string) {
  return arg === '--profile' || arg.startsWith('--profile=')
}

export function profileFromArgs(args: string[]): string {
  const selections = args.filter(hasProfileOption)
  if (!selections.length) return principalProfile
  const id = selections[0].slice('--profile='.length)
  if (selections.length !== 1 || !profileId.test(id)) {
    throw new Error('Informe um único perfil com --profile=<id>, usando até 40 letras minúsculas, dígitos ou hífens.')
  }
  return id
}

export function profileRestartArgs(args: string[]) {
  return args.filter(arg => !hasProfileOption(arg))
}

export const devProfileRestartCode = 42

function directory(path: string, create = false) {
  if (create) mkdirSync(path, { recursive: true, mode: 0o700 })
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return false
  if (!info.isDirectory()) throw new Error('Diretório de perfis inválido.')
  return true
}

function profileRegistry(base: string) {
  const root = join(base, 'profiles')
  const file = join(base, 'perfis-locais.json')
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (info && !info.isFile()) throw new Error('Cadastro de perfis inválido.')
  const stored = info ? JSON.parse(readFileSync(file, 'utf8')) : { active: principalProfile, profiles: [] }
  if (!profileId.test(stored?.active) || typeof stored.active !== 'string' || !Array.isArray(stored.profiles)) {
    throw new Error('Cadastro de perfis inválido.')
  }
  if ((stored.retired !== undefined && !Array.isArray(stored.retired))
      || (stored.archived !== undefined && !Array.isArray(stored.archived))) {
    throw new Error('Cadastro de perfis inválido.')
  }
  const retired = new Set<string>(stored.retired ?? [])
  if ([...retired].some(id => typeof id !== 'string' || !profileId.test(id) || id === principalProfile)) {
    throw new Error('Cadastro de perfis inválido.')
  }
  const archived = new Map<string, LocalProfile>()
  for (const entry of stored.archived ?? []) {
    if (!retired.has(entry?.id) || typeof entry.name !== 'string' || !entry.name.trim()
        || entry.name.length > profileNameLimit || archived.has(entry.id)) {
      throw new Error('Cadastro de perfis inválido.')
    }
    archived.set(entry.id, { id: entry.id, name: entry.name })
  }
  const entries = new Map<string, LocalProfile>()
  for (const entry of stored.profiles) {
    if (typeof entry?.id !== 'string' || !profileId.test(entry.id) || entries.has(entry.id) || retired.has(entry.id)
        || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > profileNameLimit) {
      throw new Error('Cadastro de perfis inválido.')
    }
    entries.set(entry.id, { id: entry.id, name: entry.name })
  }
  if (!entries.has(principalProfile)) entries.set(principalProfile, { id: principalProfile, name: 'Principal' })
  if (directory(root)) {
    for (const item of readdirSync(root, { withFileTypes: true })) {
      const removing = item.name.startsWith('.removing-') && item.name.slice('.removing-'.length)
      if (item.isDirectory() && removing && profileId.test(removing) && removing !== principalProfile) {
        const pending = join(root, item.name)
        if (retired.has(removing)) {
          try { rmSync(pending, { recursive: true }) }
          catch (error) { console.error('Limpeza pendente do perfil excluído:', error) }
        } else if (entries.has(removing) && !directory(join(root, 'local-' + removing))) {
          renameSync(pending, join(root, 'local-' + removing))
        }
      }
      const id = item.name.slice('local-'.length)
      if (item.isDirectory() && item.name.startsWith('local-') && profileId.test(id) && !entries.has(id) && !retired.has(id)) {
        entries.set(id, { id, name: id })
      }
    }
  }
  function save(active: string, profiles: LocalProfile[], removed = [...retired], preserved = [...archived.values()]) {
    mkdirSync(base, { recursive: true, mode: 0o700 })
    const temporary = file + '-' + randomUUID()
    try {
      writeFileSync(temporary, JSON.stringify({ active, profiles, retired: removed, archived: preserved }), { mode: 0o600, flag: 'wx', flush: true })
      renameSync(temporary, file)
    } finally {
      rmSync(temporary, { force: true })
    }
  }
  function get(id: unknown) {
    const profile = typeof id === 'string' ? entries.get(id) : undefined
    if (!profile) throw new Error('Perfil indisponível.')
    return profile
  }
  function name(value: unknown, current?: string) {
    const clean = typeof value === 'string' ? value.trim() : ''
    if (!clean || clean.length > profileNameLimit || /[\u0000-\u001f\u007f]/.test(clean)) throw new Error('Nome de perfil inválido.')
    if ([...entries.values(), ...archived.values()].some(entry => entry.id !== current && entry.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('Já existe um perfil com esse nome.')
    }
    return clean
  }
  return { root, entries, archived, retired, active: entries.has(stored.active) ? stored.active as string : principalProfile, save, get, name }
}

export function startProfile(app: App, args: string[]) {
  const explicit = args.some(hasProfileOption) ? profileFromArgs(args) : undefined
  const base = app.getPath('userData')
  // O bloqueio pertence à instalação, antes de trocar o caminho do Chromium.
  if (!app.requestSingleInstanceLock()) return
  const { root, entries, archived, retired, active, save, get, name } = profileRegistry(base)
  const id = explicit ?? active
  if (retired.has(id)) throw new Error('Este identificador pertence a um perfil excluído.')
  if (!entries.has(id)) entries.set(id, { id, name: id })
  const pathFor = (target: string) => target === principalProfile ? base : join(root, 'local-' + target)
  let data = base
  if (id !== principalProfile) {
    directory(root, true)
    data = pathFor(id)
    directory(data, true)
    app.setPath('userData', data)
    app.setPath('sessionData', data)
  }

  const list = (): ProfileList => ({ active: id, profiles: [...entries.values()], archived: [...archived.values()] })
  save(id, list().profiles)
  function put(entry: LocalProfile) {
    const profiles = list().profiles
    save(id, entries.has(entry.id) ? profiles.map(item => item.id === entry.id ? entry : item) : [...profiles, entry])
    entries.set(entry.id, entry)
    return list()
  }
  function removable(target: unknown) {
    const entry = get(target)
    if (entry.id === id || entry.id === principalProfile) throw new Error('O perfil ativo e o Principal são protegidos contra exclusão.')
    return entry
  }
  return {
    id, base, data, list, get, removable, pathFor: (target: unknown) => pathFor(get(target).id),
    create: (value: unknown) => put({ id: randomUUID(), name: name(value) }),
    rename: (target: unknown, value: unknown) => {
      const entry = get(target)
      return put({ id: entry.id, name: name(value, entry.id) })
    },
    remove(target: unknown) {
      const entry = removable(target)
      const path = pathFor(entry.id)
      const pending = join(root, '.removing-' + entry.id)
      const moved = directory(root) && directory(path)
      if (moved) renameSync(path, pending)
      try {
        save(id, list().profiles.filter(item => item.id !== entry.id),
          [...retired, entry.id], [...archived.values(), entry])
      } catch (error) {
        if (moved) renameSync(pending, path)
        throw error
      }
      if (moved) {
        try { rmSync(pending, { recursive: true }) }
        catch (error) { console.error('Limpeza pendente do perfil excluído:', error) }
      }
      retired.add(entry.id)
      archived.set(entry.id, entry)
      entries.delete(entry.id)
      return list()
    },
    preserved(target: unknown) {
      const entry = typeof target === 'string' ? archived.get(target) : undefined
      if (!entry) throw new Error('Perfil preservado indisponível.')
      const pending = join(root, '.removing-' + entry.id)
      if (directory(root) && directory(pending)) rmSync(pending, { recursive: true })
      return { entry, path: pathFor(entry.id) }
    },
    restore(entry: LocalProfile) {
      save(id, [...entries.values(), entry], [...retired].filter(id => id !== entry.id),
        [...archived.values()].filter(item => item.id !== entry.id))
      retired.delete(entry.id)
      archived.delete(entry.id)
      entries.set(entry.id, entry)
    },
    select(target: unknown) {
      save(get(target).id, list().profiles)
    },
  }
}
