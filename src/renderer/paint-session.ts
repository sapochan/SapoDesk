import { useEffect, useRef, useState, type RefObject } from 'react'
import PaintWorker from './paint-worker?worker&inline'
import type { ExportPrefs, Progress } from '../shared/editor'
import type { Painting } from './paint'

// At most one frame in flight. Discard intermediate drags when painting takes
// longer than a display tick. Zoom and pan reuse the last completed bitmap.
export function usePainting(url:string, canvas:RefObject<HTMLCanvasElement|null>, doc:Painting, scale:number, error:(message:string)=>void, active:boolean) {
  const [ready,setReady] = useState(false)
  const post = useRef<((doc:Painting,scale:number,active:boolean)=>void) | null>(null)
  const blob = useRef<Blob|null>(null)
  const report = useRef(error)
  report.current = error
  useEffect(() => {
    const abort = new AbortController()
    const worker = new PaintWorker()
    let pending:{doc:Painting;scale:number} | undefined
    let sent:typeof pending
    let first = true, loading = false
    function flush() {
      if (!pending || loading || !blob.current) return
      worker.postMessage({ ...pending, source:first ? blob.current : undefined })
      first = false
      loading = true
      sent = pending
      pending = undefined
    }
    worker.onmessage = ({data}) => {
      if (data.error) report.current(data.error)
      if (data.preview && canvas.current) {
        canvas.current.width = data.preview.width
        canvas.current.height = data.preview.height
        canvas.current.getContext('bitmaprenderer')!.transferFromImageBitmap(data.preview)
        setReady(true)
      }
      loading = false
      flush()
    }
    worker.onerror = () => report.current('Falha ao iniciar a prévia de imagem.')
    post.current = (doc,scale,active) => {
      pending = active && (doc !== sent?.doc || scale !== sent.scale) ? {doc,scale} : undefined
      flush()
    }
    void fetch(url,{ signal:abort.signal }).then(async response => {
      if (!response.ok) throw Error()
      const file = await response.blob()
      if (abort.signal.aborted) return
      blob.current = file
      flush()
    }).catch(() => { if (!abort.signal.aborted) report.current('Falha ao abrir a imagem.') })
    return () => { abort.abort(); worker.terminate(); blob.current = null; post.current = null }
  },[url,canvas])
  useEffect(() => { post.current?.(doc,scale,active) },[doc,scale,active,url])

  function render(doc:Painting,prefs:ExportPrefs,progress:Progress,signal:AbortSignal) {
    return new Promise<Blob>((resolve,reject) => {
      signal.throwIfAborted()
      if (!blob.current) throw Error('Aguarde a leitura da imagem.')
      const worker = new PaintWorker()
      function finish() {
        signal.removeEventListener('abort',cancel)
        worker.terminate()
      }
      function cancel() { finish(); reject(signal.reason) }
      signal.addEventListener('abort',cancel,{ once:true })
      worker.onmessage = ({data}) => {
        if (data.progress) return progress(data.progress,data.message)
        finish()
        if (data.error) reject(Error(data.error))
        else resolve(data.blob)
      }
      worker.onerror = () => { finish(); reject(Error('Falha ao processar a imagem.')) }
      worker.postMessage({ doc,prefs,source:blob.current })
    })
  }
  return { ready, render }
}
