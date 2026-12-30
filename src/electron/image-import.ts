import { clipboard, ClipboardItem, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'
import { boardCode, postNumber } from '../shared/site'
import { mimeByExtension, extension, type DraftFile, type PostingTarget } from '../shared/composer'
import { formatBytes } from '../shared/files'
import { transferredLinks, type AdvancedSearch, type Destination, type ImageAction, type PanelCommand, type Source, type Transfer } from '../shared/internet'
import type { createLocalMedia } from './library'
import type { createDownloads } from './downloads'
import { noFollow } from './file-tree'
import { createImageSearch } from './image-search'
import { fetchImage, imageName, imageSource, maxImage, webUrl } from './image-source'

// O bitmap do sistema tem só um quadro. O Electron expõe o MIME nativo
// do Linux por este identificador, inclusive para colar de volta o arquivo.
const clipboardFormat = (mime: string) => 'electron application/osclipboard;format="' + mime + '"'
const animationTypes = ['image/gif', 'image/webp']
async function copyOriginal(bytes: Buffer, mime: string) {
  if (!animationTypes.includes(mime)) throw Error('Formato recebido diferente do anunciado. Salve o arquivo para conferir.')
  const type = clipboardFormat(mime)
  await clipboard.write([new ClipboardItem({[type]: new Blob([Uint8Array.from(bytes)], {type:mime})})])
  if (!await clipboard.has(type)) throw Error('O sistema não aceitou este formato. Use Salvar como ou copie o endereço.')
}

async function clipboardImage(): Promise<Source[]> {
  for (const item of await clipboard.read()) {
    const animated = animationTypes.flatMap(mime=>[mime,clipboardFormat(mime)]).find(t=>item.types.includes(t))
    const type = animated ?? item.types.find(value => /^image\/(jpeg|avif|png|bmp)$/.test(value))
    if (!animated) {
      const html = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : ''
      const links = transferredLinks(html, await clipboard.readText(), true)
      if (links.length) return links
    }
    if (type) {
      const blob = await item.getType(type)
      if (blob instanceof Blob && blob.size <= maxImage) return [{ name: 'imagem', bytes: await blob.arrayBuffer() }]
    }
  }
  throw Error('Copie uma imagem ou uma URL direta.')
}

function destination(input: unknown, current: string): Destination {
  if (!input || typeof input !== 'object') throw Error('Destino inválido.')
  const { target, folder, token, version } = input as Destination
  if (folder !== undefined && typeof folder !== 'string' || token !== undefined && token !== current) throw Error('Atualize a pasta de destino.')
  if (!target && folder === undefined) throw Error('Escolha o rascunho ou a pasta.')
  return { folder, token: current, version, target: target && { board: boardCode(target.board),
    threadId: target.threadId === undefined ? undefined : postNumber(target.threadId) } }
}

export function imageImports(renderer: string, parent: () => BrowserWindow | null,
  library: ReturnType<typeof createLocalMedia>, downloads: ReturnType<typeof createDownloads>) {
  let active: AbortController | undefined
  let pending: { id: string; finish: (reason?: string) => void } | undefined
  let preview: { url: string; bytes: Buffer; mime: string } | undefined
  const cancel = () => active?.abort()
  const search = createImageSearch(renderer, (dest, sources, action, win) => {
    return run(dest, sources, action, win).catch(err => {
      report({message: err.message, error:true}, win)
      return false
    })
  }, cancel, parent)
  function report(value: Transfer, win?: BrowserWindow) {
    parent()?.webContents.send('chan:image-progress', value)
    if (win && win === search.window()) search.status(value)
  }

  // A decodificação fica no Chromium em sandbox. Só o identificador aleatório
  // atravessa o IPC. O buffer é descartado assim que a prévia termina.
  async function dimensions(bytes: Buffer, filename: string) {
    const contents = parent()?.webContents
    if (contents?.getURL() !== renderer) throw Error('Janela do aplicativo indisponível.')
    const url = 'chan-file://import/' + randomUUID()
    preview = { url, bytes, mime: mimeByExtension[extension(filename)] }
    try {
      const size = await contents.executeJavaScript('(' + String(async (src: string) => {
        const image = new Image()
        const timer = setTimeout(() => image.removeAttribute('src'), 12000)
        try {
          image.src = src
          await image.decode()
          return { width: image.naturalWidth, height: image.naturalHeight }
        } finally { clearTimeout(timer); image.removeAttribute('src') }
      }) + ')(' + JSON.stringify(url) + ')')
      if (!size?.width || !size?.height) throw Error()
      return size as Electron.Size
    } catch { throw Error('Imagem corrompida ou não suportada.') }
    finally { preview = undefined }
  }

  function attach(target: PostingTarget, file: DraftFile) {
    return new Promise<string | undefined>(resolve => {
      const timer = setTimeout(() => finish('O rascunho não confirmou a importação.'), 10000)
      function finish(reason?: string) { clearTimeout(timer); pending = undefined; resolve(reason) }
      pending = { id: file.id, finish }
      parent()?.webContents.send('chan:image-attachment', target, file)
    })
  }

  async function save(dest: Destination, filename: string, bytes: Buffer) {
    if (!(await library.status()).configured) {
      const name = await library.chooseLibrary()
      if (!name) return
      parent()?.webContents.send('chan:image-library', name)
      dest.token = library.manager.current()
      search.configure(dest.token)
    }
    const saved = await library.saveImage(dest.folder ?? '', filename, bytes, dest.token!, dest.version)
    dest.version = undefined
    return saved
  }

  async function receive(source: Source, signal: AbortSignal, progress: (size: number, total?: number) => void) {
    if (typeof source === 'string') {
      const candidate = imageSource(source)
      if (!candidate.url) throw Error('Informe uma URL pública de imagem.')
      if (candidate.url.startsWith('data:')) return { name: 'miniatura-' + Date.now(), thumbnail: true, bytes: Buffer.from(candidate.url.split(',')[1], 'base64') }
      const result = await fetchImage(candidate.url, signal, progress)
      if (candidate.thumbnail || result.thumbnail) { result.name = 'miniatura-' + Date.now(); result.thumbnail = true }
      return result
    }
    if (!(source?.bytes instanceof ArrayBuffer) || typeof source.name !== 'string' || source.bytes.byteLength > maxImage) {
      throw Error('Imagem inválida ou maior que 64 MiB.')
    }
    return { name: source.name, thumbnail: false, bytes: Buffer.from(source.bytes) }
  }

  async function run(dest: Destination, sources: Source[], action: ImageAction | 'copy', win?: BrowserWindow) {
    if (active) {
      if (win) search.status({ message: 'Aguarde o download atual.' })
      else throw Error('Aguarde o download atual.')
      return
    }
    if (!Array.isArray(sources) || !sources.length || sources.length > 24) throw Error('Selecione até 24 imagens.')
    const job = active = new AbortController()
    const failures: string[] = []
    let summary = '', count = 0, attached = 0
    try {
      for (const [index, source] of sources.entries()) {
        if (job.signal.aborted) break
        const message = 'Importando ' + (index + 1) + '/' + sources.length
        const progress = (received: number, total?: number) => report({ message, received, total, active: true }, win)
        progress(0)
        const signal = AbortSignal.any([job.signal, AbortSignal.timeout(60000)])
        try {
          const { bytes, name, thumbnail } = await receive(source, signal, progress)
          signal.throwIfAborted()
          const filename = imageName(name, bytes)
          const size = await dimensions(bytes, filename)
          signal.throwIfAborted()
          const details = filename + ' · ' + size.width + '×' + size.height + ' · ' + formatBytes(bytes.length)
          const owner = win && !win.isDestroyed() ? win : parent()
          if (action === 'copy') {
            await copyOriginal(bytes, mimeByExtension[extension(filename)])
            summary = 'Imagem copiada · ' + details
            count++
            continue
          }
          if (thumbnail && (action === 'attach' || action === 'continue')) {
            if (!owner || (await dialog.showMessageBox(owner, {type:'question', message:'Só há uma miniatura. Anexá-la mesmo assim?',
              detail:details, buttons:['Anexar miniatura','Cancelar'], defaultId:1, cancelId:1})).response !== 0) continue
          }
          function edit(adjustment?: 'board' | 'convert') {
            parent()?.webContents.send('chan:editor-request', { ...dest, adjustment,
              input: {kind:'drop', name:filename, bytes:Uint8Array.from(bytes).buffer} })
          }
          if (action === 'edit') {
            edit()
            summary = 'Abrindo no editor · ' + details
            count++
            continue
          }
          if (action === 'saveAs') {
            if (!await downloads.saveImage(filename, bytes)) break
          } else if (action === 'save') {
            if (!await save(dest, filename, bytes)) break
          } else {
            if (!dest.target) throw Error('Escolha o rascunho.')
            const file = await library.add(filename, bytes, size)
            if (job.signal.aborted) {
              await library.discardRejected(file.id)
              break
            }
            const reason = await attach(dest.target, file)
            if (reason) {
              if (job.signal.aborted) break
              if (!owner) break
              const full = reason.startsWith('Limite de anexos')
              const buttons = ['Salvar na /b/ folder', 'Abrir no editor']
              if (!full) buttons.push('Ajustar ao limite da board', 'Converter para formato compatível')
              buttons.push('Cancelar')
              const {response} = await dialog.showMessageBox(owner, { type: 'warning', message: reason, detail: details,
                buttons, cancelId: buttons.length - 1, defaultId: buttons.length - 1 })
              if (response === buttons.length - 1 || job.signal.aborted) break
              if (response !== 0) {
                edit(response === 2 ? 'board' : response === 3 ? 'convert' : undefined)
                summary = 'Abrindo no editor · ' + details
                if (win && !win.isDestroyed()) win.close()
                break
              }
              if (!await save(dest, filename, bytes)) break
              summary = 'Salvo na /b/ folder · ' + details
              count++
              continue
            }
            attached++
          }
          count++
          summary = (action.startsWith('save') ? 'Salvo · ' : 'Anexado · ') + details
        } catch (err) {
          if (job.signal.aborted) break
          failures.push(signal.aborted ? 'Tempo de download esgotado.' : err instanceof Error ? err.message : 'Falha ao importar.')
        }
      }
      const prefix = sources.length > 1 ? count + ' de ' + sources.length + ' importadas. ' : ''
      report({ message: prefix + (job.signal.aborted ? 'Download cancelado.' : failures[0] || summary || 'Importação cancelada.'),
        error: !!failures.length }, win)
      if (win && (action === 'edit' || action === 'attach' && attached === sources.length) && !job.signal.aborted && !failures.length && !win.isDestroyed()) {
        win.close()
        parent()?.focus()
      }
      return attached === sources.length
    } finally { active = undefined }
  }

  return {
    preview(url: string) {
      if (url.startsWith('chan-file://import/thumb/')) return search.preview(url)
      if (preview?.url === url) return new Response(new Uint8Array(preview.bytes), {
        headers: { 'Content-Type': preview.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      })
    },
    close() { cancel(); pending?.finish('Janela fechada.'); search.close() },
    async panel(id: unknown, input: unknown) {
      const command = input as PanelCommand
      return search.command(id as string, command, command.action === 'search'
        ? destination(command.destination, library.manager.current()) : undefined)
    },
    async copy(url: unknown, address: unknown) {
      if (typeof url !== 'string') throw Error('Imagem inválida.')
      if (address) {
        const direct = webUrl(url)
        if (!direct) throw Error('Endereço indisponível.')
        await clipboard.writeText(direct.href)
        return
      }
      if (active) throw Error('Aguarde o download atual.')
      const job = active = new AbortController()
      try {
        const {bytes, name} = await receive(url, AbortSignal.any([job.signal, AbortSignal.timeout(60000)]),
          (received,total) => report({message:'Copiando imagem…',active:true,received,total}))
        const filename = imageName(name,bytes)
        const mime = mimeByExtension[extension(filename)]
        if (animationTypes.includes(mime)) {
          await dimensions(bytes, filename)
          job.signal.throwIfAborted()
          await copyOriginal(bytes, mime)
          return
        }
        return {bytes, mime}
      } finally { active = undefined; report({message:''}) }
    },
    async search(input: unknown, initial: unknown) {
      if (active && search.window()) return search.window()?.focus()
      search.open(destination(input, library.manager.current()), initial as AdvancedSearch | undefined)
    },
    async start(input: unknown, sources: unknown, action: unknown) {
      const dest = destination(input, library.manager.current())
      if (action !== undefined && (typeof action !== 'string' || !['attach','continue','save','saveAs','edit'].includes(action))) throw Error('Ação inválida.')
      return run(dest, sources === 'clipboard' ? await clipboardImage() : sources as Source[],
        action as ImageAction | undefined ?? (dest.target ? 'continue' : 'save'))
    },
    async cancel() { cancel() },
    async confirm(id: unknown, reason: unknown) {
      if (!pending || pending.id !== id) return
      pending.finish(typeof reason === 'string' ? reason : undefined)
      if (typeof reason === 'string') await library.discardRejected(id)
    },
    async saveDraft(id: unknown) {
      if (active) throw Error('Aguarde o download atual.')
      const dest = destination({ folder: '' }, library.manager.current())
      const { info, path } = await library.cached(id)
      const file = await open(path, noFollow)
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.size !== info.size || stat.size > maxImage) throw Error('Anexo inválido.')
        const bytes = await file.readFile()
        const name = imageName(info.original, bytes)
        const saved = await save(dest, name, bytes)
        if (saved) report({ message: 'Salvo na /b/ folder · ' + saved })
        return saved ?? ''
      } finally { await file.close() }
    },
  }
}
