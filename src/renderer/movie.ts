import type { EditorSource, Movie, Rect } from '../shared/editor'

export type Tool = 'Trecho' | 'Recorte' | 'Tamanho' | 'Velocidade' | 'Áudio' | 'Elementos' | 'Animação'
export type Edit = (patch:Partial<Movie>, group?:string)=>void
export const clamp = (value:number, min:number, max:number) => Math.max(min, Math.min(max, value))
export const frameDuration = (source:EditorSource) => 1 / (source.fps || 25)
export const whole = ({ width, height }:Rect | EditorSource) => ({ x:0, y:0, width, height })

export function initialMovie(source:EditorSource):Movie {
  return {
    start:0, end:source.duration, remove:[], crop:whole(source), width:source.width, height:source.height,
    rotate:0, flipX:false, flipY:false, speed:1, volume:1, fps:0, overlays:[],
    reverse:false, bounce:false, loop:source.loop ?? 0, colors:256, optimize:false, copy:false,
  }
}

// Sempre usar os tempos de apresentação da origem para selecionar até mesmo
// quadros de GIF com atrasos diferentes.
export function frameAt(source:EditorSource, t:number) {
  const times = source.frames
  if (!times?.length) return Math.max(0, Math.floor((t + .000001) / frameDuration(source)))
  let first = 0, last = times.length
  while (last > first + 1) {
    const mid = (first + last) >>> 1
    if (times[mid] <= t + .000001) first = mid
    else last = mid
  }
  return first
}

export function frameTime(source:EditorSource, index:number) {
  return index < 0 ? 0 : source.frames?.length
    ? source.frames[index] ?? source.duration
    : Math.min(source.duration, index * frameDuration(source))
}

export function joinCuts(cuts:Movie['remove']) {
  const merged:Movie['remove'] = []
  for (const next of cuts.slice().sort((a,b) => a.start - b.start)) {
    const previous = merged.at(-1)
    if (previous && previous.end >= next.start - .000001) previous.end = Math.max(previous.end, next.end)
    else merged.push({ ...next })
  }
  return merged
}

export function keptDuration({ start, end, remove }:Pick<Movie,'start'|'end'|'remove'>) {
  return remove.reduce((d,cut) => d - Math.max(0, Math.min(cut.end,end) - Math.max(cut.start,start)), end-start)
}

// Avançar na duração útil, depois voltar ao relógio da origem. Um mesmo
// repintado pode atravessar vários cortes ou até voltas de um GIF curto.
export function advanceAnimation(movie:Movie, time:number, backwards:boolean, loop:boolean, seconds:number) {
  const { start, end, remove, reverse, bounce, speed } = movie
  const duration = keptDuration(movie)
  if (duration < .0001) return { time:start, backwards:reverse, stop:true }
  const at = keptDuration({ start, end:clamp(time,start,end), remove })
  const cycle = bounce ? 2*duration : duration
  const phase = (backwards ? duration-at : at) + (bounce && backwards!==reverse ? duration : 0) + seconds*speed
  const stop = !loop && phase >= cycle
  const played = stop ? cycle : phase % cycle
  const returning = bounce && played >= duration
  const back = returning !== reverse
  const offset = returning ? played-duration : played
  let t = start+Math.min(duration-.00001,back ? duration-offset : offset)
  for (const cut of remove) {
    if (cut.start > t+.0000001) break
    if (cut.end > start) t += Math.min(end,cut.end)-Math.max(start,cut.start)
  }
  return { time:t, backwards:back, stop }
}

export function dimensions(crop:Rect, angle:Movie['rotate']) {
  return angle%180 ? {width:crop.height, height:crop.width} : {width:crop.width, height:crop.height}
}

export function cropChange(movie:Movie, crop:Rect) {
  const oldSize = dimensions(movie.crop,movie.rotate)
  const next = dimensions(crop,movie.rotate)
  const scale = Math.min(8192/next.width, 8192/next.height)
  return {
    crop,
    width: Math.max(2, Math.round(next.width * Math.min(scale,movie.width/oldSize.width))),
    height: Math.max(2, Math.round(next.height * Math.min(scale,movie.height/oldSize.height))),
  }
}

export function aspectCrop(source:EditorSource, ratio:number) {
  const width = Math.min(source.width, Math.round(source.height*ratio))
  const height = Math.min(source.height, Math.round(source.width/ratio))
  return {x:Math.floor((source.width-width)/2), y:Math.floor((source.height-height)/2), width, height}
}

type Point = {x:number;y:number}
export function dragRect(rect:Rect, start:Point, at:Point, handle:string, source:EditorSource, ratio:number):Rect {
  if (handle === 'move') {
    return { ...rect,
      x: clamp(Math.round(rect.x + at.x - start.x), 0, source.width - rect.width),
      y: clamp(Math.round(rect.y + at.y - start.y), 0, source.height - rect.height),
    }
  }
  const x = Math.round(handle === 'draw' ? start.x : rect.x + (handle.includes('w') ? rect.width : 0))
  const y = Math.round(handle === 'draw' ? start.y : rect.y + (handle.includes('n') ? rect.height : 0))
  const left = at.x < x, top = at.y < y
  const maxW = left ? x : source.width-x, maxH = top ? y : source.height-y
  let width = Math.abs(x-at.x), height = Math.abs(y-at.y)
  if (ratio) {
    height = Math.min(maxH, maxW/ratio, Math.max(height, width/ratio))
    width = ratio * height
  }
  width = clamp(Math.round(width),2,maxW)
  height = clamp(Math.round(height),2,maxH)
  return { x:clamp(left ? x-width : x, 0, source.width-width), y:clamp(top ? y-height : y, 0, source.height-height), width, height }
}

// Guardar apenas índices de mídia e atrasos nas entradas do histórico. O
// decodificador e a exportação usam os mesmos índices até depois de desfazer.
export type Frames = NonNullable<Movie['order']>
export function originalFrames(source:EditorSource):Frames {
  return (source.frames ?? []).map((time,index)=>({
    index, ms:Math.max(1,Math.round(1000*(frameTime(source,index+1)-time))),
  }))
}

export function sequenceSource(source:EditorSource, order?:Frames):EditorSource {
  if (!order) return source
  let ms = 0
  const frames = order.map(frame => {
    const start = ms / 1000
    ms += frame.ms
    return start
  })
  const duration = ms/1000
  return { ...source, frames, duration, fps:frames.length/duration }
}

// Padrões que cobriam a animação inteira continuam cobrindo tudo. Ao mudar
// atrasos, conserve a posição dentro de cada quadro das alças e dos efeitos.
export function changeOrder(source:EditorSource, movie:Movie, order:Frames):Partial<Movie> {
  const next = sequenceSource(source,order)
  const time = (value:number) => {
    if (value >= source.duration) return next.duration
    if (order.length !== source.frames!.length) return Math.min(value,next.duration)
    const i = frameAt(source,value)
    const start = frameTime(source,i), end = frameTime(source,i+1)
    return frameTime(next,i) + order[i].ms/1000 * (end>start ? clamp((value-start)/(end-start),0,1) : 0)
  }
  const span = <T extends {start:number;end:number}>(o:T) => ({...o,start:time(o.start),end:time(o.end)})
  const keep = (o:{start:number;end:number}) => o.end > o.start
  const overlays = movie.overlays.map(span).filter(keep)
  const remove = movie.remove.map(span).filter(keep)
  const {start,end} = span(movie)
  if (keptDuration({ start,end,remove })<.0001) return { order,overlays,start:0,end:next.duration,remove:[] }
  return { order,overlays,start,end,remove }
}

export function moveFrames(order:Frames, selected:number[], before:number) {
  const chosen = new Set(selected)
  const rest = order.filter((_,i)=>!chosen.has(i))
  const moved = order.filter((_,i)=>chosen.has(i))
  const first = before-selected.filter(i=>i<before).length
  rest.splice(first,0,...moved)
  return {order:rest,selected:moved.map((_,i)=>first+i)}
}

export function fitPicture(width:number,height:number,target:EditorSource,fit:Movie['fit'] = 'contain'):Rect {
  const ratio = fit==='cover' ? Math.max(target.width/width,target.height/height) : Math.min(target.width/width,target.height/height)
  const w = fit==='stretch' ? target.width : Math.max(1,Math.round(width*ratio))
  const h = fit==='stretch' ? target.height : Math.max(1,Math.round(height*ratio))
  return {x:Math.floor((target.width-w)/2),y:Math.floor((target.height-h)/2),width:w,height:h}
}
