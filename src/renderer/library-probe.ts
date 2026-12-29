import { useEffect, useState } from 'react'
import { category, type Entry } from '../shared/library-model'

type Mode = 'duration' | 'dimensions' | 'both'
type Info = { width?: number; height?: number; duration?: number }
type Result = { rows: Entry[]; mode: Mode; entries: Entry[] }

// A URL inclui o token da raiz e a versão no disco. Nunca conservar elementos
// de mídia no cache, apenas os números obtidos para aquela versão.
const cache = new Map<string, Info>()
const cacheLimit = 2048

function probe(url: string, kind: string, signal: AbortSignal): Promise<Info | undefined> {
  return new Promise(resolve => {
    const element = kind === 'Vídeo' ? document.createElement('video')
      : kind === 'Áudio' ? document.createElement('audio') : new Image()
    const abort = () => finish(undefined)
    const timer = window.setTimeout(abort, 5000)
    function finish(info: Info | undefined) {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      element.onerror = null
      element.onload = null
      element.removeAttribute('src')
      if (element instanceof HTMLMediaElement) {
        element.onloadedmetadata = null
        element.load()
      }
      resolve(info)
    }
    signal.addEventListener('abort', abort, { once: true })
    element.onerror = () => finish({})
    if (element instanceof HTMLImageElement) {
      element.decoding = 'async'
      element.onload = () => finish(element.naturalWidth && element.naturalHeight
        ? { width: element.naturalWidth, height: element.naturalHeight } : {})
    } else {
      element.preload = 'metadata'
      element.autoplay = false
      element.onloadedmetadata = () => {
        const info: Info = {}
        if (Number.isFinite(element.duration) && element.duration >= 0) info.duration = element.duration
        if (element instanceof HTMLVideoElement && element.videoWidth && element.videoHeight) {
          info.width = element.videoWidth
          info.height = element.videoHeight
        }
        finish(info)
      }
    }
    element.src = url
  })
}

export function useMediaInfo(rows: Entry[], mode: Mode | undefined): { entries: Entry[]; loading: boolean } {
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!mode || !rows.length) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const entries = rows.slice()
    let cursor = 0
    async function worker() {
      while (!signal.aborted && cursor < rows.length) {
        const index = cursor++
        const row = rows[index]
        const url = row.preview
        if (!url?.startsWith('chan-file://library/') || row.directory) continue
        const kind = category(row)
        if (kind !== 'Vídeo' && !(kind === 'Áudio' && mode !== 'dimensions') &&
          !((kind === 'Imagem' || kind === 'GIF') && mode !== 'duration')) continue
        const info = cache.get(url) ?? await probe(url, kind, signal)
        if (signal.aborted || !info) continue
        cache.delete(url)
        cache.set(url, info)
        if (cache.size > cacheLimit) cache.delete(cache.keys().next().value!)
        entries[index] = { ...row, ...info }
      }
    }
    // Uma única atualização para manter a posição dos itens durante a leitura.
    void Promise.all(Array.from({ length: 3 }, worker)).then(() => {
      if (!signal.aborted) setResult({ rows, mode, entries })
    })
    return () => controller.abort()
  }, [rows, mode])
  if (result?.rows === rows && result.mode === mode) return { entries: result.entries, loading: false }
  return { entries: rows, loading: !!mode && !!rows.length }
}
