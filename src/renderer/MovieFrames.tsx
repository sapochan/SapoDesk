import { memo, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import type { EditorProps } from './editor-types'
import type { Frames } from './movie'

export type FrameActions = {
  original:EditorProps['source']; order:Frames; images:string[]; selected:number[]
  choose:(indices:number[],cursor:number)=>void
  move:(indices:number[],before:number)=>void
  duplicate:()=>void; remove:()=>void; append:()=>void
}
type Props = Pick<EditorProps,'active'|'thumbnail'> & FrameActions & { current:number }
const step = 74

// Só os botões visíveis e seus vizinhos têm miniaturas. Uma solicitação de
// cada vez por aba; duplicar um quadro reutiliza a mesma miniatura.
export const MovieFrames = memo(function MovieFrames({order,images,selected,choose,move,current,original,active,thumbnail}:Props) {
  const strip = useRef<HTMLDivElement>(null)
  const [view,viewport] = useState({ first:0, count:12 })
  const [thumbs,cache] = useState(new Map<number,string>())
  const loading = useRef(false)
  const anchor = useRef(0)
  const moving = useRef<number[]>([])
  const [marker,dropAt] = useState<number>()
  const first = Math.max(0,view.first-2)
  const visible = order.slice(first,view.first+view.count+2)
  const requested = visible.find(f=>!images[f.index] && !thumbs.has(f.index))?.index
  useEffect(()=>{
    if (!active || loading.current || requested===undefined) return
    loading.current = true
    void thumbnail(original.frames![requested]).catch(()=>'').then(url=>{
      loading.current = false
      cache(previous=>{
        const next = new Map(previous)
        if (next.size >= 128) next.delete(next.keys().next().value!)
        next.set(requested,url)
        return next
      })
    })
  },[active,requested,thumbnail,original,thumbs])

  useLayoutEffect(()=>{
    if (!active) return
    const el = strip.current!
    function measure() {
      const first = Math.floor(el.scrollLeft/step)
      const count = Math.ceil(el.clientWidth/step)
      viewport(v=>v.first===first && v.count===count ? v : {first,count})
    }
    let pending = 0
    const observer = new ResizeObserver(()=>{
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(measure)
    })
    function wheel(e:WheelEvent) {
      if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || el.scrollWidth<=el.clientWidth) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    observer.observe(el)
    el.addEventListener('scroll',measure)
    el.addEventListener('wheel',wheel,{passive:false})
    measure()
    return ()=>{
      cancelAnimationFrame(pending)
      el.removeEventListener('wheel',wheel)
      el.removeEventListener('scroll',measure)
      observer.disconnect()
    }
  },[active])
  useLayoutEffect(()=>{
    const el = strip.current
    if (!active || !el || moving.current.length) return
    const x = current*step
    if (x < el.scrollLeft) el.scrollLeft = x
    if (x+step > el.scrollLeft+el.clientWidth) el.scrollLeft = x+step-el.clientWidth
  },[current,active,order.length])

  function select(i:number,range:boolean,toggle:boolean) {
    if (range) {
      const at = Math.min(order.length-1,anchor.current)
      choose(Array.from({length:Math.abs(i-at)+1},(_,n)=>Math.min(i,at)+n),i)
    } else {
      anchor.current = i
      if (!toggle) choose([i],i)
      else if (selected.includes(i) && selected.length>1) {
        const remaining = selected.filter(x=>x!==i)
        choose(remaining,remaining.at(-1)!)
      } else choose([...new Set([...selected,i])].sort((a,b)=>a-b),i)
    }
  }
  function position(e:DragEvent<HTMLDivElement>) {
    const el = e.currentTarget
    const x = e.clientX-el.getBoundingClientRect().left
    const target = Math.floor((el.scrollLeft+x)/step)
    return Math.min(order.length,Math.max(0,target>moving.current.at(-1)! ? target+1 : target))
  }
  function end() {
    moving.current = []
    dropAt(undefined)
  }
  return <div className="mv-frames mv-film" ref={strip} role="group" aria-label="Quadros da animação"
    onDragOver={e=>{
      if (!moving.current.length) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      dropAt(position(e))
    }} onDrop={e=>{
      if (!moving.current.length) return
      e.preventDefault()
      e.stopPropagation()
      move(moving.current,position(e))
      end()
    }} onDragEnd={end}>
    <div style={{width:step*order.length}}>
      {visible.map(({index,ms},offset)=>{
        const i = offset+first
        const url = images[index] || thumbs.get(index)
        return <button type="button" key={i} data-frame={i} draggable
          aria-label={'Quadro '+(i+1)+' · '+ms+' ms'} aria-current={current===i} aria-pressed={selected.includes(i)}
          title="Arraste para reordenar · Ctrl ou Shift para selecionar vários"
          onClick={e=>select(i,e.shiftKey,e.ctrlKey || e.metaKey)}
          onDragStart={e=>{
            moving.current = selected.includes(i) ? selected : [i]
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('application/x-sapo-frame',String(i))
          }} style={{left:i*step,width:step-4}}>
          {url && <img src={url} alt="" draggable={false} decoding="async" loading="lazy"/>}
          <span>{i+1}</span><small>{ms} ms</small>
        </button>
      })}
      {marker!==undefined && <i style={{left:marker*step}}/>}
    </div>
  </div>
})
