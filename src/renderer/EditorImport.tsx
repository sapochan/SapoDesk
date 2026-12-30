import { useEffect, useMemo, useState } from 'react'
import type { StillInput } from '../shared/editor'
import { formatBytes, type ScanResult } from '../shared/files'
import { parentOf } from '../shared/library-model'
import { Icon } from './ui'

// O seletor não muda a navegação, os painéis ou a seleção do gerenciador.
export function EditorLibrary({gif,append,choose,cancel}:{
  gif:boolean; append:boolean; choose:(items:StillInput[])=>void; cancel:()=>void
}) {
  const [path,navigate] = useState('')
  const [listing,setListing] = useState<ScanResult>()
  const [failure,fail] = useState('')
  const [filter,search] = useState('')
  const [count,show] = useState(100)
  const [selection,select] = useState<string[]>([])
  const multiple = gif || append
  useEffect(()=>{
    let current = true
    select([]); setListing(undefined); fail(''); search(''); show(100)
    void window.chan.scanLibrary(path,false,'editor',true).then(r=>{
      if (!current) return
      if (r.ok) setListing(r.value)
      else fail(r.error)
    })
    return ()=>{ current=false; void window.chan.cancelScan('editor') }
  },[path])
  const rows = useMemo(()=>listing?.entries.filter(f=>
    (f.directory || /\.(png|jpe?g|bmp|avif|webp)$/i.test(f.name) || (!append && /\.(mp4|webm|gif)$/i.test(f.name)))
    && f.name.toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a,b)=>Number(b.directory)-Number(a.directory) || a.name.localeCompare(b.name,'pt-BR',{numeric:true})) ?? [],[listing,filter,append])
  function accept(paths:string[]) {
    if (!listing) return
    const mapped = new Map(listing.entries.map(f=>[f.relative,f.version]))
    choose(paths.map(path=>({kind:'library',path,token:listing.token,version:mapped.get(path)!})))
  }
  return <div className="me-picker">
    <div><button title="Subir uma pasta" disabled={!path} onClick={()=>navigate(parentOf(path))}>↑</button>
      <strong>/b/ folder{path && ' / '+path}</strong>
      <input type="search" aria-label="Filtrar por nome" placeholder="Filtrar por nome" value={filter}
        onChange={e=>{search(e.target.value); show(100)}}/></div>
    <div className="me-files">
      {!listing ? failure || 'Lendo pasta…' : !rows.length ? 'Nenhuma mídia disponível nesta pasta.' :
        rows.slice(0,count).map(row=>{
          const selected = selection.includes(row.relative)
          return <button key={row.relative} aria-pressed={selected} className={selected?'active':''} onClick={()=>{
            if (row.directory) navigate(row.relative)
            else if (!multiple) accept([row.relative])
            else select(selected ? selection.filter(p=>p!==row.relative) : [...selection,row.relative])
          }} disabled={!row.directory && !selected && selection.length>=64}>
            <Icon name={row.directory?'folder':'media'}/><span>{row.name}</span>
            {!row.directory && <small>{selected?'#'+(selection.indexOf(row.relative)+1)+' · ':''}{formatBytes(row.size)}</small>}
          </button>
        })}
      {rows.length>count && <button onClick={()=>show(count+100)}>Mostrar mais</button>}
    </div>
    <div><button onClick={cancel}>Voltar</button>
      {multiple && <button className="primary" disabled={!selection.length} onClick={()=>accept(selection)}>
        {append?'Adicionar quadros':'Importar'} ({selection.length})</button>}</div>
  </div>
}

export async function droppedInputs(files:File[]):Promise<StillInput[]> {
  if (!files.length || files.length>64) throw Error('Selecione até 64 imagens ou um vídeo.')
  if (files.some(file=>file.size>64*1024**2)) throw Error('Para arquivos acima de 64 MiB, use o seletor de arquivos.')
  if (files.reduce((n,file)=>n+file.size,0)>256*1024**2) throw Error('A sequência excede 256 MiB.')
  return Promise.all(files.map(async file=>({kind:'drop' as const,name:file.name||'imagem.png',bytes:await file.arrayBuffer()})))
}
