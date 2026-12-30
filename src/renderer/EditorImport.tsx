import { useState } from 'react'
import type { StillInput } from '../shared/editor'
import { LibraryPicker } from './FolderPicker'

export function EditorLibrary({gif,append,animate,choose,cancel}:{
  gif:boolean; append:boolean; animate:boolean; choose:(items:StillInput[])=>void; cancel:()=>void
}) {
  const [path,navigate] = useState('')
  return <LibraryPicker path={path} navigate={navigate} close={cancel} animate={animate}
    available={gif || append ? 64 : 1} immediate={!gif && !append}
    confirm={append ? 'Adicionar quadros' : 'Importar'}
    include={row=>row.directory || /\.(png|jpe?g|bmp|avif|webp)$/i.test(row.name) ||
      !append && /\.(mp4|webm|gif)$/i.test(row.name)}
    choose={(rows,token)=>choose(rows.map(row=>({kind:'library',path:row.relative,token,version:row.version})))}/>
}

export async function droppedInputs(files:File[]):Promise<StillInput[]> {
  if (!files.length || files.length>64) throw Error('Selecione até 64 imagens ou um vídeo.')
  if (files.some(file=>file.size>64*1024**2)) throw Error('Para arquivos acima de 64 MiB, use o seletor de arquivos.')
  if (files.reduce((n,file)=>n+file.size,0)>256*1024**2) throw Error('A sequência excede 256 MiB.')
  return Promise.all(files.map(async file=>({kind:'drop' as const,name:file.name||'imagem.png',bytes:await file.arrayBuffer()})))
}
