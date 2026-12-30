import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { youtubeId } from '../shared/embed'
import { Thumbnail } from './Thumbnail'

export const AutomaticCovers = createContext(true)

type Cover = { url: string; size: number } | { error: 'load' | 'decode' }
type Entry = {
  task: Promise<Cover>
  controller: AbortController
  result?: Cover
  consumers: number
  expires: number
}

// O JPEG /0.jpg atende a todos os tamanhos de apresentação. Uma URL de blob
// compartilhada mantém a decodificação fora das listas de posts e cartões.
const entries = new Map<string, Entry>()
let bytes = 0
function drop(id: string, entry: Entry) {
  entries.delete(id)
  if (!entry.result) entry.controller.abort()
  else if ('url' in entry.result) {
    bytes -= entry.result.size
    URL.revokeObjectURL(entry.result.url)
  }
}

function trim() {
  for (const [id, entry] of entries) {
    if (entries.size <= 64 && bytes <= 12 * 1024 * 1024) break
    if (!entry.consumers) drop(id, entry)
  }
}

async function load(id: string, signal: AbortSignal): Promise<Cover> {
  let blob: Blob
  try {
    const response = await fetch('chan-media://youtube/' + id + '.jpg', {
      signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    })
    if (!response.ok) return { error: 'load' }
    blob = await response.blob()
    signal.throwIfAborted()
  } catch { return { error: 'load' } }
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    signal.throwIfAborted()
    return { url, size: blob.size }
  } catch {
    URL.revokeObjectURL(url)
    return { error: 'decode' }
  }
}

function acquire(id: string, retry: boolean) {
  let entry = entries.get(id)
  if (entry && (entry.expires <= Date.now() || (retry && entry.result && 'error' in entry.result))) {
    // Uma falha sem imagem pode ser substituída mesmo se outro painel ainda a exibir.
    if (!entry.consumers || (entry.result && 'error' in entry.result)) {
      drop(id, entry)
      entry = undefined
    }
  }
  if (!entry) {
    const controller = new AbortController()
    const next: Entry = { controller, consumers: 0, expires: Infinity, task: load(id, controller.signal) }
    next.task.then(result => {
      if (entries.get(id) !== next) {
        if ('url' in result) URL.revokeObjectURL(result.url)
        return
      }
      next.result = result
      next.expires = Date.now() + ('url' in result ? 15 * 60_000 : 60_000)
      if ('url' in result) bytes += result.size
      trim()
    })
    entry = next
  }
  entries.delete(id)
  entries.set(id, entry)
  entry.consumers++
  trim()
  return { task: entry.task, release() {
    if (--entry.consumers || entries.get(id) !== entry) return
    if (entry.result) return trim()
    // Outro consumidor do mesmo lote do observador pode assumir a requisição.
    queueMicrotask(() => {
      if (!entry.consumers && entries.get(id) === entry && !entry.result) drop(id, entry)
    })
  } }
}

// Um observador para todas as superfícies, inclusive regiões de rolagem aninhadas.
const listeners = new WeakMap<Element, (visible: boolean) => void>()
const observer = new IntersectionObserver(changes => {
  for (const change of changes) listeners.get(change.target)?.(change.isIntersecting)
}, { scrollMargin: '200px 0px' })

type Props = { id: string; spoiler?: boolean; surface: 'catalog' | 'post' | 'notification'; play?: () => void }

export function YoutubeCover(props: Props) {
  const automatic = useContext(AutomaticCovers)
  if (!youtubeId(props.id) || (!automatic && props.surface === 'notification')) return null
  return <Thumbnail key={props.id} spoiler={props.spoiler}>
    <Preview key={Number(automatic)} {...props} automatic={automatic} />
  </Thumbnail>
}

function Preview({ id, surface, play, automatic }: Props & { automatic: boolean }) {
  const image = useRef<HTMLImageElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<'load' | 'decode'>()
  const enabled = automatic || attempt > 0
  useEffect(() => {
    const el = image.current
    if (!el || !enabled) return
    let current: ReturnType<typeof acquire> | undefined
    let retry = attempt > 0
    listeners.set(el, visible => {
      if (visible && !current) {
        const job = acquire(id, retry)
        retry = false
        current = job
        // A imagem é estável. Só falhas e ações do usuário mudam o JSX.
        job.task.then(value => {
          if (current !== job) return
          if ('url' in value) el.src = value.url
          else setError(value.error)
        })
      } else if (!visible && current) {
        current.release()
        current = undefined
        el.removeAttribute('src')
        setError(undefined)
      }
    })
    observer.observe(el)
    return () => {
      observer.unobserve(el)
      listeners.delete(el)
      current?.release()
      current = undefined
    }
  }, [id, enabled, attempt])
  const message = error === 'decode' ? 'Capa inválida' : error ? 'Capa indisponível' : 'Carregar capa'
  return <div className={'youtube-cover ' + (surface === 'catalog' ? 'catalog-media' : 'youtube-' + surface)}
    data-cover={error || (enabled ? 'enabled' : 'off')}>
    {enabled && <img ref={image} className="cover" alt="Vídeo do YouTube" />}
    {play ? <button className="cover-open" aria-label="Reproduzir vídeo" onClick={play}>
      <span className="cover-play" aria-hidden="true">▶</span>
    </button> : enabled && <span className="cover-play" aria-hidden="true">▶</span>}
    {!enabled || error ? <button className="cover-request"
      title={message + (error ? ' · Tentar novamente' : ' do YouTube')}
      onClick={event => {
        if (event.shiftKey || event.ctrlKey || event.metaKey) return
        event.stopPropagation()
        setError(undefined)
        setAttempt(value => value + 1)
      }}>{surface === 'notification' ? '↻' : message + (error ? ' · Repetir' : '')}</button>
      : <span className="muted">YouTube</span>}
  </div>
}
