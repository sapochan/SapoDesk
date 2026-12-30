import { useToolAppearance } from './Appearance'
import { useEffect, useState } from 'react'
import type { Engine, SearchBar, SearchState } from '../shared/internet'
import { formatBytes } from '../shared/files'
import { useImageEngine } from './image-engine'
import { Icon } from './ui'
import './image-search.css'

declare global { interface Window { searchBar?: SearchBar } }

export function ImageSearch({ bar }: { bar: SearchBar }) {
  useToolAppearance()
  const [engine, setEngine] = useImageEngine()
  const [query, setQuery] = useState('')
  const [gif, setGif] = useState(false)
  const [state, set] = useState<SearchState>()
  useEffect(() => {
    document.title = 'Pesquisa avançada · SapoDesk'
    const off = bar.listen(value => {
      if (value.initial) {
        setQuery(value.initial.query)
        setGif(value.initial.gif)
        setEngine(value.initial.engine)
      }
      set(value)
    })
    bar.send('ready')
    return off
  }, [bar])
  const loading = state?.loading
  const transfer = state?.transfer
  const busy = transfer?.active
  function submit(provider = engine, animated = gif) {
    if (query.trim()) bar.send({ engine: provider, query, gif: animated })
  }
  return <main className="image-browser">
    <form onSubmit={e => { e.preventDefault(); submit() }}>
      <button type="button" className="icon-button" title="Voltar" aria-label="Voltar" disabled={!state?.back}
        onClick={() => bar.send('back')}><Icon name="back" /></button>
      <button type="button" className="icon-button" title="Avançar" aria-label="Avançar" disabled={!state?.forward}
        onClick={() => bar.send('forward')}><Icon name="next" /></button>
      <button type="button" className="icon-button" title={loading ? 'Interromper' : 'Atualizar'} disabled={!loading && !state?.host}
        onClick={() => bar.send(loading ? 'stop' : 'reload')}><Icon name={loading ? 'close' : 'refresh'} /></button>
      <select aria-label="Mecanismo de busca" value={engine} onChange={e => {
        const value = e.target.value as Engine
        setEngine(value)
        submit(value)
      }}>
        <option value="google">Google Imagens</option>
        <option value="bing">Bing Imagens</option>
        <option value="duckduckgo">DuckDuckGo Imagens</option>
      </select>
      <input autoFocus autoComplete="off" type="search" aria-label="Pesquisa" maxLength={500} placeholder="Buscar na internet"
        value={query} onChange={e => setQuery(e.target.value)} />
      <button type="button" className="ghost" aria-pressed={gif} onClick={() => { setGif(!gif); submit(engine, !gif) }}>GIFs</button>
      <button className="primary" disabled={!query.trim()}>Buscar</button>
      <button type="button" className="icon-button" title="Abrir no navegador externo" disabled={!state?.host}
        onClick={() => bar.send('external')}><Icon name="external" /></button>
    </form>
    <div className="search-status">
      <strong title={state?.destination}>{state?.destination}</strong>
      <span className="muted">{state?.host}</span>
      <span role="status" title={state?.error || transfer?.message} className={state?.error || transfer?.error ? 'danger' : ''}>
        {state?.error || transfer?.message || (loading ? 'Carregando…' : '')}
      </span>
      {busy && <><progress value={transfer.total ? transfer.received : undefined} max={transfer.total} />
        {formatBytes(transfer.received)}<button onClick={() => bar.send('cancel')}>Cancelar</button></>}
      {!!state?.selected && <>
        {state.attach && <button disabled={busy} className="text-link" onClick={() => bar.send('attach')}>Anexar ({state.selected})</button>}
        <button disabled={busy} className="text-link" onClick={() => bar.send('save')}>Salvar na /b/ folder ({state.selected})</button>
        <button className="icon-button" title="Limpar seleção" onClick={() => bar.send('clear')}><Icon name="close" /></button>
      </>}
    </div>
    <p className="muted">Imagens e GIFs · {engine === 'google' ? 'Google' : engine === 'bing' ? 'Bing' : 'DuckDuckGo'}</p>
  </main>
}
