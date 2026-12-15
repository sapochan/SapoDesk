import type { ReactNode } from 'react'
import type { BoardPage } from '../shared/domain'
import { tabKey, type Saved, type Target } from './state'
import { Icon } from './ui'

export function BoardView({ data, hidden, busy, onPage, open, renderThread }: {
  data: BoardPage; hidden: Saved[]; busy: boolean
  onPage: (page: number) => void; open: (target: Target, background?: boolean) => void
  renderThread: (thread: BoardPage['threads'][number]['thread'], omittedNotice: ReactNode) => ReactNode
}) {
  const suppressed = new Set(hidden.filter(item => item.post === undefined).map(item => tabKey(item.target)))
  const visible = data.threads.filter(({ thread }) => !suppressed.has(tabKey({ board: thread.board, threadId: thread.id })))
  const pagination = (position: 'top' | 'bottom') => <nav className="board-pagination" aria-label={position === 'top' ? 'Paginação da board' : 'Paginação ao fim da board'}>
    <button type="button" className="secondary" disabled={busy || data.page === 0} onClick={() => onPage(data.page - 1)}><Icon name="back" />Anterior</button>
    <span>Página {data.page + 1}</span>
    <button type="button" className="secondary" disabled={busy || !data.hasNext} onClick={() => onPage(data.page + 1)}>Próxima<Icon name="next" /></button>
  </nav>
  return <section className="board-reading" aria-label={'Board /' + data.board + '/'}>
    {pagination('top')}
    {!visible.length && <p className="muted">Nenhum fio visível nesta página.</p>}
    {visible.map(({ thread, totalReplies }) => {
      const target = { board: thread.board, threadId: thread.id }
      const omitted = totalReplies === null ? null : Math.max(0, totalReplies - thread.replies.length)
      return <section key={tabKey(target)} className="board-thread-preview" aria-label={'Fio #' + thread.id}>
        <div className="board-thread-heading">
          <span className="muted">{totalReplies === null ? 'Respostas recentes' : `${totalReplies} ${totalReplies === 1 ? 'resposta' : 'respostas'}`}</span>
          <button type="button" className="text-link" onClick={event => open(target, event.ctrlKey || event.metaKey)}
            onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
            onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open(target, true) } }}>Abrir fio <Icon name="next" /></button>
        </div>
        {renderThread(thread, omitted !== null && omitted > 0 ? <div className="board-omitted">{omitted} {omitted === 1 ? 'resposta omitida' : 'respostas omitidas'} · <button type="button" className="text-link" onClick={() => open(target)}>Ver fio completo</button></div> : undefined)}
      </section>
    })}
    {pagination('bottom')}
  </section>
}
