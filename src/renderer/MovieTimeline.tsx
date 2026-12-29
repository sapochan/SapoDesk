import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { EditorProps } from './editor-types'
import { MovieFrames, type FrameActions } from './MovieFrames'
import type { EditorSource, Movie } from '../shared/editor'
import { advanceAnimation, clamp, frameAt, frameTime, keptDuration, type Edit } from './movie'

function clock(time:number) {
  const ms = Math.round(time*1000)
  return Math.floor(ms/60000) + ':' + (ms%60000/1000).toFixed(3).padStart(6,'0')
}

export function usePlayback(source:EditorSource, movie:Movie, muted:boolean, blocked:boolean, error:EditorProps['error']) {
  const video = useRef<HTMLVideoElement>(null)
  const [time,setTime] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [loop,setLoop] = useState(true)
  const backwards = useRef(false)
  const cursor = useRef(0)
  const stepping = useRef<{queued:number} | null>(null)
  function position(t:number) {
    cursor.current = clamp(t,0,source.duration)
    setTime(cursor.current)
  }
  function pause() {
    stepping.current = null
    video.current?.pause()
    setPlaying(false)
  }
  function jump(t:number) {
    position(t)
    if (video.current) video.current.currentTime = Math.min(cursor.current,Math.max(0,source.duration-.001))
  }
  function seek(t:number) { pause(); jump(t) }
  function indexedStep(at:number,direction:number) {
    const current = at >= source.duration ? frameAt(source,source.duration-.00001)+1 : frameAt(source,at)
    return frameTime(source,current+direction)
  }
  async function step(direction:number) {
    if (blocked) return
    if (source.frames?.length) return seek(indexedStep(cursor.current,direction))
    // A tecla mantida reserva somente mais um passo. Cada consulta parte do
    // PTS retornado pela anterior, mesmo se a prévia ainda estiver buscando.
    if (stepping.current) {
      stepping.current.queued = direction
      return
    }
    const running = video.current?.paused===false ? video.current : null
    pause()
    let from = running?.currentTime ?? cursor.current
    const request = {queued:0}
    stepping.current = request
    while (direction) {
      const reply = await window.chan.editorStep(source.id,from,direction).catch(()=>undefined)
      if (stepping.current!==request) return
      if (reply?.ok && Number.isFinite(reply.value)) jump(reply.value)
      else {
        error('O instante exato do quadro está indisponível. Passo aproximado pelo FPS médio.')
        jump(indexedStep(from,direction))
      }
      from = cursor.current
      direction = request.queued
      request.queued = 0
    }
    stepping.current = null
  }
  function playVideo() {
    video.current?.play().catch(reason => {
      if (reason.name === 'AbortError') return
      pause()
      error('Falha ao reproduzir o vídeo.')
    })
  }
  function toggle() {
    if (playing || blocked) return pause()
    stepping.current = null
    if (keptDuration(movie) < .0001) return error('A seleção não contém quadros. Ajuste o início ou o fim.')
    const {start,end,reverse} = movie
    backwards.current = reverse
    if (time < start || time >= end-.00001 || (reverse && time <= start)) jump(reverse ? end-.00001 : start)
    setPlaying(true)
    playVideo()
  }
  useEffect(() => {
    const el = video.current
    if (!el) return
    el.volume = movie.volume
    el.muted = muted
    el.playbackRate = movie.speed
  },[movie.volume, movie.speed, muted])
  useLayoutEffect(() => {
    if (blocked) pause()
    return ()=>{ stepping.current = null }
  },[blocked,source.id])

  const advance = useEffectEvent((delta:number) => {
    if (!playing || stepping.current) return
    const el = video.current
    if (!el) {
      const next = advanceAnimation(movie,cursor.current,backwards.current,loop,delta)
      if (next.stop) pause()
      backwards.current = next.backwards
      position(next.time)
      return
    }
    const {start,end,remove} = movie
    let t = el.ended ? end : el.currentTime
    const cut = remove.find(cut => cut.start <= t && t < cut.end)
    if (cut) t = cut.end
    if (t >= end || t < start) {
      if (!loop) {
        pause()
        const last = remove.find(cut => cut.start < end && cut.end >= end)?.start ?? end
        jump(last-.00001)
        return
      }
      const first = remove.find(cut => cut.start <= start && start < cut.end)?.end ?? start
      jump(first)
      if (el.paused) playVideo()
    } else if (cut) jump(t)
    else position(t)
  })
  useEffect(() => {
    if (!playing || blocked) return
    let last = performance.now(), id = requestAnimationFrame(tick)
    function tick(now:number) {
      id = requestAnimationFrame(tick)
      const delta = now-last
      if (delta < (source.frames || source.fps*movie.speed > 30 ? 15 : 28)) return
      last = now
      advance(delta/1000)
    }
    return () => cancelAnimationFrame(id)
  },[playing,blocked,movie.speed])
  return { video, time, playing, pause, seek, toggle, step, loop, setLoop }
}

const Film = memo(function Film({source,thumbnail,active}:Pick<EditorProps,'source'|'thumbnail'|'active'>) {
  const [images,setImages] = useState<string[]>([])
  const count = Math.max(1,Math.min(12,source.frames?.length || Math.ceil(source.duration*source.fps)))
  const requested = useRef(-1)
  // Uma miniatura por vez. Ao ocultar a aba, guarde a que já foi pedida
  // e espere a reativação para pedir a seguinte.
  useEffect(() => {
    if (!active || requested.current===images.length || images.length>=count || images[0]==='') return
    requested.current = images.length
    void thumbnail(images.length/count*source.duration).catch(()=>'').then(url => {
      setImages(list => [...list,url])
    })
  },[active,images,count,source.duration,thumbnail])
  return <div className="mv-film">{images.map((url,i) => url
    ? <img key={i} src={url} alt="" draggable={false} style={{width:100/count+'%'}}/> : <span key={i} style={{width:100/count+'%'}}/>)}</div>
})

type TimelineProps = Pick<EditorProps,'source'|'thumbnail'|'extract'|'busy'|'active'|'canLibrary'|'canDraft'> & {
  movie:Movie; edit:Edit; player:ReturnType<typeof usePlayback>; frames?:FrameActions; deleteSelected:()=>void
}
type Handle = 'start'|'end'|'cursor'
export function MovieTimeline({movie, edit, player, source, thumbnail, extract, busy, active, frames, canLibrary, canDraft, deleteSelected}:TimelineProps) {
  const { time, playing, seek, step, toggle, loop, setLoop } = player
  const { duration } = source
  const drag = useRef<{handle:Handle; group:string} | null>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const percent = (seconds:number) => seconds/duration*100+'%'
  function mark(handle:Handle,value:number,group?:string) {
    if (handle === 'cursor') return seek(value)
    const adjusted = handle === 'start' ? clamp(value,0,movie.end-.001) : clamp(value,movie.start+.001,duration)
    edit({ [handle]:adjusted }, group)
    seek(adjusted)
  }
  const shortcut = useEffectEvent((e:KeyboardEvent) => {
    if (!active || busy || e.defaultPrevented || e.altKey || e.shiftKey ||
        (e.target instanceof HTMLElement && (e.target.matches('input,select,textarea') || e.target.isContentEditable))) return
    const editor = timeline.current?.closest('.media-editor')
    if (!(e.target instanceof Node) || (!editor?.contains(e.target) && e.target !== document.body)) return
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase()!=='c' || window.getSelection()?.toString()) return
      e.preventDefault()
      e.stopPropagation()
      capture('clipboard')
      return
    }
    switch (e.key.toLowerCase()) {
      case 'delete': deleteSelected(); break
      case 'i': mark('start',time); break
      case 'o': mark('end',time); break
      case ' ': toggle(); break
      case 'arrowleft': case ',': step(-1); break
      case 'arrowright': case '.': step(1); break
      case 'home': seek(movie.start); break
      case 'end': seek(movie.end); break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
  })
  useEffect(() => {
    if (!active) {
      drag.current = null
      return
    }
    window.addEventListener('keydown',shortcut,true)
    return () => window.removeEventListener('keydown',shortcut,true)
  },[active])
  function move(e:PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const bounds = e.currentTarget.getBoundingClientRect()
    mark(drag.current.handle, clamp((e.clientX-bounds.x)/bounds.width,0,1)*duration,drag.current.group)
  }
  const frameNumber = frameAt(source,Math.min(time,duration-.00001))
  const capture = (target:Parameters<typeof extract>[1]) => {
    player.pause()
    extract(frames ? frameTime(source,frameNumber) : time,target)
  }
  return <div className="me-timeline mv-timeline" ref={timeline}>
    <div className="mv-player">
      <div className="mv-transport">
        <button title="Quadro anterior (←)" aria-label="Quadro anterior" onClick={() => step(-1)}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden><path d="M1 1h2v10H1zm10 0L4 6l7 5z"/></svg>
        </button>
        <button title="Reproduzir ou pausar (Espaço)" className="mv-play" aria-label={playing ? 'Pausar':'Reproduzir'} onClick={toggle}>{playing ? 'Ⅱ' : '▶'}</button>
        <button title="Próximo quadro (→)" aria-label="Próximo quadro" onClick={() => step(1)}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden><path d="M9 1h2v10H9zM1 1l7 5-7 5z"/></svg>
        </button>
        <output title={'Duração total de '+clock(duration)}>{clock(time)} <span>/ {clock(duration)}</span></output>
        {!!source.frames?.length && <span>#{frameNumber+1}/{source.frames.length}</span>}
        <button className={loop ? 'active':''} aria-pressed={loop} title="Repetir o intervalo na prévia" onClick={() => setLoop(!loop)}>↻ Loop</button>
        <button className="mv-mark" title={'Marcar início (I) · '+clock(movie.start)} aria-label="Marcar início" onClick={() => mark('start',time)}>[ I</button>
        <button className="mv-mark" title={'Marcar fim (O) · '+clock(movie.end)} aria-label="Marcar fim" onClick={() => mark('end',time)}>O ]</button>
        <span className="mv-selection">{clock(movie.start)} — {clock(movie.end)}</span>
      </div>
      {frames && <div className="mv-frame-actions">
        <button title="Adicionar imagens à animação" onClick={frames.append}>+ Imagens</button>
        <button title="Duplicar quadros selecionados" onClick={frames.duplicate}>Duplicar</button>
        <button title="Excluir quadros selecionados · Delete" onClick={frames.remove}
          disabled={frames.order.length===frames.selected.length}>{frames.selected.length>1 ? 'Remover '+frames.selected.length : 'Remover quadro'}</button>
      </div>}
      <div className="mv-capture">
        <button title="Salvar como PNG na resolução original" disabled={busy} onClick={() => capture('disk')}>Extrair<span> quadro</span></button>
        <select aria-label="Outros destinos do quadro" title="Capturar na resolução original" disabled={busy}
          value="" onChange={e=>capture(e.target.value as Parameters<typeof extract>[1])}>
          <option value="" hidden/>
          <option value="clipboard">Copiar imagem</option>
          <option value="editor">Abrir no editor de imagens</option>
          <option value="draft" disabled={!canDraft}>Anexar ao rascunho</option>
          <option value="library" disabled={!canLibrary}>Salvar na /b/ folder</option>
          <option value="disk">Salvar como…</option>
        </select>
      </div>
    </div>
    {frames && <MovieFrames {...frames} current={frameNumber} active={active && !busy} thumbnail={thumbnail}/>}
    <div className="mv-track" role="group" aria-label="Linha do tempo"
      onPointerDown={e => {
        if (busy || e.button !== 0) return
        const handle = (e.target as HTMLElement).dataset.handle as Handle | undefined
        drag.current = { handle:handle || 'cursor', group:'time'+e.timeStamp }
        e.currentTarget.setPointerCapture(e.pointerId)
        if (!handle) move(e)
      }} onPointerMove={move} onLostPointerCapture={() => {drag.current = null}}>
      {!frames && <Film source={source} thumbnail={thumbnail} active={active && !busy}/>}
      <div className="mv-span" style={{left:percent(movie.start),right:percent(duration-movie.end)}}/>
      {movie.remove.map(({start,end}) => <div key={start} className="mv-gap" style={{left:percent(start),width:percent(end-start)}}/>)}
      {(['start','end'] as const).map(key => <button key={key} data-handle={key} className="mv-handle" style={{left:percent(movie[key])}}
        title={key === 'start' ? 'Arraste para definir o início' : 'Arraste para definir o fim'} />)}
      <div className="mv-cursor" style={{left:percent(time)}}/>
    </div>
    <div className="mv-ruler">{Array.from({length:7},(_,i) => <span key={i}>{clock(i/6*duration)}</span>)}</div>
  </div>
}
