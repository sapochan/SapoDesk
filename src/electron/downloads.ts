import { constants } from 'node:fs'
import { access, lstat, open, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, parse } from 'node:path'
import { extension, mimeByExtension, validFilename } from '../shared/composer'
import { mediaUrl } from './media-origin'
import { compatibleMediaType } from './vichan'
import { noFollow } from './file-tree'

type Dialogs = {
  choose(): Promise<string | undefined>
  saveAs(defaultPath: string): Promise<string | undefined>
}

function safeName(name: unknown, url: URL) {
  const server = validFilename(url.pathname.split('/').at(-1))
  try {
    const original = validFilename(name)
    if (extension(original) === extension(server) && !/^[.]|[\u202a-\u202e\u2066-\u2069]/.test(original)) return original
  } catch { /* Nome ausente ou impróprio. A URL já foi validada. */ }
  return server
}

const invalidFolder = 'Pasta de downloads indisponível. Escolha outra em Configurações → Anexos e mídias.'
async function writable(path: string) {
  try {
    if (!isAbsolute(path) || !(await stat(path)).isDirectory()) throw new Error()
    await access(path, constants.W_OK)
  } catch { throw new Error(invalidFolder) }
}

export function createDownloads(profile: string, system: string, get: (url: URL, signal: AbortSignal) => Promise<Response>,
  dialogs: Dialogs, archived?: (url: string) => { path: string }) {
  const preference = join(profile, 'download-folder.json')
  const pending = new Map<string, Promise<boolean>>()

  // Uma mensagem IPC só escolhe a operação. Apenas o diálogo nativo fornece o destino.
  async function folder(action?: unknown) {
    if (action === 'choose' || action === 'reset') {
      const path = action === 'reset' ? system : await dialogs.choose()
      if (path) {
        await writable(path)
        try { await writeFile(preference, JSON.stringify(path), { mode: 0o600 }) }
        catch { throw new Error('Não foi possível salvar a preferência de downloads.') }
        return path
      }
    }
    try {
      const path: unknown = JSON.parse(await readFile(preference, 'utf8'))
      if (typeof path !== 'string' || !isAbsolute(path)) throw new Error()
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return system
      throw new Error(invalidFolder)
    }
  }

  function original(value: unknown) {
    if (archived && typeof value === 'string' && value.startsWith('chan-file://archive/')) {
      const { path } = archived(value)
      return { url: new URL(value), path }
    }
    const url = mediaUrl(value)
    if (!url.pathname.includes('/src/')) throw new Error('Informe o endereço do arquivo original.')
    return { url, path: undefined }
  }

  const downloadOriginal = async (value: unknown, signal?: AbortSignal) => {
    const { url, path } = original(value)
    const filename = decodeURIComponent(url.pathname.split('/').at(-1)!)
    if (path) {
      try {
        const file = await open(path, noFollow)
        try {
          const info = await file.stat()
          if (!info.isFile() || !info.size || info.size > 64 * 1024 * 1024) throw new Error()
          const bytes = await file.readFile()
          if (bytes.length !== info.size) throw new Error()
          return { bytes, filename }
        } finally { await file.close() }
      } catch { throw new Error('Não foi possível ler o arquivo salvo.') }
    }
    const response = await get(url, AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]))
    const mime = mimeByExtension[extension(filename)]
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (response.status !== 200 || !response.body || !compatibleMediaType(type, mime)) {
      await response.body?.cancel()
      throw new Error(response.status === 428 ? 'O site solicita verificação para este arquivo.' : 'O original não está disponível. Abra o anexo no site e tente novamente.')
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 64 * 1024 * 1024) throw new Error('O arquivo excede 64 MiB.')
        chunks.push(chunk.value)
      }
    } finally { await reader.cancel().catch(() => {}) }
    if (!size) throw new Error('O servidor enviou um arquivo vazio. Tente novamente.')
    const length = response.headers.get('content-length')
    if (length && !response.headers.has('content-encoding') && size !== Number(length)) {
      throw new Error('Download incompleto. Tente novamente.')
    }
    return { bytes: Buffer.concat(chunks), filename }
  }

  async function writeExclusive(path: string, bytes: Buffer) {
    const output = await open(path, 'wx').catch(error => {
      if (error?.code === 'EEXIST') return undefined
      throw new Error('Não foi possível criar o arquivo. Escolha uma pasta com permissão de gravação.')
    })
    if (!output) return false
    try {
      await output.writeFile(bytes)
      await output.sync()
      if ((await output.stat()).size !== bytes.length) throw new Error('Gravação incompleta.')
      await output.close()
    } catch {
      const written = await output.stat().catch(() => undefined)
      const destination = await lstat(path).catch(() => undefined)
      if (written && destination && written.dev === destination.dev && written.ino === destination.ino) {
        await unlink(path).catch(() => {})
      }
      await output.close().catch(() => {})
      throw new Error('Não foi possível concluir a gravação. Verifique o espaço disponível e tente novamente.')
    }
    return true
  }

  async function direct(url: URL, filename: string) {
    const dir = await folder()
    await writable(dir)
    const { bytes } = await downloadOriginal(url.href)
    const { name, ext } = parse(filename)
    for (let i = 0; i < 1000; i++) {
      if (await writeExclusive(join(dir, i ? name + ' (' + i + ')' + ext : filename), bytes)) return true
    }
    throw new Error('Muitos arquivos com este nome. Use Salvar como…')
  }

  async function save(value: unknown, name: unknown, quick?: unknown) {
    const { url } = original(value)
    const filename = safeName(name, url)
    if (quick === true) {
      const active = pending.get(url.href)
      if (active) return active
      const job = direct(url, filename).finally(() => pending.delete(url.href))
      pending.set(url.href, job)
      return job
    }
    const path = await dialogs.saveAs(join(await folder().catch(() => system), filename))
    if (!path) return false
    const { bytes } = await downloadOriginal(url.href)
    if (!await writeExclusive(path, bytes)) throw new Error('Já existe um arquivo nesse destino. Escolha outro nome.')
    return true
  }

  async function saveImage(filename: string, bytes: Buffer) {
    const path = await dialogs.saveAs(join(await folder().catch(() => system), filename))
    if (!path) return false
    if (!await writeExclusive(path, bytes)) throw new Error('Já existe um arquivo nesse destino. Escolha outro nome.')
    return true
  }

  return { downloadOriginal, folder, save, saveImage }
}
