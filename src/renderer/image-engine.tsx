import { useSyncExternalStore } from 'react'
import type { Target } from './state'
import { request } from './Panel'
import type { BrowserStatus, Engine, ImageResult, SearchQuery } from '../shared/internet'

const key = 'chan.v2.image-engine'
export const engines = {bing:'Bing Imagens', google:'Google Imagens', duckduckgo:'DuckDuckGo Imagens'}
function read(): Engine {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (value === 'google' || value === 'duckduckgo' || value === 'bing') return value
  } catch { /* Perfil ainda não configurado. */ }
  return 'bing'
}
let current = read()
const listeners = new Set<() => void>()
function choose(value: Engine) {
  current = value
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* Só nesta sessão. */ }
  listeners.forEach(fn => fn())
}
window.addEventListener('storage', event => {
  if (event.key === key) {
    current = read()
    listeners.forEach(fn => fn())
  }
})
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export function useImageEngine() {
  return [useSyncExternalStore(subscribe, () => current), choose] as const
}

type Results = {
  id?: string; search?: SearchQuery; items: ImageResult[]; busy?: boolean; page?: boolean
  message?: string; status?: BrowserStatus; end?: boolean
}

// Uma pesquisa transitória por aplicativo. Sobrevive à troca de apresentação do
// rascunho (inclusive ao abrir o editor), nunca passa pelo armazenamento local.
export class ImageSession {
  query = ''
  gif = false
  scroll = 0
  private value: Results = {items: []}
  private listeners = new Set<() => void>()
  read = () => this.value
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => { this.listeners.delete(notify) }
  }
  change(patch: Partial<Results>) {
    this.value = { ...this.value, ...patch }
    this.listeners.forEach(fn => fn())
  }
  close() {
    const id = this.value.id
    if (id) void window.chan.imagePanel(id, {action:'close'})
    this.value = {items: []}
  }
  async load(target: Target, engine: Engine, animate: boolean, action: 'search' | 'more' | 'read') {
    const fresh = action === 'search'
    const search = fresh ? {engine, query:this.query.trim(), gif:this.gif} : this.value.search
    if (!search?.query || (!fresh && this.value.busy)) return
    if (fresh) {
      this.scroll = 0
      this.value = {id:crypto.randomUUID(), search, items:[]}
    }
    const id = this.value.id!
    this.change({busy:true, message:'', page:false})
    const result = await request(() => window.chan.imagePanel(id, fresh
      ? {action:'search', search, animate, destination:{target}} : {action}))
    if (id !== this.value.id) return
    if (!result.ok || !result.value) {
      this.change({busy:false, message:result.ok ? 'Pesquisa aberta em outra janela.' : result.error})
      return
    }
    const {items, message} = result.value
    const previous = this.value.items
    const key = (item: ImageResult) => item.original ?? item.page
    const unique = new Map(previous.map(item => [key(item),item]))
    for (const item of items) if (!unique.has(key(item))) unique.set(key(item), item)
    const end = unique.size <= previous.length
    this.change({busy:false, items:[...unique.values()].slice(-90), end,
      page:!unique.size || !!message, message})
  }
}

export function EngineSelector({engine, select}: {engine:Engine; select:(value:Engine)=>void}) {
  return <select aria-label="Mecanismo de busca" title={engines[engine]} value={engine} onChange={e=>select(e.target.value as Engine)}>
    {Object.entries(engines).map(([value,name])=><option key={value} value={value}>{name}</option>)}
  </select>
}
