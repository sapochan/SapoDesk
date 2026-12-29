import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { EditorSource, Movie, Overlay, Rect } from '../shared/editor'
import type { EditorProps } from './editor-types'
import { clamp, cropChange, dimensions, dragRect, fitPicture, frameAt, whole, type Edit, type Tool } from './movie'

const corners = (r:Rect) => [
  {name:'nw', x:r.x, y:r.y}, {name:'ne', x:r.x+r.width, y:r.y},
  {name:'sw', x:r.x, y:r.y+r.height}, {name:'se', x:r.x+r.width, y:r.y+r.height},
]
const inside = (r:Rect, p:DOMPoint) => p.x >= r.x && p.x <= r.x+r.width && p.y >= r.y && p.y <= r.y+r.height

function element(ctx:CanvasRenderingContext2D, o:Overlay, scratch:HTMLCanvasElement) {
  const {x,y,width:w,height:h} = o
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = o.color
  ctx.lineWidth = 3
  switch (o.kind) {
    case 'box': ctx.fillRect(x,y,w,h); break
    case 'text': {
      ctx.font = 'bold ' + o.size + 'px "DejaVu Sans", sans-serif'
      const text = o.text || ''
      const baseline = y+ctx.measureText(text).actualBoundingBoxAscent
      ctx.strokeStyle = '#000'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 4
      ctx.strokeText(text,x,baseline)
      ctx.fillText(text,x,baseline)
      break
    }
    case 'rect':
      if (w <= 6 || h <= 6) ctx.fillRect(x,y,w,h)
      else ctx.strokeRect(x+1.5,y+1.5,w-3,h-3)
      break
    case 'ellipse':
      ctx.beginPath()
      ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2)
      ctx.stroke()
      break
    case 'arrow': {
      ctx.translate(x,y)
      ctx.rotate(Math.atan2(h,w))
      const length = Math.hypot(w,h), head = Math.min(length,16)
      ctx.beginPath()
      ctx.moveTo(0,0); ctx.lineTo(length,0)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(length,0)
      ctx.lineTo(length-head,-head/2); ctx.lineTo(length-head,head/2)
      ctx.fill()
      break
    }
    case 'blur':
    case 'pixel': {
      // Amostrar somente a região visível da prévia, sem ler pixels para JS.
      const matrix = ctx.getTransform()
      const p = new DOMPoint(x,y).matrixTransform(matrix), q = new DOMPoint(x+w,y+h).matrixTransform(matrix)
      const left = Math.min(p.x,q.x), top = Math.min(p.y,q.y)
      const width = Math.abs(q.x-p.x), height = Math.abs(q.y-p.y)
      ctx.resetTransform()
      ctx.beginPath()
      ctx.rect(left,top,width,height); ctx.clip()
      const scale = Math.hypot(matrix.a, matrix.b)
      if (o.kind === 'blur') {
        ctx.filter = 'blur(' + Math.max(1,8*scale) + 'px)'
        ctx.drawImage(ctx.canvas,0,0)
      } else {
        const cols = Math.ceil(w/16), rows = Math.ceil(h/16)
        const rotated = Math.abs(matrix.b) > Math.abs(matrix.a)
        const sw = rotated ? rows : cols, sh = rotated ? cols : rows
        if (scratch.width !== sw) scratch.width = sw
        if (scratch.height !== sh) scratch.height = sh
        const sample = scratch.getContext('2d')!
        sample.clearRect(0,0,sw,sh)
        sample.drawImage(ctx.canvas,left,top,width,height,0,0,sw,sh)
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(scratch,left,top,width,height)
      }
    }
  }
  ctx.restore()
}

function selection(ctx:CanvasRenderingContext2D, r:Rect, source:EditorSource, crop:boolean, unit:number) {
  const { x,y,width,height } = r
  ctx.save()
  if (crop) {
    ctx.beginPath()
    ctx.rect(0,0,source.width,source.height)
    ctx.rect(x,y,width,height)
    ctx.fillStyle = '#060a10ab'
    ctx.fill('evenodd')
    ctx.beginPath()
    for (const n of [1/3,2/3]) {
      ctx.moveTo(x+width*n,y); ctx.lineTo(x+width*n,y+height)
      ctx.moveTo(x,y+height*n); ctx.lineTo(x+width,y+height*n)
    }
    ctx.lineWidth = unit; ctx.strokeStyle = '#ffffff70'; ctx.stroke()
  }
  ctx.lineWidth = unit*1.5
  ctx.strokeStyle = '#f4c77e'
  ctx.setLineDash(crop ? [] : [5*unit,3*unit])
  ctx.strokeRect(x,y,width,height)
  ctx.fillStyle = '#fff'
  for (const p of corners(r)) ctx.fillRect(p.x-5*unit,p.y-5*unit,10*unit,10*unit)
  ctx.restore()
}

type Props = Pick<EditorProps,'source'|'animation'|'error'|'compare'> & {
  images:string[]; original:EditorSource
  movie:Movie; tool:Tool; ratio:number; time:number; video:RefObject<HTMLVideoElement | null>
  visible:boolean; active:number; select:(index:number)=>void; edit:Edit; pause:()=>void; toggle:()=>void
}
type Drag = {id:number; rect:Rect; from:DOMPoint; handle:string; movie:Movie; index:number; group:string}

export function MoviePreview({source, movie, time, video, tool, visible, active, select, edit, pause, toggle, ratio, animation, error, images, original, compare}:Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const scratch = useRef<HTMLCanvasElement | null>(null)
  const drag = useRef<Drag | null>(null)
  const animationFrame = useRef<VideoFrame | ImageBitmap | null>(null)
  const [zoom,setZoom] = useState<number>()
  const currentScale = useRef(1)
  const zoomLabel = useRef<HTMLOutputElement>(null)
  const animated = !!source.frames?.length
  const current = frameAt(source,time)
  const frame = compare ? frameAt(original,time) : movie.order?.[current]?.index ?? current
  const cropping = !compare && tool === 'Recorte'
  const editing = !compare && tool === 'Elementos'
  const selectionRect = cropping ? movie.crop : editing ? movie.overlays[active] : undefined

  function paint() {
    const target = canvas.current, parent = stage.current
    if (!visible || !target || !parent) return
    const input = animated ? animationFrame.current : video.current
    if (!input || (input instanceof HTMLVideoElement && input.readyState < 2)) return
    const raw = cropping || compare
    const { width, height } = raw ? source : movie
    const margin = parent.clientWidth < 480 ? 8 : 24
    const fit = zoom ?? Math.min((parent.clientWidth-margin)/width,(parent.clientHeight-margin)/height)
    if (!(fit > 0)) return
    currentScale.current = fit
    if (zoomLabel.current) {
      const label = Math.round(fit*100)+'%'
      if (zoomLabel.current.value!==label) zoomLabel.current.value = label
    }
    const density = Math.min(2,window.devicePixelRatio,1600/(fit*width),1100/(fit*height))
    const w = Math.max(1, Math.round(width*fit*density)), h = Math.max(1, Math.round(height*fit*density))
    if (w !== target.width || h !== target.height) { target.width = w; target.height = h }
    if (target.style.width!==width*fit+'px') target.style.width = width*fit+'px'
    if (target.style.height!==height*fit+'px') target.style.height = height*fit+'px'
    const ctx = target.getContext('2d')!
    ctx.resetTransform()
    ctx.clearRect(0,0,w,h)
    const crop = raw ? whole(source) : movie.crop
    const angle = raw ? 0 : movie.rotate
    const size = dimensions(crop,angle)
    ctx.translate(w/2,h/2)
    ctx.scale((!raw && movie.flipX ? -w : w)/size.width, (!raw && movie.flipY ? -h : h)/size.height)
    ctx.rotate(angle*Math.PI/180)
    ctx.translate(-crop.x-crop.width/2,-crop.y-crop.height/2)
    if (input instanceof ImageBitmap) {
      const r = fitPicture(input.width,input.height,source,compare ? 'contain' : movie.fit)
      ctx.drawImage(input,r.x,r.y,r.width,r.height)
    } else ctx.drawImage(input,0,0,source.width,source.height)
    if (compare) return
    for (const overlay of movie.overlays) {
      if (overlay.start <= time && time < overlay.end) element(ctx,overlay,scratch.current ??= document.createElement('canvas'))
    }
    if (selectionRect) selection(ctx,selectionRect,source,cropping,size.width/(width*fit))
  }
  const redraw = useEffectEvent(paint)

  // Decodificação assíncrona sob demanda. Ao arrastar o cursor, uma única
  // solicitação fica em trânsito e as intermediárias são descartadas.
  const wanted = useRef(0)
  const decode = useRef<(()=>void) | null>(null)
  const fail = useEffectEvent(error)
  const isVisible = useEffectEvent(() => visible)
  const picture = useEffectEvent((index:number)=>images[index])
  useEffect(() => {
    if (!animated) return
    let closed = false, decoding = false, displayed = -1
    let decoder:ImageDecoder | undefined
    const controller = new AbortController()
    const cache = new Map<number,ImageBitmap>()
    let pixels = 0
    async function next() {
      if (decoding || closed || !isVisible()) return
      decoding = true
      try {
        while (displayed !== wanted.current && !closed && isVisible()) {
          const index = wanted.current
          const url = picture(index)
          let image:ImageBitmap | VideoFrame
          if (url) {
            const cached = cache.get(index)
            if (cached) image = cached
            else {
              const response = await fetch(url,{signal:controller.signal})
              image = await createImageBitmap(await response.blob())
              if (closed) { image.close(); break }
              cache.set(index,image)
              pixels += image.width*image.height
              // Cerca de 64 MiB, mais o quadro atual se for maior que o orçamento.
              while (cache.size>1 && pixels>16_000_000) {
                const [key,old] = cache.entries().next().value!
                pixels -= old.width*old.height
                old.close()
                cache.delete(key)
              }
            }
          } else {
            if (!decoder) {
              const data = await animation()
              if (closed) break
              decoder = new ImageDecoder({ type:'image/'+source.format, data, preferAnimation:true })
              await decoder.tracks.ready
            }
            image = (await decoder.decode({frameIndex:index})).image
          }
          if (closed) { image.close(); break }
          if (animationFrame.current instanceof VideoFrame) animationFrame.current.close()
          animationFrame.current = image
          displayed = index
          redraw()
        }
      } catch { if (!closed) fail(decoder ? 'Não foi possível decodificar este quadro.' : 'Falha ao abrir a animação na prévia.') }
      finally { decoding = false }
    }
    decode.current = next
    void next()
    return () => {
      closed = true
      decode.current = null
      controller.abort()
      decoder?.close()
      for (const image of cache.values()) image.close()
      if (animationFrame.current instanceof VideoFrame) animationFrame.current.close()
      animationFrame.current = null
    }
  },[source.id,animated])
  useLayoutEffect(() => {
    if (!visible) {
      drag.current = null
      return
    }
    wanted.current = frame
    decode.current?.()
    redraw()
  },[movie,frame,tool,active,visible,zoom,compare])
  useLayoutEffect(()=>{
    const el = stage.current!
    if (!visible) return
    el.scrollLeft = (el.scrollWidth-el.clientWidth)/2
    el.scrollTop = (el.scrollHeight-el.clientHeight)/2
  },[zoom])
  const magnify = (by:number)=>setZoom(clamp(currentScale.current*by,.01,12))
  useEffect(()=>{
    if (!visible) return
    const el = stage.current!
    function wheel(e:WheelEvent) {
      if (!e.deltaY || e.shiftKey) return
      e.preventDefault()
      magnify(e.deltaY<0 ? 1.15 : 1/1.15)
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[visible])
  useEffect(() => {
    if (!visible) return
    // A dimensão do canvas também pode trocar as barras de rolagem.
    // Só altere o layout no próximo quadro, fora da entrega do observador.
    let pending = 0
    const observer = new ResizeObserver(()=>{
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(()=>redraw())
    })
    observer.observe(stage.current!)
    return () => {
      cancelAnimationFrame(pending)
      observer.disconnect()
    }
  },[visible])

  function point(event:PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const ctx = event.currentTarget.getContext('2d')!
    const transform = ctx.getTransform().inverse()
    return new DOMPoint(
      (event.clientX-rect.left)*event.currentTarget.width/rect.width,
      (event.clientY-rect.top)*event.currentTarget.height/rect.height
    ).matrixTransform(transform)
  }

  function begin(e:PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return
    if (!cropping && !editing) { toggle(); return }
    pause()
    const from = point(e), rect = e.currentTarget.getBoundingClientRect()
    const tolerance = 12 * (cropping ? source.width : dimensions(movie.crop,movie.rotate).width) / rect.width
    const corner = selectionRect && corners(selectionRect).find(c => Math.hypot(c.x-from.x,c.y-from.y) <= tolerance)
    let index = active, selected = selectionRect
    if (editing && !corner) {
      let hit = movie.overlays.length-1
      for (; hit >= 0; hit--) {
        const o = movie.overlays[hit]
        if (time >= o.start && time < o.end && inside(o,from)) break
      }
      if (hit >= 0) { index = hit; select(index); selected = movie.overlays[index] }
    }
    if (!selected) return
    const full = cropping && selected.width === source.width && selected.height === source.height
    const handle = corner?.name ?? (!full && inside(selected,from) && !e.shiftKey ? 'move' : 'draw')
    drag.current = {id:e.pointerId, from, rect:selected, handle, movie, index, group:'drag'+e.timeStamp}
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function move(e:PointerEvent<HTMLCanvasElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const at = point(e)
    if (d.handle === 'draw' && Math.hypot(at.x-d.from.x,at.y-d.from.y) < 2) return
    const r = dragRect(d.rect,d.from,at,d.handle,source,cropping ? ratio : 0)
    if (cropping) edit(cropChange(d.movie,r),d.group)
    else edit({ overlays:d.movie.overlays.map((o,i) => i !== d.index ? o : {
      ...o, ...r, size:o.kind === 'text' ? clamp(Math.round(o.size!*r.height/d.rect.height),4,512) : o.size
    }) }, d.group)
  }

  return <div className="me-stage mv-stage">
    {!animated && <video hidden ref={video} src={source.url} crossOrigin="anonymous" preload={visible?'auto':'metadata'} playsInline
      onLoadedData={paint} onSeeked={paint} onError={() => error('O player não conseguiu abrir este vídeo. Confira o codec.')} />}
    <div className="mv-viewport" ref={stage}>
      <canvas ref={canvas} aria-label="Prévia da edição" style={{cursor:cropping || editing ? 'crosshair' : 'pointer'}}
      onPointerDown={begin} onPointerMove={move} onLostPointerCapture={() => {drag.current = null}}/>
    </div>
    <div className="mv-zoom">
      <button onClick={()=>magnify(1/1.25)} aria-label="Diminuir zoom">−</button>
      <output ref={zoomLabel} aria-label="Zoom"/>
      <button onClick={()=>magnify(1.25)} aria-label="Aumentar zoom">+</button>
      <button onClick={()=>setZoom(1)}>100%</button>
      <button onClick={()=>setZoom(undefined)} title="Ajustar à janela">Ajustar</button>
    </div>
  </div>
}
