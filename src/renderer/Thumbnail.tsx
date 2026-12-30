import { useContext, useState, type ReactNode } from 'react'
import { HideImagesContext, HideSpoilersContext } from './state'

// A exceção pertence apenas ao item montado e expira ao mudar a proteção.
export function useThumbnail(spoiler = false, visual = true) {
  const hidden = useContext(HideImagesContext) && visual
  const protectedFile = useContext(HideSpoilersContext) && spoiler
  const protection = Number(hidden) + Number(protectedFile) * 2
  const [revealed, setRevealed] = useState(0)
  if (revealed && revealed !== protection) setRevealed(0)
  if (!protection || revealed === protection) return null
  return <button type="button" className="text-link reveal-media" onAuxClick={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); setRevealed(protection) }}>
    {protectedFile ? 'Revelar spoiler' : 'Revelar miniatura'}
  </button>
}

export function Thumbnail({ spoiler, children }: { spoiler?: boolean; children: ReactNode }) {
  return useThumbnail(spoiler) ?? children
}
