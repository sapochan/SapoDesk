import type { ExportPrefs, Rect } from '../shared/editor'

export type Point = { x:number; y:number }
export type Kind = 'text' | 'image' | 'pen' | 'marker' | 'eraser' | 'rectangle' | 'ellipse' | 'line' | 'arrow' | 'blur' | 'pixel' | 'cover' | 'cut'
export type Ink = {
  color:string; stroke:number; size:number; outline:number; border:string; font:string; bold:boolean; text:string; fill:boolean
  align?:'left'|'center'|'right'; shadow?:boolean; background?:string
}
// Right angles, reflections and scaling. Keep elements editable in their own coordinates.
type Matrix = [number,number,number,number,number,number]
export type Picture = { id:string; name:string; width:number; height:number; file?:Blob; base?:Matrix }
export type Layer = Ink & {
  kind:Kind; transform:Matrix; box:Rect; points?:Point[]; image?:Picture; origin?:Rect
  hidden?:boolean; opacity?:number; wrap?:number; lines?:string[]; caption?:'top'|'bottom'; copy?:boolean
}
export type Painting = {
  width:number; height:number; view:Rect; base:Matrix; layers:Layer[]
  brightness:number; contrast:number; saturation:number
  background?:string; detached?:boolean
}
export const identity:Matrix = [1,0,0,1,0,0]
export function original(width:number, height:number):Painting {
  return { width, height, view:{ x:0, y:0, width, height }, base:identity, layers:[], brightness:100, contrast:100, saturation:100 }
}
export const clamp = (n:number, min:number, max:number) => Math.min(max, Math.max(min, n))
export function region(a:Point, b:Point, ratio = 0):Rect {
  let width = Math.abs(b.x-a.x), height = Math.abs(b.y-a.y)
  if (ratio) {
    width = Math.min(width, Math.round(height*ratio))
    height = Math.min(height, Math.round(width/ratio))
  }
  return { x:b.x<a.x ? a.x-width : a.x, y:b.y<a.y ? a.y-height : a.y, width, height }
}
export function transformBox(box:Rect, [a,b,c,d,x,y]:Matrix) {
  const project = (u:number,v:number) => ({ x:a*u+c*v+x, y:b*u+d*v+y })
  return region(project(box.x,box.y), project(box.x+box.width,box.y+box.height))
}
export function move(layer:Layer, dx:number, dy:number):Layer {
  const [a,b,c,d,x,y] = layer.transform
  return { ...layer, transform:[a,b,c,d,x+dx,y+dy] }
}
export function resizeLayer(layer:Layer, box:Rect):Layer {
  const [a,b,c,d,x,y] = layer.transform
  const det = a*d-b*c
  const next = transformBox(box,[d/det,-b/det,-c/det,a/det,(c*y-d*x)/det,(b*x-a*y)/det])
  const prev = layer.box
  if (layer.points) {
    const points = layer.points.map(p=>({
      x:next.x+(prev.width ? (p.x-prev.x)*next.width/prev.width : 0),
      y:next.y+(prev.height ? (p.y-prev.y)*next.height/prev.height : 0),
    }))
    return {...layer,box:next,points}
  }
  if (layer.kind==='text' && layer.size) {
    const size = clamp(Math.round(layer.size*next.height/prev.height),1,1024)
    return {...layer,box:next,wrap:next.width,size}
  }
  return { ...layer, box:next }
}

export function textFont(ink:Ink) {
  return (ink.bold ? '900 ' : '')+ink.size+'px '+ink.font+', sans-serif'
}

export function textLines(text:string,width:number|undefined,measure:(line:string)=>number) {
  const lines = text.split('\n')
  if (!width) return lines
  // Words wider than the box are squeezed into it at paint time.
  return lines.flatMap(line=>{
    const out:string[] = []
    let buffer = ''
    for (const word of line.split(' ')) {
      const next = buffer ? buffer+' '+word : word
      if (buffer && measure(next)>width) { out.push(buffer); buffer=word }
      else buffer=next
    }
    out.push(buffer)
    return out
  })
}

export type Montage = {
  layout:'row'|'column'|'grid'; columns:number; gap:number; align:number
  width:number; height:number; background?:string; proportional:boolean; items:Layer[]
}

// Work in the individual picture coordinates. Applying a montage merely
// moves its layers, so the user can continue editing each of them.
export function arrange(doc:Painting, options:Montage):Painting {
  const {items,width,height,layout,columns,align,proportional,background} = options
  const cols = Math.max(1,layout==='row' ? items.length : layout==='column' ? 1 : Math.min(columns,items.length))
  const rows = Math.max(1,Math.ceil(items.length/cols))
  const gap = Math.max(0,Math.min(options.gap,(width-cols)/Math.max(1,cols-1),(height-rows)/Math.max(1,rows-1)))
  const cw = (width-gap*(cols-1))/cols, ch = (height-gap*(rows-1))/rows
  const layers = items.map((item,i)=>{
    const image = item.image!
    const rotated = item.transform[0]===0
    const w = rotated ? image.height : image.width, h = rotated ? image.width : image.height
    const ratio = Math.min(cw/w,ch/h)
    const tw = proportional ? ratio*w : cw, th = proportional ? ratio*h : ch
    const x = (i%cols)*(cw+gap)+(cw-tw)*align
    const y = Math.floor(i/cols)*(ch+gap)+(ch-th)*align
    return resizeLayer(item,{x,y,width:tw,height:th})
  })
  const base = layers.find(layer=>layer.image?.base)?.box
  for (const item of doc.layers) {
    if (item.image) continue
    if (!base || doc.detached) { layers.push(item); continue }
    const sx = base.width/doc.view.width, sy = base.height/doc.view.height
    const [a,b,c,d,x,y] = item.transform
    layers.push({...item,transform:[a*sx,b*sy,c*sx,d*sy,x*sx+base.x,y*sy+base.y],
      origin:item.origin && transformBox(item.origin,[sx,0,0,sy,base.x,base.y])})
  }
  return {...doc,detached:true,width,height,background,view:{x:0,y:0,width,height},layers}
}

export function reorder<T>(items:T[],from:number,to:number) {
  const next = items.slice()
  next.splice(to,0,...next.splice(from,1))
  return next
}
export function reframe(doc:Painting, op:'left'|'right'|'flipX'|'flipY'|Rect):Painting {
  const { width:w, height:h } = doc.view
  const swap = op==='right' || op==='left'
  const [i,j,k,l,u,v]:Matrix = op==='right' ? [0,1,-1,0,h,0] : op==='left' ? [0,-1,1,0,0,w] :
    op==='flipX' ? [-1,0,0,1,w,0] : op==='flipY' ? [1,0,0,-1,0,h] : [1,0,0,1,-op.x,-op.y]
  const apply = ([a,b,c,d,x,y]:Matrix):Matrix => [i*a+k*b,j*a+l*b,i*c+k*d,j*c+l*d,i*x+k*y+u,j*x+l*y+v]
  const width = typeof op==='object' ? op.width : swap ? h : w
  const height = typeof op==='object' ? op.height : swap ? w : h
  return { ...doc, view:{ x:0,y:0,width,height }, base:apply(doc.base),
    width:Math.max(1,Math.round(width*(swap ? doc.height/h : doc.width/w))),
    height:Math.max(1,Math.round(height*(swap ? doc.width/w : doc.height/h))),
    layers:doc.layers.map(layer => ({ ...layer, transform:apply(layer.transform), origin:layer.origin && transformBox(layer.origin,[i,j,k,l,u,v]) })) }
}

// A cut moves pixels from an earlier layer. A later crop may hide the
// starting point without hiding those pixels in their new position.
export function workingArea(doc:Painting):Rect {
  let x=0, y=0, right=doc.view.width, bottom=doc.view.height
  for (const {origin,hidden,opacity} of doc.layers) {
    if (!origin || hidden || opacity===0) continue
    x = Math.min(x,origin.x)
    y = Math.min(y,origin.y)
    right = Math.max(right,origin.x+origin.width)
    bottom = Math.max(bottom,origin.y+origin.height)
  }
  return {x,y,width:right-x,height:bottom-y}
}

// The encoder provides no size guarantee. Search using actual blobs, with
// fewer retries for lossless PNG and a bounded number of resolution changes.
export async function compressImage(prefs:ExportPrefs, encode:(scale:number,quality:number)=>Promise<Blob>) {
  const { format, limit } = prefs
  const quality = clamp(prefs.quality,1,100)/100
  let scale = 1
  for (let pass=0; pass<5; pass++) {
    const full = await encode(scale,quality)
    if (!limit || full.size<=limit) return full
    let bytes = full.size
    if (format!=='png' && quality>0.42) {
      let low = 0.42, high = quality, best = await encode(scale,low)
      if (best.size<=limit) {
        for (let n=0;n<5;n++) {
          const q = (low+high)/2, next = await encode(scale,q)
          if (next.size<=limit) { best = next; low = q } else high = q
        }
        return best
      }
      bytes = best.size
    }
    scale *= clamp(Math.sqrt(limit/bytes)*0.93,0.2,0.85)
  }
  throw Error('Não foi possível atingir o limite. Reduza a resolução ou escolha JPEG ou WebP com qualidade menor.')
}
