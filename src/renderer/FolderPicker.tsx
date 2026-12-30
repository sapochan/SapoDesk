import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { extension, mimeByExtension, type DraftFile } from '../shared/composer'
import { formatBytes, type ScanResult } from '../shared/files'
import { parentOf, type Entry } from '../shared/library-model'
import { HideImagesContext, useLocal, type Target } from './state'
import { Icon } from './ui'
import { ActionsMenu } from './LibraryDialogs'
import { Still, Thumbnail } from './LibraryPane'
import { editable, editMedia } from './open-editor'
import { request } from './Panel'

export function FolderPicker({target, accept, close, manager, animate, available}:{
  target:Target; accept:(files:DraftFile[])=>void; close:()=>void; manager:()=>void; animate:boolean; available:number
}) {
  const [path,navigate] = useLocal('picker-folder','')
  const [listing,show] = useState<ScanResult>()
  const [error,fail] = useState('')
  const [query,search] = useState('')
  const [limit,extend] = useState(48)
  const [selection,select] = useState<Entry[]>([])
  const [busy,wait] = useState(false)
  const [hover,setHover] = useState<string>()
  const [menu,context] = useState<{x:number;y:number;row:Entry}>()
  const input = useRef<HTMLInputElement>(null)
  const hidden = useContext(HideImagesContext)
  useEffect(()=>{
    let current = true
    show(undefined); select([]); fail(''); search(''); extend(48)
    input.current?.focus({preventScroll:true})
    void request(()=>window.chan.scanLibrary(path,false,'picker',true)).then(result=>{
      if (!current) return
      if (result.ok) show(result.value)
      else fail(result.error)
    })
    return ()=>{current=false;void window.chan.cancelScan('picker')}
  },[path])
  const rows = useMemo(()=>{
    const term = query.trim().toLowerCase()
    return listing?.entries.filter(item=>!item.name.startsWith('.') && item.name.toLowerCase().includes(term))
      .sort((a,b)=>Number(b.directory)-Number(a.directory) || a.name.localeCompare(b.name,'pt-BR',{numeric:true})) ?? []
  },[listing,query])
  function toggle(row:Entry) {
    if (row.directory) return navigate(row.relative)
    if (selection.includes(row)) select(selection.filter(f=>f!==row))
    else if (selection.length < available) select([...selection,row])
  }
  async function attach(files:Entry[]) {
    if (!listing || busy || !files.length) return
    wait(true)
    const versions = Object.fromEntries(files.map(f=>[f.relative,f.version]))
    const result = await request(()=>window.chan.attachLibrary(files.map(f=>f.relative),listing.token,versions))
    wait(false)
    if (!result.ok) fail(result.error)
    else { accept(result.value); close() }
  }
  function edit(row:Entry) {
    if (listing) editMedia({target,folder:path,token:listing.token,
      input:{kind:'library',path:row.relative,token:listing.token,version:row.version}})
  }
  function actions(row:Entry): [string,()=>void][] {
    const list: [string,()=>void][] = []
    if (available > 0) list.push(['Anexar',()=>attach([row])])
    if (editable(mimeByExtension[extension(row.name)] ?? '')) list.push(['Abrir no editor',()=>edit(row)])
    list.push(['Abrir gerenciador',manager])
    return list
  }
  return <section className="media-picker folder-picker" aria-label="Seletor da /b/ folder"
    onKeyDown={e=>{if (e.key==='Escape' && !menu) close()}}>
    <div className="picker-bar">
      <button className="icon-button" aria-label="Voltar aos anexos" title="Voltar aos anexos" onClick={close}><Icon name="back"/></button>
      <button className="icon-button" aria-label="Subir uma pasta" title="Subir uma pasta" disabled={!path || busy}
        onClick={()=>navigate(error ? '' : parentOf(path))}><Icon name="arrow"/></button>
      <span className="picker-path" title={'/b/ folder/'+path}>{path.split('/').at(-1) || '/b/ folder'}</span>
      <input type="search" ref={input} aria-label="Pesquisar por nome" placeholder="Pesquisar por nome" value={query}
        onChange={e=>{search(e.target.value);extend(48)}}/>
      <button className="icon-button" aria-label="Abrir gerenciador" title="Abrir gerenciador" onClick={manager}><Icon name="external"/></button>
      {selection.length===1 && editable(mimeByExtension[extension(selection[0].name)] ?? '') &&
        <button className="icon-button" title="Abrir no editor" aria-label="Abrir no editor" onClick={()=>edit(selection[0])}><Icon name="cut"/></button>}
      <button className="primary" disabled={busy || !selection.length || selection.length>available}
        onClick={()=>void attach(selection)}>Anexar{selection.length ? ' ('+selection.length+')':''}</button>
    </div>
    {error && <small role="alert">{error}</small>}
    {!error && available<=0 && <small role="status">Limite de anexos atingido.</small>}
    {listing && rows.length ? <div className="picker-grid" key={path} onScroll={e=>{
      const el=e.currentTarget
      if (el.scrollTop+el.clientHeight+100>=el.scrollHeight && limit<rows.length) extend(limit+48)
    }}>
      {rows.slice(0,limit).map(row=>{
        const selected = selection.indexOf(row)
        return <button className="picker-tile" key={row.relative} title={row.name+(row.directory?'':' · '+formatBytes(row.size))}
          aria-pressed={row.directory?undefined:selected>=0} disabled={busy} data-path={row.relative}
          onMouseEnter={()=>setHover(row.relative)} onMouseLeave={()=>setHover(undefined)}
          onClick={()=>toggle(row)} onDoubleClick={()=>{ if (!row.directory && available) void attach([row]) }}
          onContextMenu={e=>{if (!row.directory) { e.preventDefault(); context({x:e.clientX,y:e.clientY,row}) }}}>
          {hidden && !row.directory ? <Icon name="hidden"/> :
            row.preview && /\.(gif|webp)$/i.test(row.name) && (!animate || hover!==row.relative)
              ? <Still src={row.preview} failure={()=>{}} lazy/> : <Thumbnail row={row} animate={animate}/>}
          {selected>=0 && <b>{selected+1}</b>}
          <small>{row.name}</small>
        </button>
      })}
    </div> : !error && <p className="muted">{listing ? 'Nenhum arquivo encontrado.' : 'Lendo pasta…'}</p>}
    {menu && createPortal(<ActionsMenu {...menu} actions={actions(menu.row)} close={()=>context(undefined)}/>,document.body)}
  </section>
}
