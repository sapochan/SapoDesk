import { formatBytes } from '../shared/files'
export { formatBytes } from '../shared/files'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './ui'

export interface ViewerFile {
  name: string
  url: string
  mime: string
  size?: number
  width?: number
  height?: number
}

export function durationLabel(seconds?: number) {
  if (seconds === undefined || !Number.isFinite(seconds)) return ''
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function MediaViewer({ file, close, move, first, last, actions }: {
  file: ViewerFile; close: () => void; move?: (direction: -1 | 1) => void
  first?: boolean; last?: boolean; actions?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false)
  const full = useRef(false)
  async function toggleScreen() {
    try {
      if (full.current) await document.exitFullscreen()
      else if (!document.fullscreenElement) {
        full.current = true
        await document.documentElement.requestFullscreen()
      }
    } catch { full.current = false }
    expand(!expanded)
  }
  const [zoom, setZoom] = useState(0)
  const [info, setInfo] = useState<{ width?: number; height?: number; duration?: number; failed?: boolean }>({})
  useEffect(() => {
    const node = dialog.current
    if (node && !node.open) node.showModal()
    const onScreen = () => {
      if (!document.fullscreenElement && full.current) { full.current = false; expand(false) }
    }
    document.addEventListener('fullscreenchange', onScreen)
    return () => {
      document.removeEventListener('fullscreenchange', onScreen)
      if (full.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      if (node?.open) node.close()
    }
  }, [])
  useEffect(() => {
    setZoom(0)
    setInfo({})
    stage.current?.scrollTo(0, 0)
  }, [file.url])
  const width = info.width ?? file.width
  const height = info.height ?? file.height
  const image = file.mime.startsWith('image/')
  const video = file.mime.startsWith('video/')
  return <dialog className={'media-viewer' + (expanded ? ' fm-expanded' : '')} ref={dialog} aria-label="Visualizador de mídia"
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => {
      if (!move) return
      if (event.key === ' ' && !(event.target instanceof HTMLMediaElement)) { event.preventDefault(); close() }
      if (event.key === 'ArrowLeft' && !first) { event.preventDefault(); move(-1) }
      if (event.key === 'ArrowRight' && !last) { event.preventDefault(); move(1) }
    }}>
    <header>
      <div className="viewer-title"><strong>{file.name}</strong>
        <small>{[file.mime, formatBytes(file.size), width && height ? width + ' × ' + height : '', durationLabel(info.duration)].filter(Boolean).join(' · ')}</small>
      </div>
      {move && <button type="button" className="icon-button" aria-label="Tela cheia"
        aria-pressed={expanded} onClick={() => void toggleScreen()}>⛶</button>}
      {move && <>
        <button className="icon-button" type="button" aria-label="Arquivo anterior" disabled={first} onClick={() => move(-1)}><Icon name="back" /></button>
        <button className="icon-button" type="button" aria-label="Próximo arquivo" disabled={last} onClick={() => move(1)}><Icon name="next" /></button>
      </>}
      <button className="icon-button" type="button" autoFocus aria-label="Fechar visualizador" onClick={close}><Icon name="close" /></button>
    </header>
    <div ref={stage} className={'viewer-stage' + (zoom ? ' viewer-zoom' : '')}>
      {info.failed ? <p role="status">Não foi possível visualizar este arquivo.</p> : image ? <img key={file.url} alt={file.name} src={file.url}
        style={zoom && width ? { width: width * zoom } : undefined}
        onLoad={event => setInfo({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => setInfo({ failed: true })} />
        : video ? <video key={file.url} src={file.url} controls preload="metadata"
          onLoadedMetadata={event => setInfo({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight, duration: event.currentTarget.duration })}
          onError={() => setInfo({ failed: true })} />
        : file.mime.startsWith('audio/') ? <audio key={file.url} src={file.url} controls
          onLoadedMetadata={event => setInfo({ duration: event.currentTarget.duration })} onError={() => setInfo({ failed: true })} />
        : <p>Prévia indisponível para este formato.</p>}
    </div>
    <footer>
      {image && <>
        <button className="ghost" aria-pressed={!zoom} onClick={() => setZoom(0)}>Ajustar</button>
        <button className="ghost" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>100%</button>
        <button className="icon-button" aria-label="Reduzir zoom" onClick={() => setZoom(value => Math.max(.1, (value || 1) / 1.25))}>−</button>
        <button className="icon-button" aria-label="Aumentar zoom" onClick={() => setZoom(value => Math.min(8, (value || 1) * 1.25))}>+</button>
      </>}
      {actions}
    </footer>
  </dialog>
}
