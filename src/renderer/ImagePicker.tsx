import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { BrowserStatus, ImageAction, ImageResult } from '../shared/internet'
import { HideImagesContext, type Target } from './state'
import { Icon } from './ui'
import { ActionsMenu } from './LibraryDialogs'
import { Still } from './LibraryPane'
import { EngineSelector, engines, useImageEngine, type ImageSession } from './image-engine'
import { request } from './Panel'

// O conteúdo externo é uma WebContentsView da janela, sem preload. Nunca
// deixar a superfície acima de menus, de outro painel ou do comentário.
function BrowserSlot({id, status}: {id:string; status?:BrowserStatus}) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el = slot.current!
    let frame = 0, previous = ''
    function position() {
      frame = 0
      const r = el.getBoundingClientRect()
      let top = r.top, bottom = r.bottom, left = r.left, right = r.right
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (parent.classList.contains('composer-float')) break
        if (getComputedStyle(parent).overflow === 'visible') continue
        const box = parent.getBoundingClientRect()
        top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom)
        left = Math.max(left, box.left); right = Math.min(right, box.right)
      }
      const x = Math.ceil(Math.max(0,left)), y = Math.ceil(Math.max(0,top))
      const width = Math.floor(Math.min(innerWidth,right))-x, height = Math.floor(Math.min(innerHeight,bottom))-y
      const blocked = document.querySelector('.action-menu, dialog[open], .quote-preview') || document.hidden ||
        document.elementFromPoint(x + width/2, y + height/2) !== el
      const rect = blocked || width<40 || height<36 ? undefined : {x,y,width,height}
      const key = JSON.stringify(rect) ?? '-'
      if (key === previous) return
      previous = key
      void window.chan.imagePanel(id,{action:'bounds',rect})
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(position) }
    const resize = new ResizeObserver(schedule)
    resize.observe(el)
    const editor = el.closest('.editor-scroll')
    if (editor) resize.observe(editor)
    const toolbar = el.closest('.composer-body')?.querySelector('.composer-tools')
    if (toolbar) resize.observe(toolbar)
    const changes = new MutationObserver(schedule)
    changes.observe(document.body, {childList:true})
    const floating = el.closest('.composer-float')
    if (floating) changes.observe(floating,{attributes:true,attributeFilter:['style']})
    window.addEventListener('scroll',schedule,true)
    window.addEventListener('resize',schedule)
    document.addEventListener('visibilitychange',schedule)
    position()
    return ()=>{
      cancelAnimationFrame(frame)
      changes.disconnect(); resize.disconnect()
      window.removeEventListener('scroll',schedule,true)
      window.removeEventListener('resize',schedule)
      document.removeEventListener('visibilitychange',schedule)
      void window.chan.imagePanel(id,{action:'bounds'})
    }
  },[id,status])
  return <div className="picker-web" ref={slot} aria-label="Navegador isolado">{status?.error || 'Carregando…'}</div>
}

const metadata = (item:ImageResult) => [item.width && item.height && item.width+'×'+item.height,
  item.format?.toUpperCase(), item.size, !item.original && 'Miniatura'].filter(Boolean).join(' · ')
const host = (item:ImageResult) => new URL(item.origin ?? item.original ?? item.page).hostname.replace(/^www\./,'')

function ResultThumbnail({item}:{item:ImageResult}) {
  const [failed,fail] = useState(false)
  return failed ? <span>Sem prévia</span> : <Still src={item.preview ?? item.thumb} failure={()=>fail(true)} lazy/>
}

export function ImagePicker({session, target, close, animate}:{
  session:ImageSession; target:Target; close:()=>void; animate:boolean
}) {
  const state = useSyncExternalStore(session.subscribe,session.read)
  const {items,id,search,busy,message,status,page,end} = state
  const [engine,choose] = useImageEngine()
  const [query,type] = useState(session.query)
  const [gif,toggle] = useState(session.gif)
  const hidden = useContext(HideImagesContext)
  const [revealed,reveal] = useState<string>()
  const [hover,preview] = useState<{item:ImageResult;left:boolean}>()
  const [menu,context] = useState<{x:number;y:number;item:ImageResult}>()
  const grid = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const hide = hidden && id!==revealed
  useLayoutEffect(()=>{
    if (grid.current) grid.current.scrollTop = session.scroll
    input.current?.focus({preventScroll:true})
  },[id,page,!!items.length])
  useEffect(()=>window.chan.browserStatus(value=>{
    if (session.read().id !== value.id) return
    if (value.attached) close()
    else session.change({status:value})
  }),[session,close])
  async function transfer(item:ImageResult, action:ImageAction) {
    const result = await request(()=>window.chan.importImages({target}, [item.original ?? item.thumb], action))
    if (!result.ok) session.change({message:result.error})
    else if (action==='attach' && result.value && session.read().id===id) close()
  }
  async function advanced(url?:string) {
    const initial = (url || page) && search ? search : {query,engine,gif}
    const reuse = page || !url && search?.engine===engine && search.query===query.trim() && search.gif===gif
    const result = await request(()=>window.chan.searchImages({target},{...initial,url,animate,panel:reuse ? id : undefined}))
    if (!result.ok) session.change({message:result.error})
  }
  function actions(item:ImageResult): [string,()=>void][] {
    const source = item.original ?? item.thumb
    async function copy(address=false) {
      const result = await request(()=>window.chan.copyResult(source,address))
      session.change({message:!result.ok ? result.error : address ? 'Endereço copiado.' : 'Imagem copiada.'})
    }
    const list: [string,()=>void][] = [
      [item.original ? 'Anexar' : 'Anexar miniatura…',()=>transfer(item,'attach')],
      ['Anexar e continuar pesquisando',()=>transfer(item,'continue')],
      ['Abrir no editor',()=>transfer(item,'edit')],
      ['Salvar na /b/ folder',()=>transfer(item,'save')],
      ['Salvar como…',()=>transfer(item,'saveAs')],
      ['Copiar imagem',()=>copy()],
    ]
    if (item.original) list.push(['Copiar endereço da imagem',()=>copy(true)], ['Abrir imagem original',()=>advanced(item.original)])
    list.push([item.origin ? 'Abrir página de origem' : 'Abrir prévia no Bing',()=>advanced(item.origin ?? item.page)])
    return list
  }
  const showPage = !!(page && id && search)
  return <section className="media-picker internet-picker" aria-label="Pesquisa integrada"
    onKeyDown={e=>{ if (e.key==='Escape' && !menu) { e.stopPropagation(); close() } }}>
    <div className="picker-bar">
      <button className="icon-button" title="Voltar aos anexos" aria-label="Voltar aos anexos" onClick={close}><Icon name="back"/></button>
      {showPage ? <>
        <button className="text-link" onClick={()=>session.change({page:false})}>Nova busca</button>
        {status?.back && <button title="Voltar no navegador" onClick={()=>void window.chan.imagePanel(id,{action:'back'})}>‹ Página</button>}
        <span className="picker-path" title={status?.host}>{status?.host || engines[search.engine]}</span>
        {search.engine==='bing' && <button className="secondary" onClick={()=>void session.load(target,engine,animate,'read')}>Grade</button>}
      </> : <>
        <form onSubmit={e=>{e.preventDefault();preview(undefined);void session.load(target,engine,animate,'search')}}>
          <input ref={input} type="search" autoComplete="off" spellCheck={false} aria-label="Pesquisa de imagens" maxLength={500}
            placeholder="Buscar na internet" value={query} onChange={e=>type(session.query=e.target.value)}/>
          <button className="primary" disabled={!query.trim()}>Buscar</button>
        </form>
        <EngineSelector engine={engine} select={choose}/>
        <div className="segment">
          <button aria-pressed={!gif} onClick={()=>toggle(session.gif=false)}>Imagens</button>
          <button aria-pressed={gif} onClick={()=>toggle(session.gif=true)}>GIFs</button>
        </div>
      </>}
      <button className="text-link advanced-link" title="Pesquisa avançada" aria-label="Pesquisa avançada" onClick={()=>void advanced()}>
        <span>Pesquisa avançada</span><Icon name="external"/>
      </button>
    </div>
    {(message || page && status?.error) && <small role="status">{message || status?.error}</small>}
    {id && hide ? <button className="text-link" onClick={()=>reveal(id)}>Mostrar imagens desta pesquisa</button>
      : showPage ? <BrowserSlot id={id} status={status}/>
      : !!items.length ? <div className="picker-stage">
        <div className="picker-grid" ref={grid} onScroll={e=>{session.scroll=e.currentTarget.scrollTop;preview(undefined)}}>
          {items.map(item=><button className="picker-tile" key={item.original??item.page} aria-label={'Anexar '+(item.title || host(item))}
            draggable={!!item.original} onDragStart={e=>{
              if (!item.original) return e.preventDefault()
              e.dataTransfer.effectAllowed='copy'
              e.dataTransfer.setData('text/uri-list',item.original)
              preview(undefined)
            }}
            onMouseEnter={e=>preview({item,left:e.clientX>grid.current!.getBoundingClientRect().left+grid.current!.clientWidth/2})}
            onMouseLeave={()=>preview(undefined)}
            onContextMenu={e=>{e.preventDefault();preview(undefined);context({item,x:e.clientX,y:e.clientY})}}
            onClick={()=>void transfer(item,'continue')}>
            <ResultThumbnail item={item}/>
            {item.animated && <b>{item.format && item.format!=='gif' ? 'Animado' : 'GIF'}</b>}
            {!item.original && <b className="thumb-only">Miniatura</b>}
            <small>{host(item)}</small>
          </button>)}
          <div className="picker-more">
            {!end && <button className="text-link" disabled={busy} onClick={()=>void session.load(target,engine,animate,'more')}>{busy?'Carregando…':'Mais resultados'}</button>}
            <button className="text-link" onClick={()=>session.change({page:true})}>Ver no Bing</button>
          </div>
        </div>
        {hover && !menu && <figure className={'picker-preview'+(hover.left?' left':'')}>
          {animate ? <img src={hover.item.preview ?? hover.item.thumb} alt=""/> : <Still src={hover.item.preview ?? hover.item.thumb} failure={()=>{}}/>}
          <figcaption>{metadata(hover.item)} · {host(hover.item)}<br/>{hover.item.title}</figcaption>
        </figure>}
      </div> : busy ? <p role="status">Buscando…</p>
      : id ? <button className="text-link" onClick={()=>session.change({page:true})}>Voltar à página</button>
      : <small className="muted">{engine==='bing'?'Bing · grade quando disponível':'Página do provedor · menu da imagem para anexar'}</small>}
    {menu && createPortal(<ActionsMenu {...menu} actions={actions(menu.item)} close={()=>context(undefined)}/>, document.body)}
  </section>
}
