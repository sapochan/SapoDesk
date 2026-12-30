import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { EditorInput, StillInput, EditorSource, ExportPrefs, MediaFormat, OutputInfo, PublishTo } from '../shared/editor'
import { approximateSize, boardIssue, estimateSize, fitDimensions, outputIssue, reduction, requestedLimit, sizeLabel, type ExportProfile } from '../shared/editor-output'
import type { Result } from '../shared/domain'
import { formatBytes } from '../shared/files'
import type { EditorHandle, EditorState } from './editor-types'
import type { EditorContext } from './EditorHost'
import { ComposerContext } from './Composer'
import { tabKey, useEventCallback, type Target } from './state'
import { Icon } from './ui'
import { EditorLibrary, droppedInputs } from './EditorImport'
import { editMedia } from './open-editor'
import './editor.css'

const ImageEditor = lazy(()=>import('./ImageEditor.js').then(m=>({default:m.ImageEditor})))
const MovieEditor = lazy(()=>import('./MovieEditor.js').then(m=>({default:m.MovieEditor})))
const empty:EditorState = {width:0,height:0,duration:0,fps:0,undo:false,redo:false,dirty:false}
const pictures:MediaFormat[] = ['png','jpg','webp']
const movies:MediaFormat[] = ['mp4','webm','gif','webp']
const formatName = (format:MediaFormat) => format==='jpg'?'JPEG':format==='webp'?'WebP':format==='webm'?'WebM':format.toUpperCase()
async function result<T>(operation:Promise<Result<T>>) {
  const response = await operation
  if (!response.ok) throw Error(response.error)
  return response.value
}
function specs(s:Pick<OutputInfo,'width'|'height'|'duration'|'fps'>) {
  return s.width+' × '+s.height+(s.duration?' · '+Number(s.duration.toFixed(3))+' s · '+Number(s.fps.toFixed(2))+' fps':'')
}

export function Editor({session,active,tabs,targets,attached,close}:EditorContext) {
  const {entry,id} = session
  const composer = useContext(ComposerContext)!
  const [destination,select] = useState<{target?:Target;owner?:string;lost?:boolean}>({target:entry.target,owner:session.owner})
  const lost = destination.lost || !!destination.owner && !tabs.some(t=>tabKey(t)===destination.owner)
  const target = lost ? undefined : destination.target
  useLayoutEffect(()=>{
    if (lost && !destination.lost) select({lost:true})
  },[lost,destination])
  const key = target && tabKey(target)
  const board = key ? composer.options[key] : undefined
  const choices = target && !targets.some(t=>tabKey(t)===key) ? [target,...targets] : targets
  const [source,setSource] = useState<EditorSource>()
  const [state,setState] = useState(empty)
  const [output,setOutput] = useState<OutputInfo>()
  const [message,say] = useState('')
  const [failure,error] = useState('')
  const [format,setFormat] = useState<MediaFormat>('png')
  const [quality,setQuality] = useState(90)
  const [manual,setManual] = useState('')
  const [profile,setProfile] = useState<ExportProfile>('quality')
  const [unit,setUnit] = useState<'KiB'|'MiB'>('KiB')
  const [strip,setStrip] = useState(true)
  const [advanced,expand] = useState(false)
  const [compare,showOriginal] = useState(false)
  const [series,setSeries] = useState(!!entry.gif && !entry.input)
  const [library,browse] = useState(false)
  const [dragging,setDragging] = useState(false)
  const [job,setJob] = useState<{fraction:number;label:string;publishing?:boolean}>()
  const panel = useRef<HTMLElement>(null)
  const child = useRef<EditorHandle>(null)
  const busy = useRef<AbortController|null>(null)
  const movie = !!source?.duration
  const animation = !!source?.frames
  const importing = !source || series || library
  const append = animation && !series
  const limit = requestedLimit(profile,manual,unit,board)
  const fitting = profile==='board' || !!limit
  const prefs = useMemo<ExportPrefs>(()=>({format,quality,limit,stripMetadata:strip,
    maxWidth:fitting?board?.maxWidth:undefined,maxHeight:fitting?board?.maxHeight:undefined}),
    [format,quality,limit,strip,fitting,board])
  function defaults(format:MediaFormat) {
    setFormat(format); setProfile('quality'); setQuality(90); setManual(''); setUnit('KiB')
    setStrip(true); expand(false); showOriginal(false)
  }
  function chooseProfile(next:ExportProfile) {
    setProfile(next)
    expand(next==='advanced' || next==='custom' || (next==='board' && !board?.maxBytes))
    if (next==='quality') setQuality(90)
    if (next==='quality' || next==='board') setManual('')
  }
  const [saved,setSaved] = useState(false)
  const changed = state.dirty || !!source && (format!==source.format || quality!==90 || fitting || !strip || !!source.images)
  const dirty = changed && !saved
  const progress = useEventCallback((fraction:number,label:string)=>{
    if (busy.current) setJob({fraction,label})
  })
  const invalidate = useEventCallback(()=>{ setSaved(false); setOutput(undefined); say(''); error('') })
  const change = useEventCallback((next:EditorState)=>{ setState(next); invalidate() })
  useEffect(()=>{ invalidate() },[prefs,key])
  useEffect(()=>{ if (target) void composer.loadOptions(target) },[key])
  useLayoutEffect(()=>{
    session.update({name:source?.name ?? 'Editor',dirty,job})
  },[session,source,dirty,job])
  useLayoutEffect(()=>{
    if (active) panel.current?.focus({preventScroll:true})
  },[active,importing])
  const execute = async (label:string, work:(signal:AbortSignal)=>Promise<void>)=>{
    if (busy.current) return
    const control = busy.current = new AbortController()
    setJob({fraction:0,label})
    error('')
    say('')
    try { await work(control.signal) }
    catch(e) {
      if (control.signal.aborted) say('Operação cancelada.')
      else error(e instanceof Error?e.message:'Não foi possível concluir a operação.')
    } finally { busy.current=null; setJob(undefined) }
  }
  function cancel() {
    busy.current?.abort()
    void window.chan.editorCancel(id)
  }
  function load(input:EditorInput | File[],gif=series,adjustment?:typeof entry.adjustment) {
    if (dirty && !window.confirm('Descartar as alterações para abrir outro arquivo?')) return
    void execute('Abrindo mídia…',async signal=>{
      let next:EditorSource | undefined
      if (Array.isArray(input) && window.chan.hasEditorDrop()) next = await result(window.chan.editorOpenDrop(id,gif))
      else {
        let request:EditorInput
        if (Array.isArray(input)) {
          const items = await droppedInputs(input)
          request = gif || items.length>1 ? {kind:'makeGif',inputs:items,fps:8} : items[0]
        } else request = input
        signal.throwIfAborted()
        next = await result(window.chan.editorOpen(id,request))
      }
      if (!next) return
      setSeries(false); browse(false)
      setSource(undefined)
      setOutput(undefined)
      setState(empty)
      if (!next.duration) {
        const img = new Image()
        img.src = next.url
        try { await img.decode() }
        catch { await window.chan.editorClose(id); throw Error('O Chromium não conseguiu decodificar esta imagem.') }
        next.width = img.naturalWidth
        next.height = img.naturalHeight
        if (signal.aborted || next.width*next.height>64_000_000 || Math.max(next.width,next.height)>16384) {
          await window.chan.editorClose(id)
          throw Error('Reduza a imagem para até 64 MP e 16384 px por lado.')
        }
      }
      signal.throwIfAborted()
      setSource(next)
      defaults(gif && next.duration ? 'gif' : next.format)
      if (adjustment && board) {
        if (adjustment === 'board') chooseProfile('board')
        const formats: MediaFormat[] = next.frames ? ['gif','webp','webm','mp4'] : next.duration ? movies : pictures
        const compatible = formats.filter(f => board.formats.includes(f))
        if (compatible.length && !compatible.includes(next.format)) setFormat(compatible[0])
      }
      setSaved(false)
    })
  }
  const appendFrames = useEventCallback((files?:File[],items?:StillInput[])=>{
    if (!source || !child.current?.appendFrames) return
    void execute('Adicionando quadros…',async signal=>{
      const inputs = files ? await droppedInputs(files) : items
      signal.throwIfAborted()
      const urls = await result(window.chan.editorAddFrames(source.id,inputs))
      signal.throwIfAborted()
      browse(false)
      if (urls.length) child.current?.appendFrames?.(urls)
    })
  })
  function receive(files:File[]) {
    if (busy.current || !files.length) return
    const images = files.every(f=>f.type.startsWith('image/'))
    if (!importing && images && animation) appendFrames(files)
    else if (!importing && images && child.current?.insertImage) {
      if (files.length===1) child.current.insertImage(files[0])
      else child.current.insertImages?.(files)
    } else load(files,series || files.length>1)
  }
  function importLibrary(items:StillInput[]) {
    if (append) appendFrames(undefined,items)
    else load(series ? {kind:'makeGif',fps:8,inputs:items} : items[0])
  }
  const thumb = useEventCallback((time:number)=>result(window.chan.editorThumb(source!.id,time)))
  const bytes = useEventCallback(async ()=>{
    const response = await fetch(source!.url)
    if (!response.ok) throw Error('Prévia indisponível.')
    return response.arrayBuffer()
  })
  // A origem pode ser fechada ou o anexo removido enquanto o codificador trabalha.
  const checkDraft = useEventCallback((requested:typeof destination,info:OutputInfo,name:string,replace?:string)=>{
    if (requested!==destination || !key || !target) throw Error('Escolha um rascunho de destino para continuar.')
    const issue = outputIssue(info,name,composer.drafts.get(key).files,replace,board)
    if (issue) throw Error(issue)
  })
  const submit = useEventCallback((action:'disk'|'library'|'draft'|'apply'|'clipboard'|'editor',frame?:number)=>{
    const editor = child.current
    if (!source || !editor || busy.current) return
    let rejectedDraft:string | undefined
    void execute('Preparando exportação…',async signal=>{
      if (frame===undefined && action!=='clipboard') {
        if (profile==='board' && !board?.maxBytes && !board?.maxWidth && !board?.maxHeight)
          throw Error('Limite desconhecido. Escolha uma board com limite informado ou use Tamanho personalizado.')
        if ((profile==='custom' || manual && profile==='advanced') && !limit)
          throw Error('Informe um tamanho máximo válido em '+unit+'.')
      }
      const config = frame!==undefined || action==='clipboard' ? {format:'png' as const,quality:100} : prefs
      const base = source.name.replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_').trim().slice(0,48)
      const name = (base || 'mídia')+(frame!==undefined?'-quadro':'-editado')+'.'+config.format
      if (action==='disk' && !await result(window.chan.editorChooseSave(source.id,name))) return say('Gravação cancelada.')
      signal.throwIfAborted()
      let info:OutputInfo
      if (frame===undefined && action!=='clipboard') setOutput(undefined)
      if (editor.render) {
        const blob = await editor.render(config,progress,signal)
        signal.throwIfAborted()
        const bitmap = await createImageBitmap(blob)
        const {width,height} = bitmap
        bitmap.close()
        info = await result(window.chan.editorRender(source.id,{image:await blob.arrayBuffer(),width,height}))
      } else {
        const movie = fitDimensions(editor.movie!(),config)
        info = await result(window.chan.editorRender(source.id,{...config,movie,frame}))
      }
      signal.throwIfAborted()
      if (action==='editor') {
        const bytes = await result(window.chan.editorFrameImage(source.id))
        signal.throwIfAborted()
        editMedia({target,folder:entry.folder,token:entry.token,input:{kind:'drop',name,bytes:bytes.slice().buffer}})
        return
      }
      if (frame===undefined && action!=='clipboard') setOutput(info)
      if (config.limit && info.size>config.limit) throw Error('A saída excede o limite. Reduza as dimensões ou o trecho.')
      const to:PublishTo = action==='library'?{folder:entry.folder??'',token:entry.token}:action==='apply'?'draft':action
      const replace = action==='apply'?entry.replace:undefined
      if (to==='draft') checkDraft(destination,info,name,replace)
      setJob({fraction:1,label:'Gravando cópia…',publishing:true})
      const saved = await result(window.chan.editorPublish(source.id,to,name))
      if (typeof saved!=='boolean') rejectedDraft = saved.id
      signal.throwIfAborted()
      if (!saved) return say('Gravação cancelada.')
      if (typeof saved!=='boolean' && key && target) {
        checkDraft(destination,info,name,replace)
        if (replace) composer.update(key,draft=>({...draft,files:draft.files.map(file=>file.id===replace?saved:file)}))
        else composer.append(target,[saved])
        rejectedDraft = undefined
        composer.drafts.flush()
        attached(target,destination.owner,frame!==undefined)
      } else {
        if (frame===undefined && action!=='clipboard') setSaved(true)
        say((action==='clipboard'?'Imagem copiada.':action==='library'?'Salvo na /b/ folder.':'Cópia salva.')+(info.note?' '+info.note:''))
      }
    }).finally(()=>window.chan.editorRelease(source.id,rejectedDraft))
  })
  const extract = useEventCallback((time:number,action:'disk'|'clipboard'|'library'|'draft'|'editor'='disk')=>submit(action,time))
  const openLocal = ()=>load(series ? {kind:'makeGif',fps:8} : {kind:'pick'})
  const shortcut = useEventCallback((e:KeyboardEvent)=>{
    if (!active || e.defaultPrevented || (e.target!==document.body && !panel.current?.contains(e.target as Node))) return
    if (e.key==='Escape') {
      if (document.querySelector('dialog[open],.action-menu,.board-picker-popover')) return
      if (job) { if (!job.publishing) cancel() }
      else if (library) browse(false)
      else if (series) setSeries(false)
      else if (compare) showOriginal(false)
      else close()
      return
    }
    if (!e.ctrlKey && !e.metaKey) return
    const key = e.key.toLowerCase()
    if ((e.target as HTMLElement)?.closest('input:not([type=range]),textarea,[contenteditable]')) return
    if (key==='c' && !importing && !movie && !window.getSelection()?.toString()) {
      e.preventDefault(); submit('clipboard'); return
    }
    if (!['z','y','s','o'].includes(key)) return
    e.preventDefault()
    if (busy.current || (importing && key!=='o')) return
    if (key==='o') openLocal()
    else if (key==='s') submit('disk')
    else if (key==='y'||e.shiftKey) child.current?.redo()
    else child.current?.undo()
  })
  const paste = useEventCallback((e:ClipboardEvent)=>{
    if (!active || busy.current || e.defaultPrevented || !e.clipboardData) return
    if (e.target!==document.body && !panel.current?.contains(e.target as Node)) return
    if ((e.target as HTMLElement)?.closest('input,textarea,[contenteditable]')) return
    const files = Array.from(e.clipboardData.files)
    if (files.length) {
      e.preventDefault()
      if (!importing && child.current?.insertImage && files.every(f=>f.type.startsWith('image/')) &&
          !window.confirm(files.length===1 ? 'Inserir a imagem como nova camada?' : 'Inserir as imagens como novas camadas?')) return
      receive(files)
    } else if (!importing && child.current?.insertText) {
      const text = e.clipboardData.getData('text/plain')
      if (text.trim()) { e.preventDefault(); child.current.insertText(text) }
    }
  })
  useEffect(()=>{
    if (!active) return
    window.addEventListener('keydown',shortcut)
    window.addEventListener('paste',paste)
    return ()=>{
      window.removeEventListener('keydown',shortcut)
      window.removeEventListener('paste',paste)
    }
  },[active,shortcut,paste])
  useEffect(()=>{
    const stop = window.chan.editorProgress(id,progress)
    if (entry.input) {
      load(entry.input,!!entry.gif,entry.adjustment)
      // Após enviar ao processo principal não reter bytes de uma imagem importada.
      entry.input = undefined
    }
    return ()=>{
      busy.current?.abort()
      stop()
      void window.chan.editorClose(id)
    }
  },[id])
  const Editor = movie?MovieEditor:ImageEditor
  const estimate = state.estimate ?? estimateSize(state.width,state.height,state.duration,state.fps,!!source?.audio&&!state.muted,prefs,source,state.copy)
  const issue = output && boardIssue(output,board)
  const apply = !!entry.replace && target && entry.target && tabKey(entry.target)===tabKey(target)
  const ready = !!state.width && !job
  const available = movie ? movies : pictures
  const accepted = available.filter(f => board?.formats.includes(f))
  const incompatible = !!board?.formats.length && !accepted.includes(format)
  return <section ref={panel} tabIndex={-1} hidden={!active} aria-label="Editor de mídia" className={'media-editor'+(importing?' importing':'')+(dragging?' dragging':'')}
    onKeyDownCapture={e=>{ if (job && e.key!=='Escape' && !(e.ctrlKey && e.key.toLowerCase()==='e')) {
      if (e.key==='Enter' && (e.target as HTMLElement).closest('.me-wait')) return
      e.preventDefault()
      e.stopPropagation()
    }}}
    onDragOver={e=>{ if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
    onDragLeave={e=>{ if (!e.currentTarget.contains(e.relatedTarget as Node|null)) setDragging(false) }}
    onDrop={e=>{ setDragging(false); if (e.dataTransfer.files.length) { e.preventDefault(); receive(Array.from(e.dataTransfer.files)) } }}>
    <header className="me-bar">
      <Icon name="cut"/><strong>{series?'Criar GIF':movie?(animation?'Animação':'Vídeo'):source?'Imagem':'Editor'}</strong>
      {!series && !library && <>
        <button disabled={!!job} onClick={openLocal} title="Abrir arquivo local · Ctrl+O">Abrir arquivo</button>
        {source && <button disabled={!!job} onClick={()=>setSeries(true)} title="Começar outra animação">Novo GIF…</button>}
        {movie && !animation && format!=='gif' &&
          <button className="active" onClick={()=>setFormat('gif')} title="Usar o trecho e os ajustes atuais">Converter em GIF</button>}
        {animation && composer.libraryConfigured && <button onClick={()=>browse(true)}>+ /b/ folder</button>}
      </>}
      {source && !importing && <>
        <i/>
        <button disabled={!state.undo || !!job} title="Desfazer · Ctrl+Z" onClick={()=>child.current?.undo()}>↶ Desfazer</button>
        <button disabled={!state.redo || !!job} title="Refazer · Ctrl+Shift+Z ou Ctrl+Y" onClick={()=>child.current?.redo()}>↷ Refazer</button>
        <button disabled={!changed || !!job} title="Restaurar original" onClick={()=>{
          if (confirm('Restaurar o arquivo original?')) {
            child.current?.reset();defaults(source.format);invalidate()
          }
        }}>Restaurar</button>
        <button className={compare?'active':''} aria-pressed={compare} title={movie?'Alternar entre o original e a edição':'Comparar o original e a edição'}
          onClick={()=>showOriginal(!compare)}>{compare?'Voltar à edição':'Comparar'}</button>
        <span className="me-name" title={source.name+' · '+specs(source)}>{source.name}</span>
      </>}
      <button className="me-close" title="Fechar editor · Esc" aria-label="Fechar editor" onClick={close} disabled={!!job}><Icon name="close"/></button>
    </header>
    {importing && active && <div className="me-empty">
      {library ? <EditorLibrary gif={series} append={append} animate={composer.animateGif} choose={importLibrary} cancel={()=>browse(false)}/> :
        <div className="me-drop">
          {series ? <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <rect x="2" y="4" width="28" height="24" rx="3"/>
            <path d="M8 4v24M24 4v24M2 10h6m-6 6h6m-6 6h6m16-12h6m-6 6h6m-6 6h6M13 11l7 5-7 5z"/>
          </svg> : <Icon name="cut"/>}
          <h1>{series?'Criar GIF':'Editar mídia'}</h1>
          <p>{series?'Solte um vídeo, uma animação ou uma ou mais imagens.':'Solte um arquivo aqui ou cole com Ctrl+V.'}</p>
          {series && <small>MP4 · WebM · GIF · WebP · PNG · JPEG · Ctrl+V</small>}
          <div>
            <button className="primary" onClick={openLocal}>{series?'Selecionar arquivos…':'Abrir arquivo local…'}</button>
            {composer.libraryConfigured && <button className="secondary" onClick={()=>browse(true)}>/b/ folder</button>}
            {series ? <button onClick={()=>setSeries(false)}>Voltar</button> :
              <button className="secondary" onClick={()=>setSeries(true)}>Criar GIF</button>}
          </div>
        </div>}
    </div>}
    {source && <Suspense fallback={<span className="me-stage">Carregando editor…</span>}>
      <Editor key={source.id} active={active && !importing} ref={child} source={source} prefs={prefs} onChange={change} busy={!!job} error={error}
        animation={bytes} thumbnail={thumb} extract={extract} compare={compare} addFrames={appendFrames}
        canDraft={!!target} canLibrary={composer.libraryConfigured}/>
    </Suspense>}
    <footer className="me-footer">
      {(failure || message) && <div role={failure?'alert':'status'}>{failure || message}</div>}
      {source && !importing && <>
        {lost && <div className="me-warning">A aba de origem foi fechada. {choices.length
          ? 'Escolha outro rascunho para anexar a edição.' : 'Abra um fio ou catálogo e volte aqui para escolher o destino.'}</div>}
        {incompatible && !failure && <div className="me-warning">
          /{target?.board}/ não aceita {formatName(format)}. {accepted.length ? 'Converta para '+accepted.map(formatName).join(' ou ')+'.' : 'Escolha outro destino.'}
        </div>}
        {issue && !incompatible && <div className="me-warning">{issue}</div>}
        <div className="me-stats">
          <span>Original <b title={formatName(source.format)+' · '+specs(source)}>{formatBytes(source.size)}</b></span>
          <span>{target?'/'+target.board+'/':'Board'} <b title={board?.formats.join(', ')}>{formatBytes(board?.maxBytes)||'limite desconhecido'}</b></span>
          {limit && profile!=='board' && <span>Teto <b>{formatBytes(limit)}</b></span>}
          <span>Estimado <b title={movie ? 'Aproximação para o trecho selecionado. O tamanho real depende da codificação.' : undefined}>
            {!estimate ? '—' : movie ? approximateSize(estimate) : formatBytes(Math.round(estimate))}
          </b></span>
          <span>Exportado <b title={output?output.size+' bytes':''}>{output?
            sizeLabel(output,issue?undefined:limit,board?.maxBytes)+' ('+reduction(source.size,output.size)+')':'—'}</b></span>
          <span>{output?formatName(output.format)+' · '+specs(output):state.width?formatName(format)+' · '+specs(state):''}</span>
        </div>
        {advanced && <div className="me-options">
          <label>Máximo manual <input type="number" min=".001" step="any" aria-label={'Máximo manual ('+unit+')'} value={manual}
            placeholder={board?.maxBytes?String(board.maxBytes/(unit==='KiB'?1024:1024**2)):'Sem teto'}
            onChange={e=>{setManual(e.target.value);setProfile(e.target.value?'custom':'advanced')}}/></label>
          <select aria-label="Unidade do limite" value={unit} onChange={e=>{
            const next = e.target.value as typeof unit
            if (manual && next!==unit) setManual(String(Number(manual)*(next==='KiB'?1024:1/1024)))
            setUnit(next)
          }}><option>KiB</option><option>MiB</option></select>
          {format!=='gif' && format!=='png' && <label>Qualidade <input aria-label="Qualidade" type="range" min="1" max="100" value={quality}
            onChange={e=>{ setQuality(+e.target.value); if (profile==='quality') setProfile('advanced') }}/>{quality}%</label>}
          <label title="Descarta dados pessoais, comentários e localização na cópia exportada">
            <input type="checkbox" checked={!movie || strip} disabled={!movie}
              onChange={e=>setStrip(e.target.checked)}/>Remover metadados</label>
          <small>{!movie?'Esta exportação sempre recria a imagem sem EXIF, autor ou localização.':
            !strip?'Só metadados compatíveis com a saída podem ser mantidos.':
            animation || format==='gif' || format==='webp'?'Duração, repetições e transparência são mantidas quando compatíveis.':
            'O corte sem recodificação pode manter dados internos do fluxo.'}</small>
          {board && <small>/{target?.board}/ · {board.maxWidth || board.maxHeight ? (board.maxWidth??'—')+' × '+(board.maxHeight??'—')+' px · ':''}{board.formats.join(', ')}</small>}
        </div>}
        <div className="me-actions">
          <select aria-label="Formato de saída" value={format} onChange={e=>setFormat(e.target.value as MediaFormat)}>
            {available.map(f=><option key={f} value={f}>{formatName(f)}</option>)}
          </select>
          <select aria-label="Perfil de exportação" value={profile} onChange={e=>chooseProfile(e.target.value as ExportProfile)}>
            <option value="quality">Manter qualidade</option>
            <option value="board">Otimizar para a board</option>
            <option value="custom">Tamanho personalizado</option>
            <option value="advanced">Configuração avançada</option>
          </select>
          <button title="Qualidade, metadados e limite manual" onClick={()=>expand(!advanced)} aria-expanded={advanced}>Ajustes {advanced?'▾':'▴'}</button>
          <div className="me-space"/>
          {(lost || choices.length>0) && <select aria-label="Rascunho de destino" value={key??''} onChange={e=>{
            const value = e.target.value
            const target = choices.find(t=>tabKey(t)===value)
            const owner = tabs.some(t=>tabKey(t)===value) ? value : undefined
            select({target,owner})
          }}>
            <option value="">Rascunho…</option>
            {choices.map(t=><option value={tabKey(t)} key={tabKey(t)}>/{t.board}/ {t.threadId?'#'+t.threadId:'Novo fio'}</option>)}
          </select>}
          {!movie && <button disabled={!ready} onClick={()=>submit('clipboard')} title="Copiar como PNG na resolução editada">Copiar</button>}
          {composer.libraryConfigured && <button disabled={!ready} title={'Salvar na /b/ folder · /'+(entry.folder??'')} onClick={()=>submit('library')}>/b/ folder</button>}
          <button disabled={!ready} title="Salvar como · Ctrl+S" className={format==='gif'||!target?'primary':'secondary'} onClick={()=>submit('disk')}>{format==='gif'?'Criar GIF':'Salvar como…'}</button>
          {target && <button disabled={!ready || incompatible} className={apply||format==='gif'?'secondary':'primary'} onClick={()=>submit('draft')}>Anexar como novo</button>}
          {apply && <button disabled={!ready || incompatible} className="primary" onClick={()=>submit('apply')}>Aplicar ao anexo</button>}
        </div>
      </>}
    </footer>
    {job && <div className="me-wait"><div role="status">
      <span>{job.label}</span><progress value={job.fraction||undefined} max="1"/>
      {!job.publishing && <button className="secondary" onClick={cancel}>Cancelar</button>}
    </div></div>}
  </section>
}
