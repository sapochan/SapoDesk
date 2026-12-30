import { useMemo, useRef, useState } from 'react'
import type { Board, ThreadSummary } from '../shared/domain'
import { catalogItems, mergedCatalog, mixedBoardPage } from '../shared/catalog'
import { filterBoards } from '../shared/navigation'
import type { Snapshot } from '../shared/updates'
import type { CatalogPreferences } from './Catalog'
import { tabKey, useLocal, type Saved } from './state'
import { Icon, Menu, MenuAction } from './ui'
import './overboard.css'

export function OverboardPicker({ boards, selected, apply }: {
  boards: Board[]; selected: string[]; apply: (codes: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const [checked, setChecked] = useState(() => new Set(selected))
  const matches = filterBoards(boards, query)
  return <section className="overboard-picker" aria-label="Escolher boards">
    <h2>Escolha as boards da Overboard</h2>
    <div className="search-field"><Icon name="search" />
      <input type="search" aria-label="Buscar boards" placeholder="Código ou nome" value={query}
        onChange={event => setQuery(event.target.value)} />
    </div>
    <div className="compact-controls">
      <button className="text-link" onClick={() => setChecked(new Set(boards.map(board => board.code)))}>Selecionar todas</button>
      <button className="text-link" onClick={() => setChecked(new Set())}>Desmarcar todas</button>
    </div>
    <div className="overboard-choices">
      {matches.map(({ code, name }) => <label key={code}>
        <input type="checkbox" value={code} checked={checked.has(code)} onChange={event => {
          const next = new Set(checked)
          if (event.target.checked) next.add(code)
          else next.delete(code)
          setChecked(next)
        }} />
        <strong>/{code}/</strong> {name}
      </label>)}
      {!matches.length && <p className="muted">Nenhuma board encontrada.</p>}
    </div>
    <button className="primary overboard-apply" onClick={() => apply([...checked])}>Aplicar seleção ({checked.size})</button>
  </section>
}

export function OverboardCreate({ codes, create, compact }: {
  codes: string[]; create: (code: string) => void; compact?: boolean
}) {
  return <Menu label={compact ? 'Novo fio na Overboard' : 'Criar fio na Overboard'} icon="plus"
    className={compact ? 'new-thread-tab' : 'overboard-create'} text={compact ? undefined : 'Criar fio'}
    popupClass="overboard-destination">{close => <>
    <strong>Criar fio em qual board?</strong>
    {codes.map(code => <MenuAction key={code} onClick={() => { close(); create(code) }}>/{code}/</MenuAction>)}
  </>}</Menu>
}

// Os dados são os mesmos snapshots do agendador, sem consulta ou cache de rede próprio.
// Pausar a montagem da coleção enquanto a aba está oculta. Um fio atualizado em outra
// aba também não precisa reconstruir a grade inteira.
function useCatalogs(codes: string[], active: boolean, snapshots: Record<string, Snapshot>) {
  const previous = useRef<{ parts: (Snapshot | undefined)[]; data: ThreadSummary[] }>({ parts: [], data: [] })
  return useMemo(() => {
    const parts = codes.map(board => snapshots[tabKey({ board })])
    const last = previous.current
    if (!codes.length) previous.current = { parts, data: [] }
    else if (active && (parts.length !== last.parts.length || parts.some((part, index) => part !== last.parts[index]))) {
      previous.current = { parts, data: mergedCatalog(codes, snapshots) }
    }
    return previous.current.data
  }, [active, codes, snapshots])
}

export function useOverboard(codes: string[], active: boolean, asBoard: boolean, defaults: CatalogPreferences,
  snapshots: Record<string, Snapshot>, loading: Record<string, boolean>, errors: Record<string, string>, hidden: Saved[], pins: string[]) {
  const [preferences, setPreferences] = useLocal<CatalogPreferences>('overboard-catalog', { ...defaults, sort: 'activity' })
  const [search, setSearch] = useLocal('overboard-query', '')
  const [pages, setPages] = useLocal('overboard-pages', { board: 0, catalog: 0 })
  const data = useCatalogs(codes, active, snapshots)
  const sorted = useMemo(() => catalogItems(preferences.hideLocked ? data.filter(item => !item.locked) : data,
    search, preferences.sort, hidden, pins, true), [data, hidden, pins, search, preferences.hideLocked, preferences.sort])
  const size = asBoard ? 15 : 300
  const mode = asBoard ? 'board' : 'catalog'
  const total = Math.max(1, Math.ceil(sorted.length / size))
  const waiting = codes.some(board => !snapshots[tabKey({ board })] && !errors[tabKey({ board })])
  const page = waiting ? pages[mode] : Math.min(total - 1, pages[mode])
  const shown = useMemo(() => sorted.slice(page * size, (page + 1) * size), [sorted, page, size])
  const boardPage = useMemo(() => asBoard ? mixedBoardPage(shown, page, page + 1 < total) : undefined, [asBoard, shown, page, total])
  const failed = codes.filter(board => errors[tabKey({ board })])
  const busy = waiting || codes.some(board => loading[tabKey({ board })])
  function resetPages() { setPages({ board: 0, catalog: 0 }) }
  return {
    data, shown, preferences, boardPage, page, total, search, failed, busy, waiting, resetPages,
    changePage: (value: number) => setPages(current => ({ ...current, [mode]: value })),
    changeSearch: (value: string) => { setSearch(value); resetPages() },
    changePreferences: (value: CatalogPreferences) => {
      if (value.sort !== preferences.sort || value.hideLocked !== preferences.hideLocked) resetPages()
      setPreferences(value)
    },
  }
}

export function OverboardPages({ page, total, changePage }: Pick<ReturnType<typeof useOverboard>, 'page' | 'total' | 'changePage'>) {
  if (total <= 1) return null
  return <nav className="board-pagination" aria-label="Paginação da Overboard">
    <button className="secondary" disabled={!page} onClick={() => changePage(page - 1)}><Icon name="back" />Anterior</button>
    <span>Página {page + 1} de {total}</span>
    <button className="secondary" disabled={page + 1 >= total} onClick={() => changePage(page + 1)}>Próxima<Icon name="next" /></button>
  </nav>
}
