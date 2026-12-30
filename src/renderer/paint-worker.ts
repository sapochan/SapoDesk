import { compressImage, reframe, textFont, transformBox, workingArea, type Layer, type Painting, type Picture } from './paint'
import type { ExportPrefs } from '../shared/editor'

type Context = OffscreenCanvasRenderingContext2D
type Task = { source?:Blob; doc:Painting; prefs?:ExportPrefs; scale:number }
let source:ImageBitmap
const decals = new Map<string,ImageBitmap>()
let pixels = 0

async function drawImage(ctx:Context, image:Picture, box:Layer['box']) {
  const {id,file} = image
  const {x,y,width,height} = box
  if (!file) {
    ctx.translate(x,y)
    ctx.scale(width/image.width,height/image.height)
    ctx.beginPath()
    ctx.rect(0,0,image.width,image.height)
    ctx.clip()
    if (image.base) ctx.transform(...image.base)
    ctx.drawImage(source,0,0)
    return
  }
  const bitmap = decals.get(id) ?? await createImageBitmap(file)
  const area = bitmap.width*bitmap.height
  try { ctx.drawImage(bitmap,x,y,width,height) }
  finally {
    if (area>12_000_000) bitmap.close()
    else if (!decals.has(id)) {
      while (pixels+area>12_000_000) {
        const [key,old] = decals.entries().next().value!
        pixels -= old.width*old.height
        old.close()
        decals.delete(key)
      }
      decals.set(id,bitmap)
      pixels += area
    }
  }
}
const send = (data:unknown, transfer:Transferable[] = []) =>
  (self as unknown as { postMessage:(data:unknown,transfer:Transferable[])=>void }).postMessage(data,transfer)

function paintShape(ctx:Context, item:Layer) {
  const { x,y,width:w,height:h } = item.box
  ctx.strokeStyle = ctx.fillStyle = item.color
  ctx.lineWidth = item.stroke
  ctx.lineJoin = ctx.lineCap = 'round'
  if (item.kind==='text') {
    if (item.background) {
      ctx.fillStyle = item.background
      ctx.fillRect(x,y,w,h)
      ctx.fillStyle = item.color
    }
    ctx.textBaseline = 'middle'
    ctx.font = textFont(item)
    ctx.textAlign = item.align ?? 'left'
    const left = x+(ctx.textAlign==='center' ? w/2 : ctx.textAlign==='right' ? w : 0)
    ctx.strokeStyle = item.border
    ctx.lineWidth = 2*item.outline
    if (item.shadow) {
      const m = ctx.getTransform()
      const distance = Math.min(200,Math.max(1,Math.hypot(m.a,m.b)*item.size*.06))
      ctx.shadowColor = '#000c'
      ctx.shadowBlur = distance*1.6
      ctx.shadowOffsetX = ctx.shadowOffsetY = distance
    }
    const lines = item.lines ?? item.text.split('\n')
    lines.forEach((line,n) => {
      const mid = y+(n+.5)*h/lines.length
      if (item.outline) ctx.strokeText(line,left,mid,w)
      ctx.fillText(line,left,mid,w)
    })
    return
  }
  if (item.kind==='cover') return ctx.fillRect(x,y,w,h)
  ctx.beginPath()
  if (item.kind==='ellipse') ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2)
  if (item.kind==='rectangle') ctx.rect(x,y,w,h)
  if (item.kind==='eraser') ctx.globalCompositeOperation = 'destination-out'
  if (item.kind==='marker') ctx.globalAlpha *= 0.45
  if (item.points) {
    const points = item.points
    const first = points[0]
    ctx.moveTo(first.x,first.y)
    if (points.length===1) ctx.lineTo(first.x+0.01,first.y)
    for (const p of points.slice(1)) ctx.lineTo(p.x,p.y)
    if (item.kind==='arrow') {
      const p = points.at(-1)!
      const rad = Math.atan2(p.y-first.y,p.x-first.x)
      const size = Math.min(Math.hypot(p.y-first.y,p.x-first.x)*0.5,item.stroke*4)
      for (const a of [rad-0.55,rad+0.55]) {
        ctx.moveTo(p.x,p.y)
        ctx.lineTo(p.x-size*Math.cos(a),p.y-size*Math.sin(a))
      }
    }
  }
  if (item.fill && ['ellipse','rectangle'].includes(item.kind)) ctx.fill()
  else ctx.stroke()
}

function effect(ctx:Context, item:Layer, matrix:DOMMatrix) {
  const { a,d } = matrix
  const { x,y,width:w,height:h } = transformBox(item.box,item.transform)
  const x0 = Math.floor(a*x), y0 = Math.floor(d*y)
  const width = Math.ceil((x+w)*a)-x0, height = Math.ceil((y+h)*d)-y0
  if (!width || !height) return
  if (item.kind==='cut' && item.origin) {
    const start = item.origin
    const left = Math.floor(start.x*a), top = Math.floor(start.y*d)
    if (start.x===x && start.y===y && start.width===w && start.height===h) return
    // A selection made before a crop may extend far outside the current view.
    // Allocate only the portion of it still present on this surface.
    const sx = Math.max(0,left), sy = Math.max(0,top)
    const sw = Math.min(ctx.canvas.width,Math.ceil((start.x+start.width)*a))-sx
    const sh = Math.min(ctx.canvas.height,Math.ceil((start.y+start.height)*d))-sy
    if (sw<=0 || sh<=0) return
    const saved = new OffscreenCanvas(sw,sh)
    saved.getContext('2d')!.drawImage(ctx.canvas,sx,sy,sw,sh,0,0,sw,sh)
    if (!item.copy) {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillRect(sx,sy,sw,sh)
      ctx.globalCompositeOperation = 'source-over'
    }
    ctx.drawImage(saved,x0+sx-left,y0+sy-top,width,height)
    return
  }
  ctx.beginPath()
  ctx.rect(x0,y0,width,height)
  ctx.clip()
  let sample:OffscreenCanvas
  let left = x0, top = y0, right = x0+width, bottom = y0+height
  if (item.kind==='blur') {
    left = Math.max(0,left)
    top = Math.max(0,top)
    right = Math.min(ctx.canvas.width,right)
    bottom = Math.min(ctx.canvas.height,bottom)
    if (right<=left || bottom<=top) return
    sample = new OffscreenCanvas(right-left,bottom-top)
    const filtered = sample.getContext('2d')!
    filtered.filter = 'blur(' + Math.max(0.5,item.stroke*a) + 'px)'
    filtered.drawImage(ctx.canvas,-left,-top)
  } else {
    sample = new OffscreenCanvas(Math.min(ctx.canvas.width,Math.ceil(w/item.stroke)),Math.min(ctx.canvas.height,Math.ceil(h/item.stroke)))
    const reduced = sample.getContext('2d')!
    reduced.imageSmoothingQuality = 'high'
    reduced.drawImage(ctx.canvas,x0,y0,width,height,0,0,sample.width,sample.height)
    ctx.imageSmoothingEnabled = false
  }
  // Mix the original and filtered pixels in premultiplied RGBA.
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillRect(left,top,right-left,bottom-top)
  ctx.globalCompositeOperation = 'lighter'
  ctx.drawImage(sample,left,top,right-left,bottom-top)
}

async function draw(doc:Painting, scale:number) {
  const width = Math.max(1,Math.round(doc.width*scale))
  const height = Math.max(1,Math.round(doc.height*scale))
  const area = workingArea(doc)
  if (area.width===doc.view.width && area.height===doc.view.height) return compose(doc,width,height)
  const sx = width/doc.view.width, sy = height/doc.view.height
  const expanded = await compose(reframe(doc,area),Math.ceil(area.width*sx),Math.ceil(area.height*sy))
  const canvas = new OffscreenCanvas(width,height)
  canvas.getContext('2d')!.drawImage(expanded,Math.round(area.x*sx),Math.round(area.y*sy))
  return canvas
}

async function compose(doc:Painting, width:number,height:number) {
  if (width>16384 || height>16384 || width*height>64_000_000) throw Error('Reduza a resolução para até 64 MP e 16.384 px por lado.')
  const canvas = new OffscreenCanvas(width,height)
  const ctx = canvas.getContext('2d')!
  ctx.scale(width/doc.view.width,height/doc.view.height)
  ctx.imageSmoothingQuality = 'high'
  if (doc.background) {
    ctx.fillStyle = doc.background
    ctx.fillRect(0,0,doc.view.width,doc.view.height)
  }
  const adjust = doc.brightness!==100 || doc.contrast!==100 || doc.saturation!==100
    ? 'brightness('+doc.brightness+'%) contrast('+doc.contrast+'%) saturate('+doc.saturation+'%)' : 'none'
  if (!doc.detached) {
    ctx.save()
    ctx.transform(...doc.base)
    ctx.filter = adjust
    ctx.drawImage(source,0,0)
    ctx.restore()
  }
  for (const item of doc.layers) {
    if (item.hidden || item.opacity===0) continue
    ctx.save()
    ctx.globalAlpha = item.opacity ?? 1
    if (item.kind==='pixel' || item.kind==='blur' || item.kind==='cut') {
      const scale = ctx.getTransform()
      ctx.resetTransform()
      effect(ctx,item,scale)
    } else {
      ctx.transform(...item.transform)
      if (item.image) {
        if (doc.detached) ctx.filter = adjust
        await drawImage(ctx,item.image,item.box)
      } else paintShape(ctx,item)
    }
    ctx.restore()
  }
  return canvas
}

async function processTask(task:Task) {
  if (task.source) source = await createImageBitmap(task.source)
  const { prefs, doc } = task
  if (!prefs) {
    const preview = (await draw(doc,task.scale)).transferToImageBitmap()
    send({ preview },[preview])
    return
  }
  let canvas:OffscreenCanvas, previousScale = 0, attempt = 0
  const type = prefs.format==='jpg' ? 'image/jpeg' : 'image/'+prefs.format
  const blob = await compressImage(prefs,async (scale,quality) => {
    send({ progress:Math.min(0.95,++attempt/16), message:'Codificando imagem · tentativa '+attempt })
    if (previousScale!==scale) {
      canvas = await draw(doc,scale*Math.min(1,(prefs.maxWidth || doc.width)/doc.width,(prefs.maxHeight || doc.height)/doc.height))
      previousScale = scale
      if (prefs.format==='jpg') {
        const ctx = canvas.getContext('2d')!
        ctx.resetTransform()
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = '#fff'
        ctx.fillRect(0,0,canvas.width,canvas.height)
      }
    }
    const blob = await canvas.convertToBlob({ type,quality })
    if (blob.type!==type) throw Error('Formato de imagem não suportado.')
    return blob
  })
  send({ blob })
}
self.onmessage = (event:MessageEvent<Task>) => {
  void processTask(event.data).catch(error => send({ error:error.message || 'Não foi possível desenhar a imagem.' }))
}
