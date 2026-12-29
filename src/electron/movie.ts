import { existsSync } from 'node:fs'
import { mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { MediaInfo, Movie, MovieRequest, OutputInfo, Progress } from '../shared/editor'
import { overlayFilters, palette, range, timeline, validate } from './movie-filters'
import { inputs, probe, run } from './movie-process'
import { framePlan, prepareSequence, probeStill } from './movie-sequence'
export { probe, thumbnail } from './movie-process'
export { probeStill }

export async function sequence(paths: string[], output: string, fps: number, progress: Progress, signal: AbortSignal) {
  range(fps, 1, 50)
  range(paths.length, 1, 64)
  const first = await probeStill(paths[0],signal)
  const size = {width:Math.max(2,first.width),height:Math.max(2,first.height)}
  const duration = paths.length/fps
  const info:MediaInfo = {...size,duration,format:'gif',audio:false,frames:paths.map((_,i)=>i/fps),fps}
  await renderMovie(paths[0],output,info,{format:'gif',quality:100,movie:{
    ...size,crop:{x:0,y:0,...size},start:0,end:duration,remove:[],rotate:0,flipX:false,flipY:false,
    overlays:[],speed:1,volume:0,fps:0,reverse:false,bounce:false,loop:0,colors:256,optimize:false,copy:false,
  }},progress,signal,new Map(paths.entries()))
}

// Ler os PTS de uma janela limitada de pacotes, sem decodificar o vídeo.
// O seek pode cair em um quadro-chave anterior e os B-frames chegam fora de ordem.
export async function videoWindow(path:string,time:number,signal:AbortSignal) {
  const data = await run('ffprobe',[...inputs,'-select_streams','v:0','-read_intervals',Math.max(0,time-.5)+'%+#2048',
    '-show_entries','packet=pts_time:format=start_time','-of','json',path],signal)
  const {packets=[],format} = JSON.parse(data.toString())
  const offset = Number(format?.start_time) || 0
  const pts = new Set<number>()
  for (const packet of packets) {
    const value = Number(packet.pts_time)-offset
    if (Number.isFinite(value) && value>=0) pts.add(value)
  }
  const times = Array.from(pts).sort((a,b)=>a-b)
  const complete = packets.length<2048
  if (!complete) times.splice(-16)
  function at(position:number) {
    const next = times.findIndex(t=>t>position+.000001)
    return (next<0 ? times.length : next)-1
  }
  return {times,complete,at}
}

// FFmpeg busca o primeiro quadro a partir de -ss. Localizar o início do quadro
// ainda visível mesmo quando há durações diferentes entre dois quadros.
async function displayedTime(path:string,time:number,signal:AbortSignal) {
  if (!time) return 0
  const {times,complete,at} = await videoWindow(path,time,signal)
  const current = times[at(time)]
  if (current===undefined || !complete && time>times.at(-1)!)
    throw Error('Não foi possível localizar o quadro com precisão. Tente outro instante.')
  return Math.max(0,current-.000002)
}

async function canCopy(path: string, info: MediaInfo, req: MovieRequest, signal: AbortSignal) {
  const { movie:m, format, limit } = req
  if (!m.copy || limit || format !== info.format || (format !== 'mp4' && format !== 'webm') ||
    m.remove.length || m.speed !== 1 || m.fps || m.overlays.length || m.rotate || m.flipX || m.flipY ||
    m.volume !== 1 && m.volume !== 0 || m.width !== info.width || m.height !== info.height ||
    m.crop.width !== info.width || m.crop.height !== info.height) return false
  // Seeking with stream copy lands on a preceding keyframe. Only accept exact
  // boundaries and verify muxed duration below, otherwise re-encode.
  for (const time of [m.start, m.end]) {
    if (time === 0 || time === info.duration) continue
    const frame = await run('ffprobe', [...inputs, '-select_streams', 'v:0', '-read_intervals', time + '%+#1',
      '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', path], signal)
    const [timestamp, flags] = frame.toString().split(',')
    if (!flags?.includes('K') || Math.abs(Number(timestamp) - time) > .00001) return false
  }
  return true
}

function audioFilter(m: Movie, select: string) {
  let speed = m.speed
  const filters = ['asetpts=PTS-STARTPTS']
  // Cut in short sample blocks instead of codec packets (typically 20–40 ms).
  if (select) filters.push('asetnsamples=n=64:p=0,a' + select + 'asetpts=N/SR/TB')
  if (speed < .5) { filters.push('atempo=0.5'); speed *= 2 }
  if (speed > 2) { filters.push('atempo=2'); speed /= 2 }
  if (speed !== 1) filters.push('atempo=' + speed)
  if (m.volume !== 1) filters.push('volume=' + m.volume)
  return filters.join(',')
}

// WebP muxers infer the last delay from earlier frames even on VFR sources.
// libwebp produces complete frames. The muxer defaults to blending, making a
// transparent pixel retain the previous frame's color. Mark those frames as
// replacements and fix the last delay in our own generated RIFF file.
async function finishWebp(path: string, seconds: number, width: number, height: number, signal: AbortSignal) {
  const file = await open(path, 'r+')
  try {
    const size = (await file.stat()).size
    const head = Buffer.alloc(24)
    const replace = Buffer.from([2])
    let last = 0
    for (let at = 12; at + 8 <= size;) {
      signal.throwIfAborted()
      await file.read(head, 0, head.length, at)
      const length = head.readUInt32LE(4)
      if (head.toString('ascii', 0, 4) === 'ANMF' && length >= 16 && at + length + 8 <= size) {
        last = at
        if (head[23] === 0 && head.readUIntLE(14, 3) + 1 === width && head.readUIntLE(17, 3) + 1 === height) {
          await file.write(replace, 0, 1, at + 23)
        }
      }
      at += 8 + length + (length % 2)
    }
    if (last) {
      const delay = Buffer.alloc(3)
      delay.writeUIntLE(Math.min(0xffffff, Math.max(10, Math.round(seconds * 1000))), 0, 3)
      await file.write(delay, 0, 3, last + 20)
    }
  } finally { await file.close() }
}

// O GIF gerado usa quadros completos e paleta com cor transparente. Se o
// FFmpeg mantiver um quadro opaco, o seguinte não conseguirá apagar pixels.
// Percorrer apenas os blocos, sem interpretar bytes comprimidos como controles.
async function finishGif(path:string, signal:AbortSignal) {
  const file = await open(path,'r+')
  try {
    const size = (await file.stat()).size
    const page = Buffer.alloc(65536)
    let origin = 0, end = 0
    const table = (flags:number) => (flags & 128) ? 3 << (1+(flags & 7)) : 0
    let at = 0, block = false
    while (at < size) {
      if (at+13 > end) {
        signal.throwIfAborted()
        origin = at
        end = at+(await file.read(page,0,page.length,at)).bytesRead
      }
      const i = at-origin, tag = page[i]
      if (at===0) {
        at += 13+table(page[10])
      } else if (block) {
        block = tag!==0
        at += 1+tag
      } else if (tag===0x3b) return
      else if (tag===0x2c) {
        at += 11+table(page[i+9]) // descritor, paleta local e tamanho LZW
        block = true
      } else if (tag===0x21) {
        if (page[i+1]===0xf9 && page[i+2]===4 && (page[i+3] & 28)!==8) {
          await file.write(Buffer.from([(page[i+3] & ~28) | 8]),0,1,at+3)
        }
        at += 2
        block = true
      } else break
    }
    throw Error('O GIF gerado está incompleto.')
  } finally { await file.close() }
}

function codec(req: MovieRequest, bitRate: number, audioRate: number, quality: number, last: number, hw: boolean) {
  const { format, movie:m, limit } = req
  const vfr = ['-fps_mode', 'passthrough', '-enc_time_base', format === 'gif' ? '1:100' : '1:1000']
  if (format === 'gif') return [...vfr, '-loop', String(m.loop), '-final_delay', String(Math.max(2, Math.min(65535, Math.round(last * 100))))]
  if (format === 'webp') return [...vfr, '-c:v', 'libwebp', '-quality', String(quality),
    '-loop', String(m.loop < 0 ? 1 : m.loop === 0 ? 0 : Math.min(65535, m.loop + 1))]
  const mp4 = format === 'mp4'
  const args = mp4
    ? [...(hw ? ['-c:v', 'h264_vaapi'] : ['-c:v', 'libx264', '-preset', 'veryfast']), '-movflags', '+faststart']
    : ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4']
  const q = Math.round(mp4 ? 42 - quality * .29 : 59 - quality * .42)
  // A very generous board budget should not force constant bitrate
  // encoding above the content's quality-based rate.
  const rate = limit && bitRate < req.movie.width * req.movie.height * 30 ? ['-b:v', String(bitRate), '-maxrate', String(bitRate), '-bufsize', String(bitRate * 2)]
    : hw ? ['-qp', String(q)] : [...(mp4 ? [] : ['-b:v', '0']), '-crf', String(q)]
  return [...vfr, ...args, ...rate, '-threads', '4', ...(audioRate
    ? ['-c:a', mp4 ? 'aac' : 'libopus', '-b:a', String(audioRate), '-ac', '2'] : ['-an'])]
}

export async function renderMovie(path: string, output: string, source: MediaInfo, req: MovieRequest,
  progress: Progress, signal: AbortSignal, stills:ReadonlyMap<number,string>=new Map()): Promise<OutputInfo> {
  signal.throwIfAborted()
  const { movie:m, frame, limit, format } = req
  const {info,indices,clock} = framePlan(source,m,stills)
  validate(info,req)
  if (frame !== undefined) {
    // A captura usa os pixels da origem, independentemente da prévia, do
    // redimensionamento de saída e dos filtros escolhidos para a exportação.
    const {width,height} = source
    const pos = info.frames ? Math.max(0,info.frames.filter(t=>t<=frame+.000001).length-1) : 0
    const index = indices?.[pos] ?? pos
    const still = stills.get(index)
    const seek = info.frames ? 0 : await displayedTime(path,frame,signal)
    const input = still ? ['-i',still] : info.frames ? ['-i',path,'-vf',"select='eq(n,"+index+")'"] : ['-ss',String(seek),'-i',path]
    try {
      await run('ffmpeg',[...inputs,...input,'-frames:v','1','-pix_fmt','rgba','-map_metadata','-1','-map_metadata:s','-1',output],signal)
      const size = (await stat(output)).size
      const dims = still ? await probeStill(still,signal) : {width,height}
      return {...dims,size,format:'png',fps:0,duration:0}
    } catch(e) {
      await rm(output,{force:true})
      throw e
    }
  }
  const video = format === 'mp4' || format === 'webm'
  const strip = req.stripMetadata!==false
  const metadata = [...(strip ? ['-map_metadata','-1','-map_metadata:s','-1'] : ['-map_metadata','0']), '-map_chapters','-1']
  const plan = timeline(info,m)
  const { duration } = plan
  const totalRate = limit ? Math.min(200_000_000, Math.floor(limit * 8 * .93 / duration)) : 0
  const audioRate = info.audio && m.volume && video ? limit ? Math.max(24000, Math.min(128000, Math.floor(totalRate * .16))) : 128000 : 0
  let bitRate = Math.max(8000, totalRate - audioRate)
  let quality = req.quality, colors = m.colors, scale = 1, fps = m.fps
  if (!fps && !info.frames && m.speed !== 1) fps = Math.min(120, info.fps * m.speed)
  // Chromium stretches GIF delays below 2 cs to 100 ms. Resample only
  // if the chosen container cannot represent the requested frame delays.
  const maxFps = format === 'gif' ? 50 : format === 'webp' ? 100 : 0
  if (maxFps && (fps ? fps > maxFps : plan.shortest < 1 / maxFps - .000001)) fps = maxFps
  let hw = format === 'mp4' && existsSync('/dev/dri/renderD128')
  const attempts = limit ? 5 : 1
  const start = info.frames ? 0 : Math.min(plan.start, Math.max(0, info.duration - 1 / info.fps))
  const input = [...inputs, '-threads', '3', ...(start ? ['-ss', String(start)] : []), ...(!info.frames
    ? ['-t', String(m.end - start)] : []), '-i', path]
  const temp = await mkdtemp(join(dirname(output), 'filtros-'))
  try {
    progress(.01, 'Preparando a exportação')
    if (await canCopy(path, info, req, signal).catch(() => { signal.throwIfAborted(); return false })) {
      try {
        await run('ffmpeg', [...input, '-map', '0:v:0', ...(audioRate ? ['-map', '0:a:0'] : []), '-c', 'copy',
          ...metadata, output], signal, progress, duration)
        const out = await probe(output, signal)
        if (Math.abs(duration - out.duration) <= Math.max(.002, .5 / info.fps)) {
          return { ...out, size:(await stat(output)).size, note:'Corte sem recodificação.'+(strip ? ' Tags removidas. Dados embutidos no fluxo podem permanecer.' : '') }
        }
      } catch { signal.throwIfAborted() }
    }
    for (const [i,o] of m.overlays.entries()) {
      if (o.kind === 'text') await writeFile(join(temp, 't' + i + '.txt'), o.text!, {mode:0o600})
    }
    const encodeInput = indices ? await prepareSequence(temp,path,source,indices,stills,m.fit,info.fps,signal,progress) : input
    for (let attempt = 0; attempt < attempts; attempt++) {
      const sizeAt = (n:number) => Math.max(2, video ? Math.floor(n * scale / 2) * 2 : Math.round(n * scale))
      const width = sizeAt(m.width), height = sizeAt(m.height)
      const { x, y, width:w, height:h } = m.crop
      const filters = [
        'settb=AVTB',
        ...m.overlays.map((o,i) => overlayFilters(o, i, start)),
        `crop=${w}:${h}:${x}:${y}:exact=1`,
        m.rotate === 90 ? 'transpose=clock' : m.rotate === 270 ? 'transpose=cclock' : m.rotate === 180 ? 'hflip,vflip' : '',
        m.flipX && 'hflip', m.flipY && 'vflip',
        `scale=${width}:${height}:flags=lanczos`, 'setsar=1',
        plan.after, fps && 'fps=' + fps + ':eof_action=pass',
        format === 'gif' && palette(colors, m.optimize || !!attempt),
      ].filter(Boolean).join(',')
      const select = (clock ?? '') + plan.before
      const last = fps ? 1 / fps : plan.lastDelay
      const encode = async () => {
        const pix = hw ? ',format=nv12,hwupload' : video ? ',format=yuv420p' : ''
        const graph = '[0:v:0]' + select + (m.overlays.length ? 'format=rgba,' : '') + filters + pix + '[out]'
        const command = graph.length < 24000 ? ['-filter_complex', graph] : ['-/filter_complex', 'graph.txt']
        if (graph.length >= 24000) await writeFile(join(temp, 'graph.txt'), graph)
        const audio = audioRate ? ['-map', '0:a:0', '-af', audioFilter(m, plan.select)] : []
        const status = attempts > 1 ? `Tentativa ${attempt + 1}/${attempts}` : hw ? 'Codificando com VA-API' : 'Codificando'
        progress(indices?.length ? .3 : .01, status)
        // Uma imagem estática tem duração implícita. Na conversão VFR, dar
        // ao último pacote o tempo da última imagem, inclusive no WebM.
        const timing = !info.frames ? [] : format==='gif' ? ['-gifflags','-offsetting-transdiff']
          : video && !fps ? ['-bf','0','-bsf:v',`setts=duration='if(gt(NEXT_PTS,PTS),NEXT_PTS-PTS,${last}/TB)'`] : []
        await run('ffmpeg', [...(hw ? ['-vaapi_device', '/dev/dri/renderD128'] : []), ...encodeInput, ...command,
          '-map', '[out]', ...audio, ...metadata,
          ...codec(req, bitRate, audioRate, quality, last, hw), ...timing, output], signal, p => progress(indices ? .3 + p*.7 : p, status), duration, temp)
      }
      try { await encode() } catch (e) {
        if (!hw || signal.aborted) throw e
        hw = false
        await encode()
      }
      if (format === 'gif' && info.frames) await finishGif(output,signal)
      if (format === 'webp') await finishWebp(output, last, width, height, signal)
      const size = (await stat(output)).size
      if (size > 2 ** 31) throw Error('Saída acima de 2 GiB. Reduza a duração ou a resolução.')
      if (!size) throw Error('O trecho não produziu quadros. Aumente sua duração.')
      if (!limit || size <= limit) {
        const out = await probe(output, signal)
        const notes = [m.copy && 'Recodificado para respeitar os ajustes e o corte.', hw && 'VA-API.',
          maxFps && fps === maxFps && fps !== m.fps && 'FPS ajustado ao formato.',
          !strip && 'Apenas os metadados compatíveis com o formato podem ser preservados.',
          attempt && 'Compressão automática em ' + (attempt + 1) + ' tentativas.']
        progress(1, 'Concluído')
        return { format, size, width:out.width, height:out.height, fps:out.fps, duration:out.duration, note:notes.filter(Boolean).join(' ') }
      }
      const factor = Math.max(.08, Math.min(.9, limit / size * .94))
      hw = false
      bitRate = Math.max(8000, Math.floor(bitRate * factor))
      quality = Math.max(1, Math.floor(quality * .82))
      colors = Math.max(4, Math.floor(colors * .75))
      if (!video || attempt || factor < .6) scale *= Math.sqrt(factor)
      if (attempt || factor < .4) {
        const current = fps || info.fps * m.speed
        fps = Math.min(current, Math.max(2, Math.floor(current * .8)))
      }
    }
    throw Error('Não coube no limite após 5 tentativas. Reduza a duração, a resolução ou os FPS, remova o áudio ou aumente o limite.')
  } catch (e) {
    await rm(output, {force:true})
    throw e
  } finally { await rm(temp, { recursive:true, force:true }) }
}
