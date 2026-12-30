import { app, clipboard, ClipboardItem, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename, isAbsolute, join } from 'node:path'
import { constants, createWriteStream, rmSync } from 'node:fs'
import { copyFile, mkdtemp, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { extension, mimeByExtension, validFilename } from '../shared/composer'
import type { EditorInput, EditorOutput, EditorSource, MediaInfo, OutputInfo, Progress, PublishTo, StillInput } from '../shared/editor'
import type { createLocalMedia } from './library'
import type { createDownloads } from './downloads'
import { verifiedExtension } from './file-format'
import { imageName, maxImage } from './image-source'
import { ensure, noFollow, version } from './file-tree'
import { probe, renderMovie, probeStill, thumbnail, videoWindow } from './movie'

const MiB = 1024 ** 2
const stills = ['jpg','jpeg','png','webp','bmp','avif']
const formats = [...stills,'gif','mp4','webm']
type FrameFile = { id:string; path:string; mime:string; size:number }
const frameUrl = (file:FrameFile) => 'chan-file://editor/'+file.id
type Session = {
  images:FrameFile[]
  tab:string; dir:string; path:string; mime:string; source:EditorSource; controller:AbortController
  previewing?:boolean; destination?:string
  stepping?:boolean; timing?:Awaited<ReturnType<typeof videoWindow>>
  result?:{dir:string; path:string; info:OutputInfo; draftId?:string}
}

function tabId(value:unknown) {
  ensure(typeof value==='string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value),'Aba de edição inválida.')
  return value
}

function writePng(bytes:Uint8Array<ArrayBuffer>) {
  return clipboard.write([new ClipboardItem({'image/png':new Blob([bytes],{type:'image/png'})})])
}

async function signature(path:string) {
  const handle = await open(path, noFollow)
  try {
    const bytes = Buffer.alloc(128)
    await handle.read(bytes)
    const ext = verifiedExtension(bytes)
    ensure(ext && formats.includes(ext), 'Escolha uma imagem, GIF, MP4 ou WebM válido.')
    return { ext, animated: ext === 'gif' || (ext === 'webp' && bytes.toString('ascii',12,16) === 'VP8X' && !!(bytes[20] & 2)) }
  } finally { await handle.close() }
}

// Tomar uma cópia privada e estável. O FFmpeg só recebe nomes gerados pelo aplicativo.
async function snapshot(path:string, dest:string, signal:AbortSignal, expected?:string, max=2 ** 31) {
  const input = await open(path, noFollow)
  try {
    const info = await input.stat({bigint:true})
    ensure(info.isFile() && info.size > 0 && info.size <= 2 ** 31, 'Selecione um arquivo regular de até 2 GiB.')
    ensure(Number(info.size) <= max, 'A sequência excede 256 MiB ou uma imagem excede 128 MiB.')
    if (expected) ensure(version(info) === expected)
    const reader = input.createReadStream({end:Number(info.size)-1, autoClose:false})
    try {
      await pipeline(reader,createWriteStream(dest,{flags:'wx',mode:0o600}),{signal})
      ensure(version(info) === version(await input.stat({bigint:true})) && (await stat(dest)).size === Number(info.size))
    } finally { reader.destroy() }
  } finally { await input.close() }
}

export function mediaEditor(parent:()=>BrowserWindow|null, library:ReturnType<typeof createLocalMedia>,
  downloads:ReturnType<typeof createDownloads>, native = {app,dialog}) {
  // O ID de mídia muda ao abrir outro arquivo na mesma aba. Assim, URLs e
  // operações atrasadas da prévia anterior não alcançam o novo arquivo.
  const sessions = new Map<string, Session>()
  const jobs = new Map<string, AbortController>()
  let copying:AbortController | undefined
  const temporary = new Set<string>()
  // A saída do Electron pode interromper promessas disparadas por window.closed.
  native.app.once('will-quit', () => {
    copying?.abort()
    for (const job of jobs.values()) job.abort()
    for (const entry of sessions.values()) entry.controller.abort()
    for (const dir of temporary) {
      try { rmSync(dir,{recursive:true,force:true}) } catch { /* encerramento */ }
    }
  })
  async function removeDirectory(dir:string) {
    await rm(dir,{recursive:true,force:true,maxRetries:2})
    temporary.delete(dir)
  }
  async function run<T>(tab:string,fn:(signal:AbortSignal,progress:Progress)=>Promise<T>) {
    ensure(!jobs.has(tab),'Aguarde o processamento nesta aba.')
    const job = new AbortController()
    jobs.set(tab,job)
    const progress:Progress = (fraction,message) => {
      const win = parent()
      if (!job.signal.aborted && win && !win.isDestroyed()) win.webContents.send('chan:editor-progress',tab,fraction,message)
    }
    try { return await fn(job.signal,progress) }
    catch (error) {
      if (job.signal.aborted) throw Error('Operação cancelada.')
      if ((error as NodeJS.ErrnoException).path) throw Error('Falha de acesso ao arquivo. Confira o espaço e as permissões.')
      throw error
    } finally { jobs.delete(tab) }
  }
  // Até duas codificações nativas. A fila não bloqueia a abertura de mídia,
  // a navegação ou a gravação de um resultado já pronto.
  let encoding = 0
  const waiting = new Set<()=>void>()
  async function encode<T>(signal:AbortSignal, progress:Progress, work:()=>Promise<T>) {
    if (encoding < 2) encoding++
    else {
      progress(0,'Aguardando outra exportação…')
      await new Promise<void>((resolve,reject)=>{
        const next = () => {
          waiting.delete(next)
          signal.removeEventListener('abort',cancel)
          resolve()
        }
        const cancel = () => { waiting.delete(next); reject(signal.reason) }
        signal.throwIfAborted()
        waiting.add(next)
        signal.addEventListener('abort',cancel,{once:true})
      })
    }
    try {
      signal.throwIfAborted()
      return await work()
    } finally {
      const next = waiting.values().next().value
      if (next) next()
      else encoding--
    }
  }
  function session(id:unknown) {
    const entry = typeof id==='string' && sessions.get(id)
    ensure(entry,'Abra o arquivo novamente.')
    return entry
  }
  const forTab = (tab:string) => [...sessions.values()].find(entry=>entry.tab===tab)
  async function discard(entry?:Session) {
    if (!entry) return
    sessions.delete(entry.source.id)
    entry.controller.abort()
    await removeDirectory(entry.dir)
  }
  async function acquire(dir:string, input:StillInput | {kind:'draft'; id:string} | {kind:'post'; url:string} | string,
    signal:AbortSignal, max:number) {
    const id = randomUUID()
    const raw = join(dir,id)
    let name:string
    // Caminhos só vêm do seletor ou do gesto no preload. O renderer aceita bytes ou uma
    // referência da biblioteca cuja raiz e versão ainda estejam válidas.
    if (typeof input === 'string') {
      name = basename(input)
      await snapshot(input,raw,signal,undefined,max)
    } else if (input.kind === 'draft') {
      const file = await library.cached(input.id)
      name = file.info.outgoing ?? file.info.original
      await snapshot(file.path,raw,signal)
    } else if (input.kind === 'library') {
      await library.manager.assertRoot(input.token)
      const file = await library.filePath(input.path)
      ensure(typeof input.version === 'string' && input.version)
      name = basename(file)
      await snapshot(file,raw,signal,input.version,max)
      ensure(input.token === library.manager.current())
    } else if (input.kind === 'post') {
      const received = await downloads.downloadOriginal(input.url,signal)
      name = received.filename
      await writeFile(raw,received.bytes)
    } else {
      ensure(input.kind === 'drop' && input.bytes instanceof ArrayBuffer && input.bytes.byteLength <= 64*MiB,
        'Para arquivos acima de 64 MiB, use Abrir.')
      name = validFilename(input.name)
      await writeFile(raw,new Uint8Array(input.bytes),{signal})
    }
    signal.throwIfAborted()
    const {ext,animated} = await signature(raw)
    const path = raw+'.'+ext
    await rename(raw,path)
    const size = (await stat(path)).size
    if (animated || stills.includes(ext)) ensure(size <= 128*MiB,'Imagem acima de 128 MiB.')
    ensure(size <= max,'A sequência excede 256 MiB.')
    return { id, path, name, size, ext, mime:mimeByExtension[ext], still:stills.includes(ext) && !animated }
  }

  async function selectFiles(inputs:unknown, mode:'pick'|'makeGif'|'sequence'|'add') {
    if (inputs !== undefined) {
      ensure(Array.isArray(inputs) && inputs.length > 0 && inputs.length <= 64 &&
        inputs.every(item => item?.kind === 'drop' || item?.kind === 'library'), 'Escolha até 64 imagens ou um único vídeo ou animação.')
      return inputs as StillInput[]
    }
    const win = parent()
    ensure(win)
    const pictures = mode==='add' || mode==='sequence'
    const selected = await native.dialog.showOpenDialog(win,{
      title: mode==='pick' ? 'Editar mídia' : pictures ? 'Adicionar imagens' : 'Criar GIF',
      filters:[{name:pictures?'Imagens':'Imagens e vídeos',extensions:pictures?stills:formats}],
      properties:mode==='pick'?['openFile']:['openFile','multiSelections']})
    if (selected.canceled) return []
    const paths = selected.filePaths
    ensure(paths.length && paths.length <= (mode==='pick'?1:64),'Selecione até 64 arquivos.')
    return paths.sort((a,b)=>basename(a).localeCompare(basename(b),'pt-BR',{numeric:true}))
  }

  async function acquireImages(dir:string, files:(StillInput|string)[], signal:AbortSignal,
    progress:Progress, previous:FrameFile[], allowMovie:boolean) {
    ensure(files.length + previous.length <= 64, 'Limite de 64 imagens importadas por animação, incluindo o histórico.')
    const batch = []
    let max = 256*MiB - previous.reduce((total,f)=>total+f.size,0)
    for (const file of files) {
      signal.throwIfAborted()
      const single = allowMovie && files.length===1
      if (!single) progress(batch.length/files.length, 'Preparando imagem '+(batch.length+1)+'/'+files.length)
      const item = await acquire(dir,file,signal,single ? 2**31 : Math.min(128*MiB,max))
      ensure(item.still || single,'Escolha várias imagens estáticas ou apenas um vídeo ou animação.')
      max -= item.size
      batch.push({...item,dimensions:item.still ? await probeStill(item.path,signal) : undefined})
    }
    return batch
  }

  async function load(tab:string,input:EditorInput,signal:AbortSignal,progress:Progress,drop?:string[]) {
    ensure(input && typeof input==='object')
    const series = input.kind==='makeGif' || input.kind==='sequence'
    const files = drop ?? (series || input.kind==='pick'
      ? await selectFiles(input.kind==='makeGif' ? input.inputs : undefined,input.kind) : undefined)
    if (files && !files.length) return
    signal.throwIfAborted()
    const dir = await mkdtemp(join(native.app.getPath('temp'),'sapodesk-editor-'))
    temporary.add(dir)
    try {
      const batch = series ? await acquireImages(dir,files!,signal,progress,[],input.kind==='makeGif') : []
      const first = batch[0]
      const file = series ? first : await acquire(dir,input.kind==='pick' ? files![0] : input,signal,2**31)
      const {path,mime,ext} = file
      let {name,size} = file
      let info:MediaInfo
      const images:FrameFile[] = []
      if (series && first.dimensions) {
        const fps = input.fps
        ensure(Number.isFinite(fps) && fps >= 1 && fps <= 50)
        images.push(...batch)
        name = 'sequência.gif'
        size = images.reduce((n,file)=>n+file.size,0)
        info = {width:Math.max(2,first.dimensions.width),height:Math.max(2,first.dimensions.height),
          format:'gif',fps,frames:images.map((_,i)=>i/fps),
          duration:images.length/fps,loop:0,audio:false}
      } else {
        info = !file.still ? await probe(path,signal)
          : {width:0,height:0,fps:0,duration:0,audio:false,format:ext==='jpg'||ext==='webp'?ext:'png'}
      }
      signal.throwIfAborted()
      const id = randomUUID()
      const source = {...info,id,name,size,url:'chan-file://editor/'+id,...(images.length ? {images:images.map(frameUrl)} : {})}
      const old = forTab(tab)
      sessions.set(id,{tab,dir,path,source,mime,images,controller:new AbortController()})
      await discard(old).catch(()=>{})
      return source
    } catch (e) {
      await removeDirectory(dir)
      throw e
    }
  }

  async function addFrames(entry:Session, inputs:unknown, signal:AbortSignal, progress:Progress) {
    ensure(entry.source.frames, 'Abra uma animação antes de inserir imagens.')
    const files = await selectFiles(inputs,'add')
    if (!files.length) return []
    signal.throwIfAborted()
    const dir = await mkdtemp(join(entry.dir,'adicionar-'))
    try {
      const batch = await acquireImages(dir,files,signal,progress,entry.images,false)
      signal.throwIfAborted()
      // Índices estáveis durante desfazer/refazer. Uma falha mantém o histórico.
      entry.images.push(...batch)
      return batch.map(frameUrl)
    } catch (e) {
      await removeDirectory(dir)
      throw e
    }
  }
  async function releaseResult(entry:Session) {
    const previous = entry.result
    entry.result = undefined
    if (previous) await rm(previous.dir,{recursive:true,force:true})
  }
  async function render(entry:Session, request:EditorOutput,signal:AbortSignal,progress:Progress) {
    await releaseResult(entry)
    signal.throwIfAborted()
    const dir = await mkdtemp(join(entry.dir,'saida-'))
    try {
      let info:OutputInfo
      let path:string
      if ('image' in request) {
        const {image,width,height} = request
        ensure(image instanceof ArrayBuffer && image.byteLength <= 128*MiB && [width,height].every(n=>Number.isInteger(n)&&n>0))
        const format = verifiedExtension(Buffer.from(image))
        ensure(format==='png'||format==='jpg'||format==='webp','Formato de imagem inválido.')
        info = {width,height,size:image.byteLength,format,fps:0,duration:0}
        path = join(dir,'imagem.'+format)
        await writeFile(path,new Uint8Array(image))
      } else {
        ensure(['mp4','webm','gif','webp','png'].includes(request.format) && entry.source.duration>0)
        path = join(dir,'edicao.'+request.format)
        const offset = entry.source.images ? 0 : entry.source.frames?.length ?? 0
        const stills = new Map(entry.images.map((image,i)=>[offset+i,image.path]))
        info = await encode(signal,progress,()=>renderMovie(entry.path,path,entry.source,request,progress,signal,stills))
      }
      signal.throwIfAborted()
      ensure(info.size>0 && (await stat(path)).size===info.size && (await signature(path)).ext===info.format,'Saída incompleta.')
      signal.throwIfAborted()
      entry.result = {dir,path,info}
      return info
    } catch(e) {
      entry.destination = undefined
      await rm(dir,{recursive:true,force:true})
      throw e
    }
  }
  async function chooseSave(entry:Session,name:string,signal:AbortSignal) {
    const win = parent()
    ensure(win)
    entry.destination = undefined
    const format = extension(name)
    ensure(['png','jpg','webp','gif','mp4','webm'].includes(format) && !/[\u202a-\u202e\u2066-\u2069]/.test(name))
    const folder = await downloads.folder().catch(()=>native.app.getPath('downloads'))
    signal.throwIfAborted()
    const selected = await native.dialog.showSaveDialog(win,{title:'Salvar cópia',defaultPath:join(folder,name)})
    signal.throwIfAborted()
    if (selected.canceled || !selected.filePath) return false
    ensure(extension(selected.filePath)===format,'Mantenha a extensão .'+format+'.')
    entry.destination = selected.filePath
    return true
  }
  async function publish(entry:Session,to:PublishTo,name:string,signal:AbortSignal) {
    const win = parent()
    ensure(win && entry.result)
    const {path,info} = entry.result
    const destination = entry.destination
    entry.destination = undefined
    ensure(extension(validFilename(name))===info.format && !/[\u202a-\u202e\u2066-\u2069]/.test(name))
    if (to==='disk') {
      ensure(destination && extension(destination)===info.format,'Escolha o destino da cópia novamente.')
      try { await copyFile(path,destination,constants.COPYFILE_EXCL) }
      catch(e) {
        if ((e as NodeJS.ErrnoException).code==='EEXIST') throw Error('Arquivo existente. Escolha outro nome para preservar o original.')
        throw e
      }
      return true
    }
    ensure(info.size <= (to==='draft'?64:128)*MiB,'Arquivo grande demais para este destino. Use Salvar como ou reduza o tamanho.')
    const bytes = await readFile(path,{signal})
    signal.throwIfAborted()
    if (to==='draft') {
      const file = await library.add(name,bytes,{width:info.width,height:info.height})
      if (signal.aborted) {
        await library.discardRejected(file.id)
        signal.throwIfAborted()
      }
      entry.result.draftId = file.id
      return file
    }
    if (to==='clipboard') {
      ensure(!info.duration && info.format==='png','Copie uma imagem estática em PNG.')
      await writePng(new Uint8Array(bytes))
    } else {
      ensure(typeof to?.folder==='string')
      await library.saveImage(to.folder,name,bytes,to.token??library.manager.current())
      if (!win.isDestroyed()) win.webContents.send('chan:files-changed')
    }
    return true
  }
  return {
    async copyImage(url:unknown) {
      ensure(!copying,'Aguarde a cópia atual.')
      const job = copying = new AbortController()
      try {
        const {bytes,filename} = await downloads.downloadOriginal(url,job.signal)
        job.signal.throwIfAborted()
        const mime = mimeByExtension[extension(imageName(filename,bytes))]
        return {bytes,mime}
      } finally { copying = undefined }
    },
    async copyPng(image:unknown) {
      ensure(image instanceof ArrayBuffer && image.byteLength <= maxImage && verifiedExtension(Buffer.from(image))==='png',
        'Use uma imagem PNG de até 64 MiB.')
      await writePng(new Uint8Array(image))
    },
    async open(key:unknown,input:unknown) {
      const tab = tabId(key)
      return run(tab,(signal,progress)=>load(tab,input as EditorInput,signal,progress))
    },
    async openDrop(key:unknown,paths:unknown,gif:unknown) {
      const tab = tabId(key)
      ensure(Array.isArray(paths) && paths.length && paths.length<=64 &&
        paths.every(p=>typeof p==='string' && isAbsolute(p)), 'Solte até 64 arquivos locais.')
      const input:EditorInput = gif===true || paths.length>1 ? {kind:'makeGif',fps:8} : {kind:'pick'}
      return run(tab,(signal,progress)=>load(tab,input,signal,progress,paths))
    },
    async addFrames(id:unknown,inputs?:unknown) {
      const entry = session(id)
      return run(entry.tab,(signal,progress)=>addFrames(entry,inputs,signal,progress))
    },
    async frameImage(id:unknown):Promise<Uint8Array> {
      const entry = session(id)
      return run(entry.tab,async signal=>{
        const result = entry.result
        ensure(result && !result.info.duration && result.info.format==='png' && result.info.size<=64*MiB,
          'Para abrir no editor, use um quadro PNG de até 64 MiB.')
        return readFile(result.path,{signal})
      })
    },
    async chooseSave(id:unknown,name:unknown) {
      const entry = session(id)
      return run(entry.tab,signal=>chooseSave(entry,validFilename(name),signal))
    },
    async render(id:unknown,request:unknown) {
      const entry = session(id)
      return run(entry.tab,(signal,progress)=>render(entry,request as EditorOutput,signal,progress))
    },
    async publish(id:unknown,to:unknown,name:unknown) {
      const entry = session(id)
      return run(entry.tab,signal=>publish(entry,to as PublishTo,validFilename(name),signal))
    },
    async step(id:unknown,time:unknown,direction:unknown) {
      const entry = session(id)
      const {duration,frames} = entry.source
      ensure(!entry.stepping && duration>0 && !frames && typeof time==='number' && Number.isFinite(time) &&
        time>=0 && time<=duration && (direction===1 || direction===-1))
      entry.stepping = true
      try {
        const cache = entry.timing
        if (!cache || time<=cache.times[0]+.000001 || time>=cache.times.at(-1)!-.000001 && !cache.complete)
          entry.timing = await videoWindow(entry.path,time,entry.controller.signal)
        const {times,complete,at} = entry.timing!
        const i = time>=duration && complete ? times.length : at(time)
        ensure(i>=0 && (complete || i+direction<times.length))
        if (i+direction<0) { ensure(times[0]<.00001); return 0 }
        return Math.min(duration,times[i+direction] ?? duration)
      } finally { entry.stepping = false }
    },
    async thumb(id:unknown,time:unknown) {
      const entry = session(id)
      ensure(!entry.previewing && typeof time==='number' && Number.isFinite(time) && time>=0 && time<=entry.source.duration)
      entry.previewing = true
      try {
        const {frames,images} = entry.source
        const image = images && entry.images[Math.max(0,frames!.filter(t=>t<=time+.000001).length-1)]
        const png = image?.mime==='image/png'
        const bytes = image ? await thumbnail(image.path,0,entry.controller.signal,undefined,png)
          : await thumbnail(entry.path,time,entry.controller.signal,frames)
        return (png ? 'data:image/png;base64,' : 'data:image/jpeg;base64,')+bytes.toString('base64')
      }
      finally { entry.previewing = false }
    },
    resolve(id:unknown) {
      for (const entry of sessions.values()) {
        const asset = entry.images.find(image => image.id===id)
        if (asset) return {...asset,source:{size:asset.size}}
      }
      return session(id)
    },
    async cancel(key:unknown) {
      const tab = tabId(key)
      const entry = forTab(tab)
      if (entry) entry.destination = undefined
      jobs.get(tab)?.abort()
    },
    async release(id:unknown,rejectedDraft?:unknown) {
      const entry = typeof id==='string' && sessions.get(id)
      if (!entry || jobs.has(entry.tab)) return
      entry.destination = undefined
      // A aba de origem pode ter sido fechada no intervalo entre publicar e anexar.
      const draftId = entry.result?.draftId
      if (draftId && rejectedDraft===draftId) await library.discardRejected(draftId)
      await releaseResult(entry)
    },
    async close(key:unknown) {
      const tab = tabId(key)
      jobs.get(tab)?.abort()
      await discard(forTab(tab))
    },
    async closeAll() {
      copying?.abort()
      for (const job of jobs.values()) job.abort()
      await Promise.allSettled([...sessions.values()].map(discard))
    },
  }
}
