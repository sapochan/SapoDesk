import { useContext, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { stableMediaKey, present, type Context, type Inbox, type Notification } from '../shared/notifications'
import type { Quote } from '../shared/domain'
import { StaticGif } from './reading'
import { YoutubeCover } from './YoutubeCover'
import { HideImagesContext, MediaRecoveryContext, ReadingText, type Target } from './state'
import { Menu, MenuAction, ScrollButtons } from './ui'

type Events = {
  inbox: Inbox; setInbox: Dispatch<SetStateAction<Inbox>>; follow: (quote: Quote) => void
  visible: (quote: Quote) => boolean
}
type BellProps = Events & {
  watch?: { target: Target; enabled: boolean; toggle: () => void }
  viewAll: () => void
}

function mark(setInbox: Events['setInbox'], item?: Notification) {
  setInbox(state => ({ ...state, items: state.items.map(entry =>
    !item || item === entry ? { ...entry, read: !item?.read } : entry) }))
}

function message({ kind, count }: Notification) {
  return kind === 'quote' ? 'Responderam ao seu post' : kind === 'thread'
    ? count === 1 ? 'Nova resposta' : count + ' novas respostas' : count === 1 ? 'Novo fio' : count + ' novos fios'
}

export function NotificationBell(props: BellProps) {
  const count = props.inbox.items.filter(item => !item.read).length
  return <Menu label="Notificações" icon="bell" badge={count} className="notification-bell" popupClass="notification-popover">
    {close => <Recent {...props} close={close} />}
  </Menu>
}

function Recent({ inbox, setInbox, follow, visible, watch, viewAll, close }: BellProps & { close: () => void }) {
  const [onlyUnread, setOnlyUnread] = useState(false)
  const display = useContext(ReadingText)
  const shown = inbox.items.filter(item => !onlyUnread || !item.read).slice(0, 8)
  return <>
    <header className="notification-tools">
      <div className="segmented board-view-switch">
        <button aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>Todas</button>
        <button aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>Não lidas</button>
      </div>
      <button className="text-link" onClick={() => mark(setInbox)}>Marcar todas como lidas</button>
    </header>
    <div className="recent-events">
      {!shown.length && <p className="muted">{onlyUnread ? 'Tudo em dia.' : 'Nenhuma notificação.'}</p>}
      {shown.map(item => {
        const { source } = item
        return <button key={item.kind + ':' + source.board + ':' + source.postId}
          className={'recent-event' + (item.read ? '' : ' unread')}
          onClick={() => { if (!item.read) mark(setInbox, item); close(); follow(source) }}>
          <span><strong>/{source.board}/</strong> {message(item)}<time>{date.format(item.time)}</time></span>
          <span>#{source.postId} · {visible(source) ? present(source.excerpt, source.links, display) || 'Sem texto' : 'Conteúdo oculto'}</span>
        </button>
      })}
    </div>
    <footer>
      {watch && <label><input type="checkbox" checked={watch.enabled} onChange={watch.toggle} />
        {watch.target.threadId === undefined ? 'Avisar sobre novos fios em /' + watch.target.board + '/'
          : 'Avisar sobre respostas no fio #' + watch.target.threadId}</label>}
      <button className="text-link notification-all" onClick={() => { close(); viewAll() }}>Ver todas</button>
    </footer>
  </>
}

const filters = ['Todas', 'Quotes', 'Acompanhados']
const date = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function EventThumb({ url, animate }: { url: string; animate: boolean }) {
  const revision = useContext(MediaRecoveryContext)
  const [failedAt, setFailedAt] = useState<number>()
  if (failedAt === revision) return null
  const src = failedAt === undefined ? url : url + '?retry=' + revision
  return !animate && /\.gif$/i.test(url)
    ? <StaticGif key={src} limit={44} url={src} name="" onError={() => setFailedAt(revision)} />
    : <img loading="lazy" alt="" src={src} onError={() => setFailedAt(revision)} />
}

export function Notifications({ animateGif, inbox, setInbox, follow, visible, mediaHidden, close }: Events & {
  animateGif: boolean; mediaHidden: string[]; close: () => void
}) {
  const viewport = useRef<HTMLElement>(null)
  const [filter, setFilter] = useState(0)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const hideImages = useContext(HideImagesContext)
  const display = useContext(ReadingText)
  const count = inbox.items.filter(item => !item.read).length
  const shown = inbox.items.filter(item => (!onlyUnread || !item.read)
    && (!filter || (filter === 1) === (item.kind === 'quote')))
  function snippet(post: Context, mine = false) {
    const show = visible(post)
    return <div className={mine ? 'event-snippet mine' : 'event-snippet'}>
      {show && !hideImages && post.thumb && !mediaHidden.includes(stableMediaKey(post.mediaKey ?? '')) &&
        <EventThumb key={post.thumb} url={post.thumb} animate={animateGif} />}
      {show && !hideImages && post.youtube && !mediaHidden.includes(stableMediaKey(post.mediaKey ?? '')) &&
        <YoutubeCover surface="notification" id={post.youtube} />}
      <span><b>{mine && 'Você · '}#{post.postId}</b> {show ? present(post.excerpt, post.links, display) || 'Sem texto' : 'Conteúdo oculto'}</span>
    </div>
  }

  return <section className="manager notifications" ref={viewport}>
    <header className="toolbar reader-header">
      <div className="context-title"><h1>Notificações</h1>{!!count && <small>{count} não {count === 1 ? 'lida' : 'lidas'}</small>}</div>
      <button className="ghost" onClick={close}>Voltar ao leitor</button>
    </header>
    <div className="notification-tools">
      <div className="segmented board-view-switch">{filters.map((label, index) =>
        <button key={label} aria-pressed={filter === index} onClick={() => setFilter(index)}>{label}</button>)}</div>
      <label><input type="checkbox" checked={onlyUnread} onChange={event => setOnlyUnread(event.target.checked)} /> Não lidas</label>
      <Menu label="Ações das notificações">{dismiss => <>
        <MenuAction onClick={() => { mark(setInbox); dismiss() }}>Marcar todas como lidas</MenuAction>
        <MenuAction danger onClick={() => { setInbox(state => ({ ...state, items: [] })); dismiss() }}>Limpar notificações</MenuAction>
      </>}</Menu>
    </div>
    <div className="event-list">
      {!shown.length && <p className="muted">Nenhuma notificação nesta seleção.</p>}
      {shown.map(item => {
        const { source, mine, kind } = item
        return <article key={kind + ':' + source.board + ':' + source.postId} className={'event-row' + (item.read ? '' : ' unread')}>
          <header><strong>/{source.board}/</strong> {message(item)}<time>{date.format(item.time)}</time></header>
          <h2>Fio #{source.threadId} {visible({ ...source, postId: source.threadId }) && present(item.title, item.titleLinks, display)}</h2>
          {mine && snippet(mine, true)}
          {snippet(source)}
          {item.unavailable && <small>Origem indisponível na última consulta. Trecho salvo acima.</small>}
          <footer>
            <button className="text-link" onClick={() => { if (!item.read) mark(setInbox, item); follow(source) }}>
              {kind === 'board' ? 'Abrir fio' : 'Abrir resposta'} #{source.postId}
            </button>
            <button className="ghost" onClick={() => mark(setInbox, item)}>Marcar como {item.read ? 'não lida' : 'lida'}</button>
          </footer>
        </article>
      })}
    </div>
    <ScrollButtons viewport={viewport} active />
  </section>
}
