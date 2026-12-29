import { useRef, useState } from 'react'
import { updatePaths, type Metadata } from '../shared/library-model'
import { request } from './Panel'
import { useEventCallback } from './state'

const prefix = 'chan.v2.library-'
function read<T>(name: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(prefix + name) ?? 'null') ?? fallback }
  catch { return fallback }
}

// "pending" de versões anteriores já continha os três mapas sem os recibos.
type Snapshot = Metadata & { applied?: string[]; detached?: [string, Metadata][] }
function current(): Snapshot {
  return read('pending', {
    tags: read('tags', {}), usage: read('usage', {}), pins: read('pins', []), applied: read('applied', []),
    detached: read('detached', []),
  })
}

export function useLibraryMetadata() {
  const [initial] = useState(current)
  const [meta, setMeta] = useState<Metadata>(() => ({ tags: initial.tags, pins: initial.pins, usage: initial.usage }))
  const [dirty, setDirty] = useState(() => !!read('pending', null))
  // O histórico de disco é da sessão. Guardar só os mapas destacados pelo
  // desfazer, para um refazer já publicado e interrompido antes de persistir.
  const [detached] = useState(() => new Map(initial.detached))
  const applied = useRef(new Set(initial.applied))
  const checked = useRef('')
  const owner = useRef('')
  const latest = useRef(meta)

  // O recibo e os três mapas entram juntos no mesmo setItem atômico. Um encerramento
  // antes da confirmação ao main não pode aplicar uma troca de nomes pela segunda vez.
  function persist(value: Metadata, ids: string[] = [], token = owner.current) {
    owner.current = token
    for (const id of ids) applied.current.add(id)
    const receipts = [...applied.current]
    latest.current = value
    setMeta(value)
    try {
      const snapshot = { ...value, applied: receipts, detached: [...detached] }
      localStorage.setItem(prefix + 'pending', JSON.stringify(snapshot))
      for (const [name, items] of Object.entries(snapshot)) localStorage.setItem(prefix + name, JSON.stringify(items))
      localStorage.removeItem(prefix + 'pending')
      setDirty(false)
    } catch { setDirty(true); return }
    if (token && receipts.length) {
      void request(() => window.chan.acknowledgeLibrary(token, receipts)).then(result => {
        if (result.ok) for (const id of result.value) applied.current.delete(id)
      })
    }
  }

  const recover = useEventCallback((token: string, prefix: string, notify: (message: string) => void) => {
    if (checked.current === token) return
    let alive = true
    void request(() => window.chan.recoverLibrary(token)).then(result => {
      if (!alive) return
      if (!result.ok) { notify(result.error); return }
      checked.current = token
      owner.current = token
      const { batches, notices } = result.value
      let next = latest.current
      for (const batch of batches) {
        if (batch.ids.every(id => applied.current.has(id))) continue
        next = updatePaths(next, prefix, batch.changes, detached)
      }
      if (batches.length || dirty || applied.current.size) persist(next, batches.flatMap(b => b.ids), token)
      if (notices.length) notify(notices.join(' '))
    })
    return () => { alive = false }
  })
  return { meta, dirty, persist, recover, detached }
}
