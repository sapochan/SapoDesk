import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { extension, mimeByExtension, type DraftFile } from '../shared/composer'
import { formatBytes, type ScanResult } from '../shared/files'
import { category, parentOf, type Entry } from '../shared/library-model'
import { HideImagesContext, type Target } from './state'
import { Icon } from './ui'
import { ActionsMenu } from './LibraryDialogs'
import { Still, Thumbnail } from './LibraryPane'
import { editable, editMedia } from './open-editor'
import { request } from './Panel'

export function FolderPicker({target, accept, close, manager, animate, available, path, navigate}:{
  target:Target; accept:(files:DraftFile[])=>void; close:()=>void; manager:()=>void; animate:boolean; available:number
  path:string; navigate:(path:string)=>void
}) {
  async function attach(files:Entry[], token:string) {
    const versions = Object.fromEntries(files.map(f=>[f.relative,f.version]))
    const result = await request(()=>window.chan.attachLibrary(files.map(f=>f.relative),token,versions))
    if (!result.ok) throw Error(result.error)
    accept(result.value)
    close()
  }
  return <LibraryPicker {...{path,navigate,close,manager,animate,available}} confirm="Anexar" choose={attach}
    edit={(row,token)=>editMedia({target,folder:path,token,
      input:{kind:'library',path:row.relative,token,version:row.version}})}/>
}

const showFile = (_:Entry) => true

export function LibraryPicker({path,navigate,close,animate,available,choose,confirm,manager,edit,immediate,include=showFile}:{
  path:string; navigate:(path:string)=>void; close:()=>void; animate:boolean; available:number
  choose:(rows:Entry[],token:string)=>void | Promise<void>; confirm:string; immediate?:boolean; manager?:()=>void
  edit?:(row:Entry,token:string)=>void; include?:(row:Entry)=>boolean
}) {
  const [listing,show] = useState<ScanResult>()
  const [error,fail] = useState('')
  const [query,search] = useState('')
  const [limit,extend] = useState(48)
  const [selection,select] = useState<Entry[]>([])
  const [busy,wait] = useState(false)
  const [hover,setHover] = useState<string>()
  const [menu,context] = useState<{x:number;y:number;row:Entry}>()
  const [list,setList] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const hidden = useContext(HideImagesContext)
  const panel = manager ? 'picker' : 'editor'
  useEffect(()=>{
    let current = true
    show(undefined); select([]); fail(''); search(''); extend(48)
    input.current?.focus({preventScroll:true})
    void request(()=>window.chan.scanLibrary(path,false,panel,false)).then(result=>{
      if (!current) return
      if (result.ok) show(result.value)
      else fail(result.error)
    })
    return ()=>{current=false;void window.chan.cancelScan(panel)}
  },[path,panel])
  const rows = useMemo(()=>{
    const term = query.trim().toLowerCase()
    return listing?.entries.filter(item=>!item.name.startsWith('.') && include(item) && item.name.toLowerCase().includes(term))
      .sort((a,b)=>Number(b.directory)-Number(a.directory) || a.name.localeCompare(b.name,'pt-BR',{numeric:true})) ?? []
  },[listing,query,include])
  function toggle(row:Entry) {
    if (row.directory) return navigate(row.relative)
    if (immediate) return void attach([row])
    if (selection.includes(row)) select(selection.filter(f=>f!==row))
    else if (selection.length < available) select([...selection,row])
  }
  async function attach(files:Entry[]) {
    if (!listing || busy || !files.length) return
    wait(true)
    try { await choose(files,listing.token) }
    catch (error) { fail(error instanceof Error ? error.message : String(error)) }
    finally { wait(false) }
  }
  const canEdit = (row:Entry) => !!edit && editable(mimeByExtension[extension(row.name)] ?? '')
  function openEditor(row:Entry) {
    if (listing) edit?.(row,listing.token)
  }
  function actions(row:Entry): [string,()=>void][] {
    const list: [string,()=>void][] = []
    if (available > 0) list.push(['Anexar',()=>attach([row])])
    if (canEdit(row)) list.push(['Abrir no editor',()=>openEditor(row)])
    if (manager) list.push(['Abrir gerenciador',manager])
    return list
  }
  return <section className={'media-picker folder-picker'+(manager?'':' editor-folder-picker')} aria-label="Seletor da /b/ folder"
    onKeyDown={e=>{if (e.key==='Escape' && !menu) { e.stopPropagation(); close() }}}>
    <div className="picker-bar">
      <button className="icon-button" aria-label={manager ? "Voltar aos anexos" : "Voltar"} title={manager ? "Voltar aos anexos" : "Voltar"} onClick={close}><Icon name="back"/></button>
      <button className="icon-button" aria-label="Subir uma pasta" title="Subir uma pasta" disabled={!path || busy}
        onClick={()=>navigate(error ? '' : parentOf(path))}><Icon name="arrow"/></button>
      <input type="search" ref={input} aria-label="Pesquisar por nome" placeholder="Pesquisar por nome" value={query}
        onChange={e=>{search(e.target.value);extend(48);grid.current?.scrollTo(0,0)}}/>
      <div className="segment" role="group" aria-label="Visualização da pasta">
        <button aria-pressed={!list} title="Grade" aria-label="Grade" onClick={()=>{setList(false);grid.current?.scrollTo(0,0)}}><Icon name="grid"/></button>
        <button aria-pressed={list} title="Lista" aria-label="Lista" onClick={()=>{setList(true);grid.current?.scrollTo(0,0)}}><Icon name="list"/></button>
      </div>
      {manager && <button className="icon-button" aria-label="Abrir gerenciador" title="Abrir gerenciador" onClick={manager}><Icon name="external"/></button>}
      {selection.length===1 && canEdit(selection[0]) &&
        <button className="icon-button" title="Abrir no editor" aria-label="Abrir no editor" onClick={()=>openEditor(selection[0])}><Icon name="cut"/></button>}
      {!immediate && <button className="primary" disabled={busy || !selection.length || selection.length>available}
        onClick={()=>void attach(selection)}>{confirm}{selection.length ? ' ('+selection.length+')':''}</button>}
    </div>
    <nav className="picker-breadcrumb" aria-label="Caminho da pasta">
      {['/b/ folder',...path.split('/').filter(Boolean)].map((name,index,parts)=>
        <button key={index} title={name} aria-current={index===parts.length-1?'location':undefined}
          disabled={busy || index===parts.length-1} onClick={()=>navigate(parts.slice(1,index+1).join('/'))}>{name}</button>)}
    </nav>
    {error && <small role="alert">{error}</small>}
    {!error && available<=0 && <small role="status">Limite de anexos atingido.</small>}
    {listing && rows.length ? <div ref={grid} className={'picker-grid'+(list?' picker-list':'')} key={path} onScroll={e=>{
      const el=e.currentTarget
      if (el.scrollTop+el.clientHeight+100>=el.scrollHeight && limit<rows.length) extend(n=>n+48)
    }}>
      {rows.slice(0,limit).map(row=>{
        const selected = selection.indexOf(row)
        const video = category(row) === 'Vídeo'
        return <button className="picker-tile" key={row.relative} title={row.name+(row.directory?'':' · '+formatBytes(row.size))}
          aria-pressed={row.directory?undefined:selected>=0} disabled={busy} data-directory={row.directory || undefined} data-path={row.relative}
          onMouseEnter={()=>setHover(row.relative)} onMouseLeave={()=>setHover(undefined)}
          onClick={()=>toggle(row)} onDoubleClick={()=>{ if (!immediate && !row.directory && available) void attach([row]) }}
          onContextMenu={e=>{if (manager && !row.directory) { e.preventDefault(); context({x:e.clientX,y:e.clientY,row}) }}}>
          <span className="picker-tile-media">
          {row.directory ? <Icon name="rail-media"/> : hidden ? <Icon name="hidden"/> :
            row.preview && (video || /\.(gif|webp)$/i.test(row.name) && (!animate || hover!==row.relative))
              ? <Still key={row.preview} src={row.preview} failure={()=>{}} video={video} lazy/> : <Thumbnail row={row} animate={animate}/>}
          {video && !hidden && <span className="picker-play" role="img" aria-label="Vídeo">▶</span>}
          </span>
          {selected>=0 && <b>{selected+1}</b>}
          <small>{row.name}</small>
        </button>
      })}
      {limit<rows.length && <button className="picker-more" onClick={()=>extend(n=>n+48)}>Mostrar mais</button>}
    </div> : !error && <p className="muted">{listing ? 'Nenhum arquivo encontrado.' : 'Lendo pasta…'}</p>}
    {menu && createPortal(<ActionsMenu {...menu} actions={actions(menu.row)} close={()=>context(undefined)}/>,document.body)}
  </section>
}
