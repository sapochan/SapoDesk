import { copyFile, link, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MediaInfo, Movie, Progress } from '../shared/editor'
import { inputs, run } from './movie-process'
import { animationTimes, range } from './movie-filters'

type Stills = ReadonlyMap<number,string>

export async function probeStill(path:string, signal:AbortSignal) {
  const bytes = await run('ffprobe', [...inputs,'-max_pixels','32000000','-select_streams','v:0','-read_intervals','%+#1',
    '-show_entries','stream=width,height:stream_side_data=rotation:frame_side_data=rotation','-of','json',path],signal)
  const data = JSON.parse(bytes.toString())
  const stream = data.streams?.[0]
  const rotation = [...stream?.side_data_list ?? [], ...data.frames?.[0]?.side_data_list ?? []]
    .find(side=>side.rotation)?.rotation ?? 0
  const width = range(stream?.width,1,8192), height = range(stream?.height,1,8192)
  range(width*height,1,32_000_000)
  return rotation%180 ? {width:height,height:width} : {width,height}
}

// Na entrada, os índices identificam cópias estáveis da sessão. A saída tem seu
// próprio relógio, usado também pelos recortes e elementos temporizados.
export function framePlan(source:MediaInfo, movie:Movie, stills:Stills) {
  const {order,fit} = movie
  if (fit!==undefined && !['contain','cover','stretch'].includes(fit)) throw Error('Ajuste de imagem inválido.')
  if (order===undefined && !stills.has(0)) return {info:source}
  if (!source.frames || order!==undefined && !Array.isArray(order)) throw Error('Sequência inválida.')
  const count = source.frames.length
  const frames = order ?? source.frames.map((time,index)=>({index, ms:((source.frames![index+1] ?? source.duration)-time)*1000}))
  range(frames.length,1,20_000)
  let elapsed = 0
  const times = Array.from(frames,({index,ms})=>{
    if (!Number.isSafeInteger(index) || index<0 || index>=count && !stills.has(index)) throw Error('Quadro fora da sequência.')
    const start = elapsed/1000
    elapsed += range(ms,1,655350)
    return start
  })
  const duration = range(elapsed/1000,.001,86400)
  const info = {...source,duration,frames:times,fps:frames.length/duration}
  const direct = !stills.has(0) && frames.every((frame,i)=>frame.index===i) && frames.length===count
  return {info, indices:direct ? undefined : frames.map(frame=>frame.index),
    clock:"settb=AVTB,setpts='"+animationTimes(frames.map(frame=>frame.ms/1000))+"',"}
}

// Trabalhar com PNG temporário preserva alfa e cor até o formato de saída.
// Uma passagem pela animação e um arquivo por imagem distinta. Os quadros
// duplicados usam links locais sempre que o sistema de arquivos permitir.
export async function prepareSequence(dir:string, path:string, source:MediaInfo, indices:number[],
  stills:Stills, fit:Movie['fit'], fps:number, signal:AbortSignal, progress:Progress) {
  const {width:w,height:h} = source
  const used = new Set(indices)
  const originals = [...used].filter(i=>!stills.has(i)).sort((a,b)=>a-b)
  if (used.size*w*h > 320_000_000) throw Error('Sequência muito grande para reordenar. Reduza as dimensões das fontes ou o número de quadros.')
  const files = new Map<number,string>()
  if (originals.length) {
    // Extrair somente os quadros usados, sem manter o vídeo decodificado na RAM.
    const spans:{first:number;last:number}[] = []
    for (const index of originals) {
      const span = spans.at(-1)
      if (span && span.last+1===index) span.last++
      else spans.push({first:index,last:index})
    }
    const select = "select='"+spans.map(s=>'between(n,'+s.first+','+s.last+')').join('+')+"'"
    const filter = select.length < 24000 ? ['-vf',select] : ['-/vf','quadros.txt']
    if (select.length >= 24000) await writeFile(join(dir,'quadros.txt'),select)
    await run('ffmpeg',[...inputs,'-i',path,...filter,'-fps_mode','passthrough','-frames:v',String(originals.length),
      '-pix_fmt','rgba','-compression_level','1','-start_number','0','base%d.png'],signal,
      p=>progress(.25*p,'Preparando quadros'),source.duration,dir)
    originals.forEach((index,i)=>files.set(index,join(dir,'base'+i+'.png')))
  }
  const adjust = fit==='cover' ? ':force_original_aspect_ratio=increase,crop='+w+':'+h
    : fit==='stretch' ? '' : ':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=black@0'
  for (const index of used) {
    const still = stills.get(index)
    if (!still) continue
    progress(.3*files.size/used.size,'Ajustando imagens')
    const dest = join(dir,'imagem'+index+'.png')
    await run('ffmpeg',[...inputs,'-i',still,'-frames:v','1','-vf','format=rgba,scale='+w+':'+h+adjust+',setsar=1',
      '-compression_level','1',dest],signal)
    files.set(index,dest)
  }
  let pixels = used.size*w*h
  for (const [position,index] of indices.entries()) {
    signal.throwIfAborted()
    const from = files.get(index)!
    const to = join(dir,'ordem'+position+'.png')
    try { await link(from,to) }
    catch (e) {
      if (!['EPERM','ENOTSUP','EMLINK'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      pixels += w*h
      range(pixels,1,640_000_000)
      await copyFile(from,to)
    }
  }
  return ['-protocol_whitelist','file','-f','image2','-framerate',String(fps),'-threads','2','-i','ordem%d.png']
}
