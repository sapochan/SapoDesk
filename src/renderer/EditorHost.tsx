import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { EditorEntry } from '../shared/editor'
import { editEvent } from './open-editor'
import { useEventCallback, type Tab, type Target } from './state'
import { Icon } from './ui'

const Editor = lazy(() => import('./Editor.js').then(m=>({default:m.Editor})))
export const editorPrefix = '@editor/'
type Status = { name:string; dirty:boolean; job?:{fraction:number; label:string} }

// O progresso atualiza só o rótulo da aba. Nem o documento nem a mídia são serializados.
export class EditorSession {
  readonly id = crypto.randomUUID()
  private status:Status = {name:'Editor',dirty:false}
  private listeners = new Set<()=>void>()

  constructor(readonly entry:EditorEntry, readonly owner:string | undefined,
    readonly origin:string, readonly via:'library'|'composer'|'reader') {}

  read = () => this.status
  subscribe = (listener:()=>void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  update(status:Status) {
    this.status = status
    this.listeners.forEach(notify=>notify())
  }
}

export function EditorTabLabel({session}:{session:EditorSession}) {
  const {name,dirty,job} = useSyncExternalStore(session.subscribe,session.read)
  const label = useRef<HTMLSpanElement>(null)
  useLayoutEffect(()=>{
    label.current?.closest('.tab.selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[name])
  return <>
    <Icon name="cut"/>
    <span className="editor-filename" ref={label} title={name}>{name}</span>
    {job ? <>
      <small title={job.label}>{job.fraction ? Math.round(job.fraction*100)+'%' : '…'}</small>
      <progress aria-label={job.label} value={job.fraction || undefined} max={1}/>
    </> : dirty && <i aria-label="Alterações não salvas" title="Alterações não salvas" />}
  </>
}

export function confirmCloseEditors(tabs:Tab[]) {
  const pending = tabs.flatMap(tab=>tab.editor ? [tab.editor.read()] : []).filter(s=>s.dirty || s.job)
  if (!pending.length) return true
  const label = pending.length===1 ? '“'+pending[0].name+'”' : pending.length+' editores'
  const action = pending.some(s=>s.job) ? 'interromper as operações e descartar as alterações pendentes' : 'descartar as alterações não salvas'
  return window.confirm('Fechar '+label+' e '+action+'?')
}

export function useEditorRequests(tabs:Tab[], start:(entry:EditorEntry)=>void) {
  const open = useEventCallback(start)
  const before = useEventCallback((event:BeforeUnloadEvent)=>{
    if (!confirmCloseEditors(tabs)) event.preventDefault()
  })
  useEffect(() => {
    const receive = (event:Event) => open((event as CustomEvent<EditorEntry>).detail)
    const key = (e:KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase()==='e' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        if (!e.repeat) open({})
      }
    }
    const stop = window.chan.editorRequest?.(open)
    window.addEventListener(editEvent,receive)
    window.addEventListener('keydown',key)
    window.addEventListener('beforeunload',before)
    return () => {
      window.removeEventListener(editEvent,receive)
      window.removeEventListener('keydown',key)
      window.removeEventListener('beforeunload',before)
      stop?.()
    }
  },[open,before])
}

export type EditorContext = {
  session:EditorSession; active:boolean; tabs:Tab[]; targets:Target[]
  attached:(target:Target,owner?:string,keepEditor?:boolean)=>void
  close:()=>void
}

export function EditorHost(props:EditorContext) {
  return <Suspense fallback={props.active && <p className="feedback">Abrindo editor…</p>}><Editor {...props}/></Suspense>
}
