import { memo, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Movie, Overlay } from '../shared/editor'
import type { EditorProps } from './editor-types'
import { MoviePreview } from './MoviePreview'
import type { FrameActions } from './MovieFrames'
import { MovieTimeline, usePlayback } from './MovieTimeline'
import { aspectCrop, changeOrder, clamp, cropChange, dimensions, frameAt, frameTime, initialMovie, joinCuts,
  keptDuration, moveFrames, originalFrames, sequenceSource, whole, type Edit, type Frames, type Tool } from './movie'
import './movie.css'

const names:Record<Overlay['kind'],string> = {
  text:'Texto', box:'Tarja', blur:'Desfoque', pixel:'Pixelizar', rect:'Retângulo', ellipse:'Elipse', arrow:'Seta',
}
const icons:Record<Tool,string> = {
  'Trecho':'M4 4l16 16M4 20l16-16M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'Recorte':'M6 2v16h16M2 6h16v16M10 14l11-11',
  'Tamanho':'M3 11V3h8M3 3l7 7m4 4 7 7m0-8v8h-8',
  'Velocidade':'M3 18a10 10 0 1 1 18 0H3Zm9-4 5-7m-5 7h.1',
  'Áudio':'M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6m3-9q6 6 0 12',
  'Elementos':'M3 4h12v10H3zM12 14a5 5 0 1 0 3-3M7 7h4M9 7v5',
  'Animação':'M3 6h14l-3-3m3 3-3 3M21 18H7l3-3m-3 3 3 3M3 6v6m18 0v6',
}
const round = (n:number) => Math.round(n*1000)/1000

function NumberField({label, value, min, max, step=1, change}:{
  label:string; value:number; min:number; max:number; step?:number; change:(value:number)=>void
}) {
  const [draft,setDraft] = useState<string>()
  return <label>{label}<input type="number" aria-label={label} min={min} max={max} step={step}
    value={draft ?? round(value)} onChange={e => {
      const v = e.currentTarget.valueAsNumber
      setDraft(e.currentTarget.value)
      if (v >= min && v <= max) change(step===1 ? Math.round(v) : v)
    }}
    onBlur={() => setDraft(undefined)}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}/></label>
}

type History = { past:Movie[]; movie:Movie; future:Movie[]; group?:string; changed?:number }
export const MovieEditor = memo(function MovieEditor({ref, source:input, prefs, busy, active:visible, error, onChange,
  animation, extract, thumbnail, compare, addFrames, canDraft, canLibrary}:EditorProps) {
  const [original] = useState(() => initialMovie(input))
  const [{past,movie,future},history] = useState<History>({past:[], movie:original, future:[]})
  const source = useMemo(()=>sequenceSource(input,movie.order),[input,movie.order])
  const order = useMemo(()=>movie.order ?? originalFrames(input),[input,movie.order])
  // Os índices das imagens inseridas são estáveis, mesmo depois de desfazer.
  const [images,setImages] = useState<string[]>(()=>input.images ?? Array(order.length))
  const [selection,setSelection] = useState<number[]>([])
  const pendingFrame = useRef<number | undefined>(undefined)
  const [tool,setTool] = useState<Tool>(order.length ? 'Animação' : 'Trecho')
  const [ratio,setRatio] = useState(0)
  const [locked,lock] = useState(true)
  const [active,select] = useState(-1)
  const [previousVolume,setPreviousVolume] = useState(1)
  const gif = prefs.format === 'gif', animationOut = gif || prefs.format === 'webp'
  const fpsLimit = gif ? 50 : animationOut ? 100 : 120
  const rate = Math.min(fpsLimit,movie.fps || source.fps*movie.speed)
  const rounded = useMemo(()=>order.some(f=>f.ms<20 || f.ms%10!==0),[order])
  const animated = !!source.frames?.length
  const muted = !source.audio || !movie.volume || animationOut
  const player = usePlayback(source,movie,muted,busy || !visible,error)
  const {time,seek,pause} = player
  const {crop,width,height,start,end,rotate,speed,volume,overlays} = movie
  const available = keptDuration(movie) * (movie.bounce ? 2 : 1)
  const duration = available / speed
  const overlay = overlays[active]
  const compatible = !animationOut && prefs.format===source.format && !prefs.limit && !movie.remove.length && !rotate && !movie.flipX &&
    !movie.flipY && !overlays.length && width===source.width && height===source.height && crop.width===source.width &&
    crop.height===source.height && speed===1 && (volume===1 || volume===0) && movie.fps===0
  const current = frameAt(source,Math.min(time,source.duration-.00001))
  const selected = selection.includes(current) && selection.at(-1)!<order.length ? selection : [current]
  const record:Edit = (patch,group) => {
    const changed = performance.now()
    history(h => ({
      past: group && group === h.group && changed-h.changed! < 900 ? h.past : [...h.past.slice(-69),h.movie],
      movie:{...h.movie,...patch}, future:[], group, changed,
    }))
  }
  const edit:Edit = (patch,group) => { if (!busy) record(patch,group) }
  useLayoutEffect(()=>{
    if (!animated) return
    if (pendingFrame.current !== undefined) seek(frameTime(source,pendingFrame.current))
    else if (time>=source.duration) seek(frameTime(source,order.length-1))
    pendingFrame.current = undefined
  },[source])
  function replaceFrames(next:Frames, indices:number[], group?:string) {
    if (!next.length) return error('Mantenha pelo menos um quadro na animação.')
    if (next.length>20000 || next.reduce((n,f)=>n+f.ms,0)>86400000) return error('Limite de 20 mil quadros e 24 horas.')
    pause()
    setSelection(indices)
    pendingFrame.current = indices[0]
    record(changeOrder(source,movie,next),group)
  }
  function appendFrames(urls:string[]) {
    if (!animated || !urls.length) return
    const ms = clamp(Math.round(1000/input.fps),20,655350)
    const extra = urls.map((_,i)=>({index:images.length+i,ms}))
    setImages([...images,...urls])
    replaceFrames([...order,...extra], [order.length])
    setTool('Animação')
  }
  const frames:FrameActions | undefined = animated ? {
    original:input, order, images, selected,
    choose(indices,cursor) {
      seek(frameTime(source,cursor))
      setSelection(indices)
      if (tool!=='Elementos') setTool('Animação')
    },
    move(indices,before) {
      const next = moveFrames(order,indices,before)
      if (next.order.some((item,i)=>item!==order[i])) replaceFrames(next.order,next.selected)
    },
    remove() {
      const chosen = new Set(selected)
      const next = order.filter((_,i)=>!chosen.has(i))
      replaceFrames(next,[Math.min(selected[0],next.length-1)])
    },
    duplicate() {
      const after = selected.at(-1)!+1
      const next = order.slice()
      next.splice(after,0,...selected.map(i=>order[i]))
      replaceFrames(next,selected.map((_,i)=>after+i))
    },
    append() { pause(); addFrames() },
  } : undefined
  function deleteOverlay() {
    edit({overlays:overlays.filter((_,i)=>i!==active)})
    select(-1)
  }
  function deleteSelected() {
    if (tool==='Elementos' && overlay) deleteOverlay()
    else if (tool==='Animação') frames?.remove()
  }
  useImperativeHandle(ref,() => ({
    appendFrames,
    undo() {
      pause(); setSelection([])
      if (past.length) history({past:past.slice(0,-1),movie:past[past.length-1],future:[movie,...future]})
    },
    redo() {
      pause(); setSelection([])
      if (future.length) history({past:[...past,movie],movie:future[0],future:future.slice(1)})
    },
    reset() {
      seek(0)
      setRatio(0); setTool(animated ? 'Animação' : 'Trecho'); select(-1); setSelection([])
      history({past:[...past,movie],movie:original,future:[]})
    },
    movie:() => ({...movie,copy:movie.copy && compatible}),
  }))
  const notify = useEffectEvent(onChange)
  useEffect(() => {
    notify({width,height,duration,fps:rate,undo:!!past.length,redo:!!future.length,dirty:movie!==original,muted,copy:movie.copy && compatible})
  },[movie,muted,rate,compatible])

  function remove(a:number,b:number,reset:boolean) {
    const remove = joinCuts([...movie.remove,{start:a,end:b}])
    const next = {...movie,remove,...(reset ? {start:0,end:source.duration} : {})}
    if (keptDuration(next)<.001) return error('Mantenha pelo menos um quadro na edição.')
    if (remove.length>128) return error('Limite de 128 intervalos removidos.')
    edit(next)
    seek(b>=next.end ? next.start : b)
  }
  function resize(w:number,h:number,key?:string) {
    if (Math.round(w)*Math.round(h) > 32_000_000 || Math.max(w,h)>8192) return error('Use até 8192 px por lado e 32 megapixels.')
    edit({ width:Math.max(2,Math.round(w)),height:Math.max(2,Math.round(h)) },key)
  }
  function add(kind:Overlay['kind']) {
    if (overlays.length >= 24) return error('Limite de 24 elementos por edição.')
    const w = Math.max(2,Math.round(crop.width*.4)), h = Math.max(2,Math.round(crop.height*(kind==='text' ? .14 : .3)))
    const item:Overlay = {
      kind, x:crop.x+Math.floor((crop.width-w)/2), y:crop.y+Math.floor((crop.height-h)/2), width:w,height:h,
      color:kind==='box' ? '#000000' : kind==='text' ? '#ffffff' : '#ffcc33',
      start,end, ...(kind==='text' ? { text:'Texto',size:clamp(Math.round(h*.8),4,512) } : {}),
    }
    pause()
    if (time<start || time>=end) seek(start)
    select(overlays.length)
    edit({ overlays:[...overlays,item] })
  }
  function update(patch:Partial<Overlay>) {
    edit({ overlays:overlays.map((o,i) => i===active ? {...o,...patch} : o) },'layer'+active+Object.keys(patch)[0])
  }
  const offset = (key:'start'|'end',n:number) => {
    const value = clamp(n, key==='start' ? 0 : start+.001, key==='end' ? source.duration : end-.001)
    edit({[key]:value},key)
    seek(value)
  }
  const tools = (Object.keys(icons) as Tool[]).filter(key =>
    (key!=='Áudio' || (source.audio && !animationOut)) && (key!=='Animação' || animated || animationOut))
  const shown = tools.includes(tool) ? tool : 'Trecho'
  const videoGif = gif && !animated
  useEffect(()=>{ if (videoGif) setTool('Trecho') },[videoGif])
  const gifOptions = <>
    <NumberField label="Cores" min={4} max={256} value={movie.colors} change={colors => edit({colors},'colors')}/>
    <label><input type="checkbox" checked={movie.optimize} onChange={e => edit({optimize:e.target.checked})}/>Otimizar tamanho</label>
  </>
  const speedInput = <NumberField label="Velocidade ×" min={.25} max={4} value={speed} step={.05} change={speed => edit({speed},'speed')}/>
  const fpsControl = <>
    <NumberField label="FPS" value={rate} min={1} max={fpsLimit}
      change={fps => edit({fps},'fps')}/>
    <label><input type="checkbox" checked={!movie.fps} onChange={e => edit({fps:e.target.checked ? 0 : clamp(Math.round(rate),1,fpsLimit)})}/>
      {animated ? 'Usar tempos dos quadros' : 'FPS automático'}</label>
  </>
  const resolution = <>
    <NumberField label="Largura" min={2} max={8192} value={width} change={w => resize(w,locked ? w*height/width : height,'width')}/>
    <NumberField label="Altura" min={2} max={8192} value={height} change={h => resize(locked ? h*width/height : width,h,'height')}/>
    <label><input type="checkbox" checked={locked} onChange={e => lock(e.target.checked)}/>Manter proporção</label>
  </>
  return <>
    <aside className="me-tools mv-tools">
      {tools.map(key => <button key={key} title={key} aria-label={key} className={shown===key ? 'active':''}
        aria-pressed={shown===key} onClick={() => setTool(key)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.65"
          strokeLinecap="round" strokeLinejoin="round"><path d={icons[key]}/></svg>{key}
      </button>)}
    </aside>
    <MoviePreview original={input} {...{source,movie,time,visible,active,select,pause,edit,ratio,animation,error,compare,images}} tool={shown} video={player.video} toggle={player.toggle}/>
    <aside className="me-props mv-props">
      <h2>{shown==='Trecho' && videoGif ? 'Trecho para GIF' : shown}</h2>
      {shown==='Trecho' && <>
        <NumberField label="Início (s)" min={0} max={end-.001} value={start} step={.001} change={n => offset('start',n)}/>
        <NumberField label="Fim (s)" min={start+.001} max={source.duration} value={end} step={.001} change={n => offset('end',n)}/>
        {videoGif ? <>
          <button onClick={()=>setTool('Recorte')}>Recortar no vídeo</button>
          {resolution}{fpsControl}{speedInput}{gifOptions}
        </> : <p>A exportação mantém o trecho entre as alças. Use I e O para marcar os pontos.</p>}
        <div className="mv-pair">
          <button disabled={start===0 && end===source.duration} onClick={() => { edit({ start:0,end:source.duration }); seek(0) }}>Selecionar tudo</button>
          <button disabled={start===0 && end===source.duration} title="Excluir o trecho interno e unir as partes externas"
            onClick={() => remove(start,end,true)}>Remover seleção</button>
        </div>
        {!!movie.remove.length && <>
          <h3>Trechos removidos</h3>
          {movie.remove.map(({start,end},i) => <button key={start} title="Restaurar trecho"
            onClick={() => {edit({ remove: movie.remove.filter((_,index) => index!==i) }); seek(start)}}>
            ↶ {round(start)} — {round(end)} s</button>)}
        </>}
        {!animated && !animationOut && <>
          <label title="Só no formato de origem e sem alterações adicionais">
            <input type="checkbox" disabled={!compatible} checked={compatible && movie.copy} onChange={e => edit({copy:e.target.checked})}/>
            Sem recodificação
          </label>
          <p>{compatible ? movie.copy ? 'Corte direto se as duas pontas forem quadros-chave. Caso contrário, o editor recodifica para manter a precisão.' : 'O vídeo será recodificado. Ative o corte direto para tentar copiar o fluxo original.' : 'Recodificação necessária. O corte direto exige o formato e a resolução originais, sem filtros ou compressão.'}</p>
          {source.audio && <button onClick={()=>{ if (volume) setPreviousVolume(volume); edit({volume:volume ? 0 : previousVolume}) }}>
            {volume ? 'Remover áudio' : 'Restaurar áudio'}</button>}
        </>}
      </>}
      {shown==='Recorte' && <>
        <label>Proporção<select aria-label="Proporção" value={ratio} onChange={e => {
          const r = Number(e.target.value)
          setRatio(r)
          if (r) edit(cropChange(movie,aspectCrop(source,r)))
        }}>
          <option value={0}>Livre</option>
          {[[1,1],[4,3],[16,9],[9,16],[4,5],[3,2]].map(([w,h]) => <option key={w+':'+h} value={w/h}>{w}:{h}</option>)}
        </select></label>
        <p>Arraste na imagem original ou ajuste os cantos. Shift e arraste cria outro recorte.</p>
        <strong>{crop.width} × {crop.height} px</strong>
        <NumberField label="X" min={0} max={source.width-crop.width} value={crop.x} change={x => edit({crop:{...crop,x}},'cropX')}/>
        <NumberField label="Y" min={0} max={source.height-crop.height} value={crop.y} change={y => edit({crop:{...crop,y}},'cropY')}/>
        <button onClick={() => { setRatio(0); edit(cropChange(movie,whole(source))) }}>Imagem inteira</button>
        <button className="active" onClick={() => setTool('Tamanho')}>Ver recorte</button>
      </>}
      {shown==='Tamanho' && <>
        {resolution}
        <div className="mv-pair">{[.5,.75,1].map(scale => <button key={scale} onClick={() => {
          const size = dimensions(crop,rotate)
          resize(size.width*scale,size.height*scale)
        }}>{scale*100}%</button>)}</div>
        <h3>Rotação · {rotate}°</h3>
        <div className="mv-pair">{[-90,90].map(n => <button key={n} title={n>0 ? 'Girar à direita' : 'Girar à esquerda'}
          onClick={() => edit({width:height,height:width,rotate:((rotate+n+360)%360) as Movie['rotate']})}>{n>0 ? '↻':'↺'} 90°</button>)}</div>
        <label><input type="checkbox" checked={movie.flipX} onChange={e => edit({flipX:e.target.checked})}/>Espelhar horizontal</label>
        <label><input type="checkbox" checked={movie.flipY} onChange={e => edit({flipY:e.target.checked})}/>Espelhar vertical</label>
      </>}
      {shown==='Velocidade' && <>
        {speedInput}
        <div className="mv-speeds">{[.25,.5,.75,1,1.25,1.5,2].map(n=><button key={n} className={speed===n?'active':''}
          onClick={()=>edit({speed:n})}>{String(n).replace('.',',')}×</button>)}</div>
        <input type="range" min=".25" max="4" step=".05" value={speed} aria-label="Ajustar velocidade"
          onChange={e => edit({speed:Number(e.target.value)},'speed')}/>
        <NumberField label="Duração (s)" min={available/4} max={available*4} step={.001} value={duration}
          change={n => n>0 && edit({speed:available/n},'duration')}/>
        <h3>Quadros por segundo</h3>
        {fpsControl}
        {gif && <p>Ao converter para GIF, a taxa fixa vai até 50 FPS.</p>}
      </>}
      {shown==='Áudio' && <>
        <label>Volume <strong>{Math.round(volume*100)}%</strong></label>
        <input type="range" aria-label="Volume" min="0" max="100" value={Math.round(volume*100)}
          onChange={e => edit({volume:Number(e.target.value)/100},'volume')}/>
        <label><input type="checkbox" checked={!volume}
          onChange={e => { if (volume) setPreviousVolume(volume); edit({volume:e.target.checked ? 0 : previousVolume}) }}/>Remover áudio</label>
      </>}
      {shown==='Animação' && <>
        {frames && <>
          <strong>{selected.length>1 ? selected.length+' quadros selecionados' : 'Quadro '+(current+1)+' de '+order.length}</strong>
          <NumberField label="Duração do quadro (ms)" min={1} max={655350} value={order[current].ms}
            change={ms=>{
              const chosen = new Set(selected)
              replaceFrames(order.map((f,i)=>chosen.has(i) ? {...f,ms} : f),selected,'duracao'+selected.join(','))
            }}/>
          {gif && rounded && <p>GIF arredonda para múltiplos de 10 ms, com mínimo de 20 ms.</p>}
          <div className="mv-pair">
            <button title="Mover para a esquerda" disabled={selected[0]===0} onClick={()=>frames.move(selected,selected[0]-1)}>←</button>
            <button onClick={()=>frames.choose(order.map((_,i)=>i),current)}>Selecionar todos</button>
            <button title="Mover para a direita" disabled={selected.at(-1)===order.length-1} onClick={()=>frames.move(selected,selected.at(-1)!+2)}>→</button>
          </div>
          {(input.images || images.length>input.frames!.length) && <label>Ajuste das imagens
            <select aria-label="Ajuste das imagens" value={movie.fit ?? 'contain'} onChange={e=>edit({fit:e.target.value as Movie['fit']})}>
              <option value="contain">Encaixar</option><option value="cover">Preencher</option><option value="stretch">Esticar</option>
            </select>
          </label>}
          <label><input type="checkbox" checked={movie.reverse} onChange={e => { pause(); edit({reverse:e.target.checked}) }}/>Inverter reprodução</label>
          <label><input type="checkbox" checked={movie.bounce} onChange={e => { pause(); edit({bounce:e.target.checked}) }}/>Ida e volta</label>
        </>}
        {animationOut && <>
          <label>Repetição<select value={Math.sign(movie.loop)} onChange={e => edit({loop:Number(e.target.value)})}>
            <option value={0}>Contínua</option><option value={-1}>Uma vez</option><option value={1}>Repetir</option>
          </select></label>
          {movie.loop>0 && <NumberField label="Repetições" value={movie.loop} min={1} max={65534} change={loop => edit({loop},'loop')}/>}
        </>}
        {gif && gifOptions}
        <button onClick={() => setTool('Velocidade')}>Duração e FPS</button>
        <p>O loop do player controla apenas a prévia.</p>
      </>}
      {shown==='Elementos' && <>
        <div className="mv-elements">{(Object.keys(names) as Overlay['kind'][]).map(key =>
          <button key={key} title={'Inserir '+names[key].toLowerCase()} onClick={() => add(key)}>{names[key]}</button>)}</div>
        {overlays.length ? <>
          <select aria-label="Elemento selecionado" value={overlay ? active : -1} onChange={e => {
            const index = Number(e.target.value)
            select(index); seek(overlays[index].start)
          }}>
            {!overlay && <option value={-1} disabled>Selecionar elemento</option>}
            {overlays.map((o,i) => <option key={i} value={i}>{i+1} · {o.text || names[o.kind]}</option>)}
          </select>
          {overlay && <>
            {overlay.kind==='text' && <>
              <input type="text" aria-label="Texto" maxLength={240} value={overlay.text} onChange={e => update({text:e.target.value})}/>
              <NumberField label="Fonte (px)" min={4} max={512} value={overlay.size!} change={size => update({size})}/>
            </>}
            {overlay.kind!=='pixel' && overlay.kind!=='blur' && <label>Cor<input type="color" value={overlay.color}
              onChange={e => update({color:e.target.value})}/></label>}
            <NumberField label="Mostrar (s)" min={0} max={overlay.end-.001} step={.001} value={overlay.start} change={start => update({start})}/>
            <NumberField label="Até (s)" min={overlay.start+.001} max={source.duration} step={.001} value={overlay.end} change={end => update({end})}/>
            <div className="mv-pair">
              <button onClick={()=>update({start:0,end:source.duration})}>{animated ? 'Todos os quadros' : 'Vídeo inteiro'}</button>
              <button onClick={()=>update(frames
                ? {start:frameTime(source,selected[0]),end:frameTime(source,selected.at(-1)!+1)}
                : {start,end})}>{frames ? 'Intervalo dos quadros' : 'Trecho selecionado'}</button>
            </div>
            <button onClick={deleteOverlay}>Excluir elemento</button>
          </>}
        </> : null}
        <p>Arraste para mover ou desenhar a região. Use os cantos para redimensionar.</p>
      </>}
    </aside>
    <MovieTimeline {...{movie,edit,player,source,thumbnail,extract,busy,frames,canDraft,canLibrary,deleteSelected}} active={visible}/>
  </>
})
