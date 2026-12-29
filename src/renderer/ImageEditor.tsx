import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { EditorProps } from './editor-types'
import type { Rect } from '../shared/editor'
import { arrange, clamp, identity, move, original, reframe, region, reorder, resizeLayer, textFont, textLines, transformBox,
  type Ink, type Kind, type Layer, type Montage, type Painting, type Picture, type Point } from './paint'
import { usePainting } from './paint-session'
import { useEventCallback } from './state'
import './paint.css'

type Tool = Exclude<Kind,'cut'> | 'select' | 'crop' | 'resize' | 'adjust' | 'pan' | 'meme' | 'join'
const tools:[Tool,string,string,string?][] = [
  ['select','Selecionar','M4 3l15 9-7 1-4 7z','V'],
  ['meme','Meme','M3 3h18v18H3zM7 7h10M7 17h10M8 11v.5m8-.5v.5M10 13q2 2 4 0'],
  ['join','Juntar','M3 3h18v18H3zM12 3v18M3 12h9'],
  ['crop','Recortar','M6 2v16h16M2 6h16v16','C'],
  ['resize','Tamanho','M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6M4 4l6 6m10 10-6-6'],
  ['adjust','Ajustes','M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Zm0 0v16m3-14v12m3-11v10'],
  ['text','Texto','M4 8V4h16v4M12 4v16m-4 0h8','T'],
  ['pen','Pincel','M4 16l12-12 4 4L8 20H4zm10-10 4 4','B'],
  ['eraser','Borracha','M4 16l12-12 5 5-11 11H8zm6-6 5 5M9 20h12','E'],
  ['marker','Marcador','M3 21h18M6 15l11-12 4 4L10 18H6zm3-3 4 4'],
  ['rectangle','Retângulo','M3 5h18v14H3z','R'],
  ['ellipse','Elipse','M12 4a10 8 0 1 0 0 16a10 8 0 1 0 0-16Z'],
  ['line','Linha','M4 20 20 4','L'],
  ['arrow','Seta','M4 20 20 4M10 4h10v10','A'],
  ['blur','Desfoque','M12 3q13 13 4 17a8 8 0 0 1-8 0Q-1 16 12 3Zm-4 12q0 2 3 3'],
  ['pixel','Pixelizar','M3 3h6v6H3zM9 9h6v6H9zm6 6h6v6h-6zM3 15h6v6H3zm12-12h6v6h-6z','P'],
  ['cover','Tarja','M3 8h18v8H3zm1 3h16M4 13h16'],
  ['image','Inserir','M3 4h18v16H3zM3 17l6-7 6 7 3-4 3 4M16 8h1'],
  ['pan','Mover tela','M3 12h18M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4','H'],
]
const names = Object.fromEntries(tools.map(([key,label])=>[key,label]))
names.cut = 'Seleção'
const maxText = 2000
const defaults:Ink = { color:'#ff5248',border:'#000000',stroke:5,size:38,font:'sans-serif',bold:true,text:'Seu texto',outline:2,fill:false }
const origin = { x:0, y:0 }
type History = { past:Painting[]; now:Painting; future:Painting[]; group?:string; time?:number }
type Drag = { point:Point; mode:'draw'|'move'|'pan'|'select'|'crop'|'resize'; original?:Rect; pan:Point; item?:Layer; index?:number; result?:Painting }
function textLayer(layer:Layer):Layer {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = textFont(layer)
  const measure = (s:string)=>ctx.measureText(s).width
  const lines = textLines(layer.text,layer.wrap,measure)
  const width = layer.wrap ?? Math.ceil(Math.max(10,...lines.map(measure)))
  const height = Math.ceil(lines.length*layer.size*1.2)
  const {x,y,height:old} = layer.box
  return {...layer,lines,box:{ x,y:layer.caption==='bottom'?y+old-height:y,width,height }}
}
const inside = (p:Point,r:Rect,pad=0) => p.x>=r.x-pad && p.x<=r.x+r.width+pad && p.y>=r.y-pad && p.y<=r.y+r.height+pad
function selectBox(item:Layer) { return transformBox(item.box,item.transform) }
function withLayer(doc:Painting,layer:Layer,index?:number) {
  const layers = [...doc.layers]
  layers[index ?? layers.length] = layer
  return { ...doc,layers }
}
const accepts = 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp'
const layerName = (item:Layer) => (item.kind==='text'?item.text:item.image?.name) || names[item.kind]

function NumberField({label,value,onChange,max=16384,min=1}:{ label:string;value:number;onChange:(n:number)=>void;max?:number;min?:number }) {
  const [draft,setDraft] = useState<string>()
  return <label>{label}<input type="number" min={min} max={max} value={draft ?? Math.round(value)} onFocus={e=>e.target.select()}
    onChange={e=>{
      setDraft(e.target.value)
      const n = Math.round(e.target.valueAsNumber)
      if (n>=min && n<=max) onChange(n)
    }} onBlur={()=>setDraft(undefined)} onKeyDown={e=>{ if (e.key==='Enter') e.currentTarget.blur() }}/></label>
}

export const ImageEditor = memo(function ImageEditor({ref,source,onChange,error,busy,prefs,active:visible,compare}:EditorProps) {
  const start = useMemo(()=>original(source.width,source.height),[source.width,source.height])
  const [history,setHistory] = useState<History>({ past:[],now:start,future:[] })
  const [preview,setPreview] = useState<Painting>()
  const { now,past,future } = history
  const [montage,setMontage] = useState<Montage>()
  const [paper,setPaper] = useState({width:source.width,height:source.height,center:true})
  const [lockedLayer,lockLayer] = useState(true)
  const layout = useMemo(()=>montage && arrange(now,montage),[now,montage])
  const doc = layout ?? preview ?? now
  const { view,width,height } = doc
  const [tool,setTool] = useState<Tool>('select')
  const [index,setIndex] = useState<number>()
  const chosen = index!==undefined ? doc.layers[index] : undefined
  const [crop,setCrop] = useState<Rect>()
  const [ratio,setRatio] = useState(0)
  const [lock,setLock] = useState(true)
  const [zoom,setZoom] = useState(0)
  const [pan,setPan] = useState(origin)
  const [viewport,setViewport] = useState({width:720,height:480})
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const insert = useRef<HTMLInputElement>(null)
  const addFiles = useRef<HTMLInputElement>(null)
  const properties = useRef<HTMLElement>(null)
  const caption = useRef<HTMLTextAreaElement>(null)
  const drag = useRef<Drag|null>(null)
  const hand = useRef(false)
  const [inks,setInks] = useState<Partial<Record<Tool,Ink>>>({})
  const inkFor = (tool:Tool):Ink => inks[tool] ?? { ...defaults, size:clamp(Math.round(view.width/14),12,256),
    color:tool==='marker'?'#ffe25a':tool==='text'?'#ffffff':tool==='cover'?'#000000':defaults.color,
    stroke:tool==='marker'||tool==='eraser'?24:tool==='pixel'?14:tool==='blur'?8:defaults.stroke }
  const ink:Ink = chosen ?? inkFor(tool)
  const stacked = compare && viewport.width<560
  const availableWidth = (viewport.width-26)/(compare&&!stacked?2:1)
  const availableHeight = (viewport.height-(stacked?90:compare?52:62))/(stacked?2:1)
  const scale = (!compare && zoom) || Math.min(2,Math.max(1,availableWidth)/width,Math.max(1,availableHeight)/height)
  const sx = scale*width/view.width, sy = scale*height/view.height
  const { ready,render } = usePainting(source.url,canvas,doc,Math.min(1,scale*devicePixelRatio,2560/Math.max(width,height)),error,visible)
  const frame = tool==='crop' ? crop : chosen && !chosen.hidden ? selectBox(chosen) : undefined
  const active = chosen?.kind ?? tool
  const resizable = chosen && chosen.box.width>0 && chosen.box.height>0

  useEffect(()=>{
    if (!visible) {
      hand.current = false
      end()
      return
    }
    const observer = new ResizeObserver(([{target}])=>{
      const {clientWidth:width,clientHeight:height} = target
      if (width && height) setViewport(v=>v.width===width && v.height===height ? v : {width,height})
    })
    observer.observe(stage.current!)
    return ()=>observer.disconnect()
  },[visible])
  const change = useRef(onChange)
  change.current = onChange
  useEffect(()=>{
    const {width,height} = layout ?? now
    const scale = Math.min(1,(prefs.maxWidth || width)/width,(prefs.maxHeight || height)/height)
    const bytes = !layout && now===start && prefs.format===source.format ? source.size*(prefs.format==='png'?1:prefs.quality/90) :
      width*height*(prefs.format==='png'?2.1:(prefs.format==='jpg'?0.5:0.37)*prefs.quality/90)
    const estimate = Math.max(1,Math.round(bytes*scale*scale))
    change.current({ width,height,undo:!!past.length||!!layout,redo:!!future.length&&!layout,dirty:!!layout||now!==start,duration:0,fps:0,estimate })
  },[history,start,layout,prefs.format,prefs.quality,prefs.maxWidth,prefs.maxHeight,source.size,source.format])

  function commit(value:Painting,group?:string) {
    setHistory(h=>{
      const merge = group && group===h.group && Date.now()-(h.time??0)<900
      return { past:merge?h.past:[...h.past.slice(-59),h.now],now:value,future:[],group,time:Date.now() }
    })
  }
  function choose(next:Tool) {
    drag.current = null
    setPreview(undefined)
    setIndex(undefined)
    setCrop(undefined)
    setMontage(undefined)
    properties.current?.scrollTo(0,0)
    setTool(next)
    if (next==='image') insert.current?.click()
    if (next==='resize') setPaper({width:now.width,height:now.height,center:true})
    if (next==='meme') meme()
    if (next==='join') startMontage()
  }
  function activateTool(next:Tool) {
    if (montage && (next==='join' || !confirm('Descartar a montagem sem aplicar?'))) return
    choose(next)
  }
  function fit() { setZoom(0); setPan(origin) }
  useImperativeHandle(ref,()=>({
    reset() { choose('select'); fit(); setHistory({now:start,past:[],future:[]}) },
    undo() { if (montage) choose('select'); else if (past.length) { choose('select');setHistory({past:past.slice(0,-1),now:past.at(-1)!,future:[now,...future]}) } },
    redo() { if (!montage && future.length) { choose('select');setHistory({past:[...past,now],now:future[0],future:future.slice(1)}) } },
    insertImage(file) { if (visible && !busy) void pasteImages([file]) },
    insertImages(files:File[]) { if (visible && !busy) void pasteImages(files) },
    insertText(text) { if (visible && !busy && text.trim()) pasteText(text.replace(/\r\n?/g,'\n')) },
    render:(options,progress,signal)=>layout ? Promise.reject(Error('Aplique a montagem antes de exportar.')) : render(now,options,progress,signal),
  }))
  function put(item:Layer) { commit(withLayer(now,item)); setIndex(now.layers.length) }
  function update(item:Layer,group?:string) { commit(withLayer(now,item,index),group && group+index) }
  function remove() { commit({...now,layers:now.layers.filter((_,i)=>i!==index)});setIndex(undefined) }
  function selectLayer(i:number) { choose('select'); setIndex(i) }
  function duplicate() {
    if (!chosen) return
    const source = chosen.kind==='cut' ? {...chosen,origin:selectBox(chosen),copy:true} : chosen
    const copy = move({...source,caption:undefined,hidden:false},10,10)
    choose('select')
    put(copy)
  }
  function order(from:number,to:number) {
    if (from===to) return
    commit({...now,layers:reorder(now.layers,from,to)})
    selectLayer(to)
  }
  function style(changes:Partial<Ink>) {
    const values = { ...ink,...changes }
    const next = chosen && {...chosen,...changes}
    if (next) update(next.kind==='text'?textLayer(next):next,Object.keys(changes)[0])
    const { color,stroke,font,size,text,bold,outline,border,fill,align,shadow,background } = values
    if (!chosen?.caption) setInks({...inks,[active]:{color,stroke,font,size,text,bold,outline,border,fill,align,shadow,background}})
  }
  function cropNow() {
    if (!crop?.width || !crop.height) return
    commit(reframe(now,crop)); choose('select'); fit()
  }
  function resize(dimension:'width'|'height',value:number,locked=lock) {
    const w = dimension==='width' ? value : locked ? Math.round(value*view.width/view.height) : width
    const h = dimension==='height' ? value : locked ? Math.round(value*view.height/view.width) : height
    if (w*h>64_000_000 || w>16384 || h>16384) return error('Máximo de 64 MP e 16.384 px por lado.')
    commit({...now,width:Math.max(1,w),height:Math.max(1,h)},'resize')
  }
  function centered({width,height}:Pick<Rect,'width'|'height'>):Rect {
    return {x:Math.round((view.width-width)/2),y:Math.round((view.height-height)/2),width,height}
  }
  function addText(style:Ink,p:Point) {
    return textLayer({...style,kind:'text',box:{...p,width:0,height:0},transform:identity})
  }
  function pasteText(text:string) {
    if (montage) return error('Aplique a montagem antes de inserir texto.')
    if (text.length>maxText) return error('Cole um trecho de até 2.000 caracteres.')
    const style = {...inkFor('text'),text}
    let item = addText(style,origin)
    const scale = Math.min(view.width*.9/item.box.width,view.height*.9/item.box.height)
    if (scale<1) item = addText({...style,size:Math.max(1,Math.floor(style.size*scale)),outline:Math.round(style.outline*scale)},origin)
    choose('select')
    put({...item,box:centered(item.box)})
  }
  function meme(selected:'top'|'bottom'='top') {
    const layers = now.layers.slice()
    const w = now.view.width, h = now.view.height
    const size = clamp(Math.round(Math.min(w*.085,h*.13)),1,1024)
    const margin = Math.max(1,Math.round(h*.04))
    for (const caption of ['top','bottom'] as const) {
      if (layers.some(layer=>layer.caption===caption)) continue
      const y = caption==='bottom' ? h-margin : margin
      layers.push(textLayer({...defaults,kind:'text',caption,transform:identity,
        text:caption==='bottom'?'TEXTO INFERIOR':'TEXTO SUPERIOR',font:'Impact',size,color:'#ffffff',
        outline:Math.max(1,Math.round(size*.065)),align:'center',wrap:w*.94,box:{x:w*.03,y,width:0,height:0}}))
    }
    if (now.layers.length!==layers.length) commit({...now,layers})
    setIndex(layers.findIndex(layer=>layer.caption===selected))
    setTool('select')
    requestAnimationFrame(()=>caption.current?.select())
  }
  function resizePaper() {
    const {width,height,center} = paper
    if (width*height>64_000_000) return error('Use até 64 MP na área de trabalho.')
    const w = Math.max(1,Math.round(width*view.width/now.width))
    const h = Math.max(1,Math.round(height*view.height/now.height))
    const x = center ? Math.round((view.width-w)/2) : 0
    const y = center ? Math.round((view.height-h)/2) : 0
    commit({...reframe(now,{x,y,width:w,height:h}),width,height})
    fit()
  }
  function startMontage() {
    const items = now.layers.filter(layer=>layer.kind==='image')
    if (!now.detached) {
      const image:Picture = {id:'source',name:source.name,width:now.view.width,height:now.view.height,base:now.base}
      items.unshift({...defaults,image,kind:'image',box:now.view,transform:identity})
    }
    const width = Math.max(32,Math.min(16384,now.width))
    const height = Math.max(32,Math.min(Math.floor(64_000_000/width),now.height))
    setMontage({layout:'row',columns:2,gap:Math.round(Math.min(width,height)*.02),align:.5,
      background:now.background??'#181b21',proportional:true,width,height,items})
    fit()
  }
  function modifyMontage(patch:Partial<Montage>) {
    if (!montage) return
    const next = {...montage,...patch}
    if (next.width*next.height>64_000_000) return error('A montagem aceita até 64 megapixels.')
    setMontage(next)
  }
  function applyMontage() {
    if (!layout || !montage || montage.items.length<2) return
    commit(layout)
    selectLayer(montage.items.length-1)
    fit()
  }
  function adjustSize(layer:Layer,rect:Rect) {
    const result = resizeLayer(layer,rect)
    return result.kind==='text' ? textLayer(result) : result
  }
  function layerSize(axis:'width'|'height',n:number) {
    if (!chosen) return
    const box = selectBox(chosen)
    const scale = n/box[axis]
    const width = axis==='width' ? n : lockedLayer ? Math.max(1,Math.round(box.width*scale)) : box.width
    const height = axis==='height' ? n : lockedLayer ? Math.max(1,Math.round(box.height*scale)) : box.height
    update(adjustSize(chosen,{...box,width,height}),'box')
  }
  const addImages = useEventCallback((pictures:Picture[])=>{
    if (busy) return error('Aguarde o fim da exportação para inserir imagens.')
    const layers = pictures.map((image,i):Layer=>{
      const zoom = Math.min(1,view.width*.7/image.width,view.height*.7/image.height)
      const box = centered({width:Math.max(1,Math.round(image.width*zoom)),height:Math.max(1,Math.round(image.height*zoom))})
      const offset = Math.min(i,5)*Math.round(Math.min(view.width,view.height)*.02)
      return {...defaults,kind:'image',image,transform:identity,box:{...box,x:box.x+offset,y:box.y+offset}}
    })
    if (montage) {
      if (montage.items.length+layers.length>32) return error('Combine até 32 imagens de cada vez.')
      return modifyMontage({items:[...montage.items,...layers]})
    }
    commit({...now,layers:[...now.layers,...layers]})
    selectLayer(now.layers.length+layers.length-1)
  })
  async function pasteImages(files:File[]) {
    if (!files.length) return
    if (files.length>32 || files.reduce((sum,file)=>sum+file.size,0)>128*1024*1024) return error('Insira até 32 imagens e 128 MiB por vez.')
    try {
      const pictures:Picture[] = []
      for (const file of files) {
        if (!accepts.split(',').includes(file.type) || file.size>32*1024*1024) throw Error()
        const bitmap = await createImageBitmap(file)
        const {width,height} = bitmap
        bitmap.close()
        if (!stage.current) return
        if (width*height>64_000_000 || Math.max(width,height)>16384) throw Error()
        pictures.push({id:crypto.randomUUID(),file,name:file.name,width,height})
      }
      addImages(pictures)
    } catch { error('Escolha imagens válidas de até 32 MiB, 64 MP e 16.384 px por lado.') }
  }

  function point(e:PointerEvent) {
    const rect = canvas.current!.getBoundingClientRect()
    return { x:clamp(Math.round((e.clientX-rect.left)/sx),0,view.width),
      y:clamp(Math.round((e.clientY-rect.top)/sy),0,view.height) }
  }
  function begin(e:PointerEvent<HTMLDivElement>) {
    if (compare || busy || !ready || e.button>1 || drag.current || (e.target as Element).closest('button')) return
    e.currentTarget.focus()
    const p = point(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    const base = { point:p,pan }
    if (e.button===1 || hand.current || tool==='pan') {
      drag.current = {...base,point:{x:e.clientX,y:e.clientY},mode:'pan'}
      return
    }
    if (tool==='resize'||tool==='adjust'||tool==='image'||tool==='join'||tool==='meme') return
    const handle = (e.target as HTMLElement).dataset.corner
    if (frame && handle) {
      base.point = {x:frame.x+(handle.includes('w')?frame.width:0),y:frame.y+(handle.includes('n')?frame.height:0)}
      drag.current = {...base,mode:tool==='crop'?'crop':'resize',item:chosen,index}
      return
    }
    if (tool==='crop') {
      drag.current = { ...base,mode:'crop',original:!handle && crop && inside(p,crop)?crop:undefined }
      return
    }
    if (tool==='select' || tool==='text') {
      if (chosen && frame && inside(p,frame)) {
        drag.current = {...base,mode:'move',item:chosen,index}
        return
      }
      let hit = now.layers.length-1
      for (; hit>=0; hit--) {
        const item = now.layers[hit]
        if (!item.hidden && (tool==='select'||item.kind==='text') && inside(p,selectBox(item),5/sx)) break
      }
      if (hit>=0) {
        setIndex(hit)
        drag.current = {...base,mode:'move',item:now.layers[hit],index:hit}
        return
      }
      if (tool==='text') {
        put(addText(inkFor('text'),p))
        caption.current?.select()
        return
      }
      setIndex(undefined)
      drag.current = {...base,mode:'select'}
      return
    }
    setIndex(undefined)
    const points = ['pen','eraser','marker','arrow','line'].includes(tool) ? [p] : undefined
    const item:Layer = {...inkFor(tool),kind:tool,box:region(p,p),transform:identity,points}
    drag.current = {...base,mode:'draw',item,result:points?withLayer(now,item):undefined}
  }
  function track(e:PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state) return
    const from = state.point
    if (state.mode==='pan') {
      setPan({x:state.pan.x+e.clientX-from.x,y:state.pan.y+e.clientY-from.y})
      return
    }
    const p = point(e)
    const dx = p.x-from.x, dy = p.y-from.y
    const box = region(from,p,e.shiftKey?1:0)
    const layer = state.item!
    switch (state.mode) {
      case 'crop': {
        const r = state.original
        setCrop(r ? {...r,x:clamp(r.x+dx,0,view.width-r.width),y:clamp(r.y+dy,0,view.height-r.height)}
          : region(from,p,e.shiftKey ? view.width/view.height : ratio))
        return
      }
      case 'move':
        state.result = dx || dy ? withLayer(now,move(layer,dx,dy),state.index) : undefined
        break
      case 'resize': {
        const before = selectBox(layer)
        const size = (layer.image || layer.kind==='text') && lockedLayer && !e.shiftKey ? region(from,p,before.width/before.height) : box
        if (!size.width || !size.height) return
        state.result = withLayer(now,adjustSize(layer,size),state.index)
        break
      }
      case 'select':
        setCrop(box)
        state.result = box.width && box.height ? withLayer(now,{...defaults,kind:'cut',box,origin:box,transform:identity}) : undefined
        return
      case 'draw': {
        if (layer.points && layer.kind!=='arrow' && layer.kind!=='line') {
          const old = layer.box
          const x = Math.min(old.x,p.x), y = Math.min(old.y,p.y)
          state.item = {...layer,box:{x,y,width:Math.max(old.x+old.width,p.x)-x,height:Math.max(old.y+old.height,p.y)-y},points:[...layer.points,p]}
        } else state.item = {...layer,box,points:layer.points?[from,p]:undefined}
        state.result = withLayer(now,state.item)
      }
    }
    setPreview(state.result)
  }
  function end(cancel=false) {
    const state = drag.current
    if (!state) return
    drag.current = null
    setPreview(undefined)
    if (state.mode==='select') setCrop(undefined)
    if (cancel || !state.result) return
    const layer = state.item
    if (state.mode==='draw' && layer && !layer.points && (!layer.box.width || !layer.box.height)) return
    commit(state.result)
    if (state.mode==='select' || state.mode==='draw') setIndex(now.layers.length)
  }
  function zoomBy(factor:number) { setZoom(clamp(scale*factor,0.01,16)) }

  const keys = useEventCallback((e:KeyboardEvent)=>{
    if (!visible || busy || compare) return
    const target = e.target instanceof Element ? e.target : null
    if (!target || (target!==document.body && !stage.current?.closest('.media-editor')?.contains(target))) return
    if (e.defaultPrevented || target.closest('textarea,input,select,[contenteditable]') || e.altKey) return
    if (e.ctrlKey || e.metaKey) {
      if (chosen && e.key.toLowerCase()==='d') {
        duplicate(); e.preventDefault(); e.stopPropagation()
      }
      return
    }
    const shortcut = tools.find(t=>t[3]===e.key.toUpperCase())
    if (shortcut) activateTool(shortcut[0])
    else if (e.key===' ' && !target.closest('button')) hand.current = true
    else if (e.key==='Enter' && !target.closest('button') && tool==='crop' && crop) cropNow()
    else if (e.key==='Enter' && !target.closest('button') && montage) applyMontage()
    else if (e.key==='Delete' && chosen) remove()
    else if (['+','=','-'].includes(e.key)) zoomBy(e.key==='-'?0.8:1.25)
    else if (e.key==='0') fit()
    else if (chosen && ['ArrowUp','ArrowLeft','ArrowRight','ArrowDown'].includes(e.key)) {
      const step = e.shiftKey?10:1
      update(move(chosen,e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,
        e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0),'nudge')
    } else return
    e.preventDefault()
    e.stopPropagation()
  })
  useEffect(()=>{
    if (!visible) return
    function up(e:KeyboardEvent) { if (e.key===' ') hand.current=false }
    window.addEventListener('keydown',keys,true)
    window.addEventListener('keyup',up)
    return ()=>{ window.removeEventListener('keydown',keys,true);window.removeEventListener('keyup',up) }
  },[visible,keys])
  const box = frame ?? (tool==='select'?crop:undefined)
  const visual = chosen && selectBox(chosen)
  const orderDrag = useRef<number>(-1)
  function reorderProps(i:number) {
    return {
      draggable:true,
      onDragStart:(e:React.DragEvent)=>{ orderDrag.current=i; e.dataTransfer.effectAllowed='move' },
      onDragOver:(e:React.DragEvent)=>{ if (orderDrag.current!==-1) e.preventDefault() },
      onDrop:(e:React.DragEvent)=>{
        const from = orderDrag.current
        if (from===-1) return
        orderDrag.current=-1
        e.preventDefault(); e.stopPropagation()
        if (montage) modifyMontage({items:reorder(montage.items,from,i)})
        else order(from,i)
      },
      onDragEnd:()=>{ orderDrag.current=-1 },
    }
  }
  return <>
    <aside className="me-tools paint-tools">
      {tools.map(([key,label,path,shortcut])=><button key={key} title={key==='resize'?'Redimensionar, girar e espelhar':
        key==='join'?'Juntar imagens':key==='meme'?'Criar meme':label+(shortcut?' ('+shortcut+')':'')}
        className={(key==='meme'?chosen?.caption:tool===key&&!chosen?.caption)?'active':''} onClick={()=>activateTool(key)}>
        <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden><path d={path}/></svg>
        {label}
      </button>)}
      <input ref={insert} hidden type="file" multiple accept={accepts}
        onChange={e=>{ void pasteImages(Array.from(e.target.files??[]));e.target.value='' }}/>
    </aside>
    <div className={'me-stage paint-stage paint-'+tool+(compare?' paint-compare':'')+(stacked?' stacked':'')} ref={stage} tabIndex={-1}
      onWheel={e=>!compare && zoomBy(e.deltaY>0?0.875:1.143)} onPointerDown={begin} onPointerMove={track}
      onPointerUp={()=>end()} onPointerCancel={()=>end(true)}>
      {compare && <>
        <span className="paint-before">Original</span>
        <span className="paint-after">Edição</span>
        <div className="paint-original"><img alt="Original" draggable={false} src={source.url}/></div>
      </>}
      <div className="paint-paper" style={{width:width*scale,height:height*scale,transform:compare?undefined:'translate('+pan.x+'px,'+pan.y+'px)'}}>
        <canvas className="paint-board" ref={canvas}/>
        {!compare && box && <div className={'paint-selection'+(tool==='crop'?' paint-mask':'')}
          style={{ left:box.x*sx,top:box.y*sy,width:Math.max(1,box.width*sx),height:Math.max(1,box.height*sy) }}>
          {(tool==='crop' || resizable) && ['nw','ne','sw','se'].map(corner=><i key={corner} data-corner={corner}/>)}
        </div>}
      </div>
      {!ready && <span>Preparando imagem…</span>}
      {!compare && <div className="paint-zoom">
        <button title="Diminuir (−)" onClick={()=>zoomBy(0.8)}>−</button>
        <button title="Tamanho real" onClick={()=>{setZoom(1);setPan(origin)}}>{Math.round(scale*100)}%</button>
        <button title="Ampliar (+)" onClick={()=>zoomBy(1.25)}>+</button>
        <button title="Ajustar à área (0)" onClick={fit}>Encaixar</button>
      </div>}
    </div>
    <aside ref={properties} className="me-props paint-props">
      <h2>{montage?'Juntar imagens':chosen?.caption?'Meme':chosen?.image?'Imagem':names[active]}</h2>
      {montage && <>
        <input hidden className="paint-files" ref={addFiles} type="file" multiple accept={accepts}
          onChange={e=>{void pasteImages(Array.from(e.target.files??[])); e.target.value=''}}/>
        <button onClick={()=>addFiles.current?.click()}>+ Adicionar imagens…</button>
        <div className="paint-order">
          {montage.items.map((item,i)=><div key={i} {...reorderProps(i)}>
            <span title={item.image!.name}>{i+1}. {item.image!.name}</span>
            <button title="Mover para cima" disabled={!i} onClick={()=>modifyMontage({items:reorder(montage.items,i,i-1)})}>↑</button>
            <button title="Mover para baixo" disabled={i===montage.items.length-1}
              onClick={()=>modifyMontage({items:reorder(montage.items,i,i+1)})}>↓</button>
            <button title="Retirar da montagem" disabled={montage.items.length===1}
              onClick={()=>modifyMontage({items:montage.items.filter((_,n)=>n!==i)})}>×</button>
          </div>)}
        </div>
        <label>Layout<select aria-label="Layout" value={montage.layout} onChange={e=>modifyMontage({layout:e.target.value as Montage['layout']})}>
          <option value="row">Horizontal</option><option value="column">Vertical</option><option value="grid">Grade</option>
        </select></label>
        {montage.layout==='grid' && <NumberField label="Colunas" max={32} value={montage.columns} onChange={columns=>modifyMontage({columns})}/>}
        <NumberField label="Espaçamento" min={0} max={2048} value={montage.gap} onChange={gap=>modifyMontage({gap})}/>
        <label>Alinhar<select value={montage.align} onChange={e=>modifyMontage({align:+e.target.value})}>
          <option value={0}>Início</option><option value={.5}>Centro</option><option value={1}>Fim</option>
        </select></label>
        <label><input type="checkbox" checked={montage.proportional} onChange={e=>modifyMontage({proportional:e.target.checked})}/>Manter proporção</label>
        <NumberField label="Largura" min={32} value={montage.width} onChange={width=>modifyMontage({width})}/>
        <NumberField label="Altura" min={32} value={montage.height} onChange={height=>modifyMontage({height})}/>
        <label><input type="checkbox" checked={!!montage.background} onChange={e=>modifyMontage({background:e.target.checked?'#181b21':undefined})}/>
          Fundo{montage.background && <input type="color" aria-label="Cor do fundo" value={montage.background} onChange={e=>modifyMontage({background:e.target.value})}/>}</label>
        <button className="primary" disabled={montage.items.length<2} onClick={applyMontage}>Aplicar montagem</button>
        <button onClick={()=>choose('select')}>Cancelar</button>
      </>}
      {tool==='select' && !chosen && <p>Arraste um elemento ou marque uma região para mover. Use as setas para ajustar a posição. Cole imagens e textos com Ctrl+V.</p>}
      {tool==='pan' && <p>Arraste para mover a tela. Use a roda para ampliar ou reduzir.</p>}
      {tool==='image' && <button onClick={()=>insert.current?.click()}>Escolher imagem…</button>}
      {tool==='crop' && <>
        <label>Proporção<select value={ratio} onChange={e=>{
          const value = Number(e.target.value)
          setRatio(value)
          const box = region(origin,{x:view.width,y:view.height},value)
          setCrop({...box,x:Math.round((view.width-box.width)/2),y:Math.round((view.height-box.height)/2)})
        }}>
          <option value={0}>Livre</option>
          {[[1,1],[4,3],[3,4],[16,9],[9,16],[3,2],[2,3]].map(([w,h])=><option key={w+'/'+h} value={w/h}>{w}∶{h}</option>)}
        </select></label>
        <p>Arraste na imagem para marcar a área. Ajuste pelos cantos.</p>
        {crop && <strong>{crop.width} × {crop.height} px</strong>}
        <button disabled={!crop?.width || !crop.height} className="primary" onClick={cropNow} title="Aplicar recorte (Enter)">Aplicar recorte</button>
        <button onClick={()=>setCrop(undefined)}>Limpar seleção</button>
      </>}
      {tool==='resize' && <>
        <NumberField label="Largura" value={width} onChange={value=>resize('width',value)}/>
        <NumberField label="Altura" value={height} onChange={value=>resize('height',value)}/>
        <label><input type="checkbox" checked={lock} onChange={e=>{setLock(e.target.checked);if(e.target.checked) resize('width',width,true)}}/> Manter proporção</label>
        <h2>Rotação</h2>
        <div className="paint-row">
          <button onClick={()=>commit(reframe(now,'left'))}>↶ 90°</button>
          <button onClick={()=>commit(reframe(now,'right'))}>↷ 90°</button>
        </div>
        <h2>Espelhar</h2>
        <button onClick={()=>commit(reframe(now,'flipX'))}>Horizontal</button>
        <button onClick={()=>commit(reframe(now,'flipY'))}>Vertical</button>
        <h2>Área de trabalho</h2>
        <NumberField label="Largura da tela" value={paper.width} onChange={width=>setPaper({...paper,width})}/>
        <NumberField label="Altura da tela" value={paper.height} onChange={height=>setPaper({...paper,height})}/>
        <label><input type="checkbox" checked={paper.center} onChange={e=>setPaper({...paper,center:e.target.checked})}/>Centralizar conteúdo</label>
        <button disabled={paper.width===width && paper.height===height} onClick={resizePaper}>Aplicar área</button>
        <label><input type="checkbox" checked={!!now.background} onChange={e=>commit({...now,background:e.target.checked?'#ffffff':undefined})}/>
          Fundo{now.background && <input type="color" aria-label="Cor do fundo" value={now.background} onChange={e=>commit({...now,background:e.target.value},'bg')}/>}</label>
      </>}
      {tool==='adjust' && <>
        {(['brightness','contrast','saturation'] as const).map((key,i)=><div key={key}>
          <label>{['Brilho','Contraste','Saturação'][i]} <output>{doc[key]}%</output></label>
          <input type="range" min="0" max="200" value={doc[key]} onChange={e=>commit({...now,[key]:+e.target.value},key)}/>
        </div>)}
        <button onClick={()=>commit({...now,brightness:100,contrast:100,saturation:100})}>Zerar ajustes</button>
      </>}
      {active==='text' && <>
        {!chosen && <p>Clique para inserir ou editar o texto.</p>}
        {chosen?.caption && <div className="paint-row">
          {(['top','bottom'] as const).map(key=><button key={key} className={chosen.caption===key?'active':''}
            onClick={()=>{
              const i = now.layers.findIndex(layer=>layer.caption===key)
              if (i>=0) selectLayer(i)
              else meme(key)
              caption.current?.select()
            }}>{key==='top'?'Superior':'Inferior'}</button>)}
        </div>}
        <textarea ref={caption} aria-label="Texto" maxLength={maxText} value={ink.text} onChange={e=>style({text:e.target.value})}/>
        <label>Fonte<select value={ink.font} onChange={e=>style({font:e.target.value})}>
          {['sans-serif','serif','monospace','Impact','Arial','Verdana','Georgia','Adwaita Sans','JetBrainsMono Nerd Font','cursive'].map(v=><option key={v}>{v}</option>)}
        </select></label>
        <NumberField label="Tamanho" max={1024} value={ink.size} onChange={size=>style({size})}/>
        <label>Alinhar<select value={ink.align??'left'} onChange={e=>style({align:e.target.value as Ink['align']})}>
          <option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option>
        </select></label>
        <div className="paint-checks">
          <label><input type="checkbox" checked={ink.bold} onChange={e=>style({bold:e.target.checked})}/> Negrito</label>
          <label><input type="checkbox" checked={!!ink.shadow} onChange={e=>style({shadow:e.target.checked})}/> Sombra</label>
        </div>
        <label><input type="checkbox" checked={!!ink.background} onChange={e=>style({background:e.target.checked?'#000000':undefined})}/> Fundo
          {ink.background && <input type="color" aria-label="Fundo do texto" value={ink.background} onChange={e=>style({background:e.target.value})}/>}</label>
        <NumberField label="Contorno" min={0} max={100} value={ink.outline} onChange={outline=>style({outline})}/>
        {!!ink.outline && <label>Cor do contorno<input type="color" value={ink.border} onChange={e=>style({border:e.target.value})}/></label>}
      </>}
      {['pen','eraser','marker','rectangle','ellipse','line','arrow','pixel','blur'].includes(active) &&
        <NumberField label={active==='pixel'?'Bloco':active==='blur'?'Raio':'Espessura'} value={ink.stroke} max={512} onChange={stroke=>style({stroke})}/>}
      {['pen','text','marker','rectangle','ellipse','line','arrow','cover'].includes(active) && <>
        <label>Cor<input type="color" value={ink.color} onChange={e=>style({color:e.target.value})}/></label>
        <div className="paint-row">
          {['#ffffff','#000000','#ff5248','#ffce4b','#69c97a','#469aff'].map(color=>
            <button key={color} title={color} className="paint-swatch" style={{background:color}} onClick={()=>style({color})}/>)}
        </div>
      </>}
      {(active==='rectangle'||active==='ellipse') && <>
        <label><input type="checkbox" checked={ink.fill} onChange={e=>style({fill:e.target.checked})}/> Preencher</label>
        <p>Segure Shift para desenhar {active==='ellipse'?'um círculo':'um quadrado'}.</p>
      </>}
      {chosen && visual && index!==undefined && <>
        <label>Opacidade <output>{Math.round((chosen.opacity??1)*100)}%</output></label>
        <input aria-label="Opacidade" type="range" min="0" max="100" value={Math.round((chosen.opacity??1)*100)}
          onChange={e=>update({...chosen,opacity:+e.target.value/100},'opacity')}/>
        <details className="paint-geometry">
          <summary>Posição e tamanho</summary>
          <NumberField label="X" min={-16384} value={visual.x} onChange={x=>update(move(chosen,x-visual.x,0),'x')}/>
          <NumberField label="Y" min={-16384} value={visual.y} onChange={y=>update(move(chosen,0,y-visual.y),'y')}/>
          {resizable && <>
            <NumberField label="Largura" value={visual.width} onChange={width=>layerSize('width',width)}/>
            <NumberField label="Altura" value={visual.height} onChange={height=>layerSize('height',height)}/>
            <label><input type="checkbox" checked={lockedLayer} onChange={e=>lockLayer(e.target.checked)}/>Manter proporção</label>
          </>}
        </details>
        <div className="paint-row paint-layer-actions">
          <button onClick={()=>order(index,index+1)} disabled={index===now.layers.length-1} title="Trazer para frente">↑</button>
          <button onClick={()=>order(index,index-1)} disabled={!index} title="Enviar para trás">↓</button>
          <button onClick={duplicate} title="Duplicar camada (Ctrl+D)">Duplicar</button>
          <button onClick={remove} title="Excluir elemento (Delete)">Excluir</button>
        </div>
      </>}
      {!montage && !!doc.layers.length && <div className="paint-layers">
        <h2>Camadas · {doc.layers.length}</h2>
        {doc.layers.map((item,i)=><div key={i} {...reorderProps(i)}>
          <button className={i===index?'active':''} title={layerName(item)} onClick={()=>selectLayer(i)}>{i+1} · {layerName(item)}</button>
          <input type="checkbox" title={item.hidden?'Mostrar camada':'Ocultar camada'} aria-label={'Mostrar camada '+(i+1)} checked={!item.hidden}
            onChange={()=>commit(withLayer(now,{...item,hidden:!item.hidden},i))}/>
        </div>).reverse()}
      </div>}
    </aside>
  </>
})
