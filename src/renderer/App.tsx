import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { DeleteDialog } from './DeleteDialog'
import type { DeletionTarget, PersonalPost, PostingEvent } from '../shared/composer'
import { ComposerContext, ComposerPair, ComposerSettings, useComposer } from './Composer'
import { MediaLibrary } from './MediaLibrary'
import type { Attachment, Board, BoardDiscovery, ChanClient, Quote, SessionEvent, Thread, ThreadSummary } from '../shared/domain'
import { boardCode } from '../shared/site'
import { Catalog, type CatalogPreferences } from './Catalog'
import { lookupPost, Panel, request } from './Panel'
import { Icon, Menu, MenuAction } from './ui'
import { ThreadPosts } from './reading'
import { MediaRecoveryContext, minimumInterval, savedKey, tabKey, useLocal, type Position, type Saved, type Tab, type Target } from './state'

declare global {
  interface Window { chan: ChanClient }
}

type Manager = 'favorites' | 'hidden' | 'media' | 'history' | 'settings'
const labelFor = (target: Target) => '/' + target.board + '/' + (target.threadId === undefined ? '' : ' #' + target.threadId)
const initialPreferences: CatalogPreferences = { sort: 'activity', layout: 'grid', size: 220 }

export function App() {
  const composer = useComposer()
  const [hiddenBoards, setHiddenBoards] = useLocal<Board[]>('hidden-boards', [])
  const [undoBoard, setUndoBoard] = useState<Board>()
  const [deleting, setDeleting] = useState<DeletionTarget>()
  const [rainbow, setRainbow] = useLocal('rainbow-posts', true)
  const [threaded, setThreaded] = useLocal('threaded-reading', false)
  const [treeReveal, setTreeReveal] = useState<Record<string, number>>({})
  const [own, setOwn] = useLocal<PersonalPost[]>('personal-posts', [])
  const [replyNotices, setReplyNotices] = useLocal<string[]>('personal-replies', [])
  const seenReplyNotices = useRef(new Set(replyNotices))
  const [historyQuery, setHistoryQuery] = useState('')
  const [mediaHidden, setMediaHidden] = useLocal<string[]>('hidden-media', [])
  const [animateGif, setAnimateGif] = useLocal('animate-gif', true)
  const [undoMedia, setUndoMedia] = useState<string[]>([])
  const [libraryTarget, setLibraryTarget] = useState<Target>()
  const [mediaFolder, setMediaFolder] = useLocal('library-location', '')
  const [revisions, setRevisions] = useState<Record<string, number>>({})
  const eventHandler = useRef<(event: PostingEvent) => void>(() => {})
  const [tabs, setTabs] = useLocal<Tab[]>('tabs', [])
  const [active, setActive] = useLocal<string>('active', '')
  const [closed, setClosed] = useLocal<Tab[]>('closed', [])
  const [positions, setPositions] = useLocal<Record<string, Position>>('positions', {})
  const [hidden, setHidden] = useLocal<Saved[]>('hidden', [])
  const [favorites, setFavorites] = useLocal<Saved[]>('favorites', [])
  const [pins, setPins] = useLocal<string[]>('pins', [])
  const [preferences, setPreferences] = useLocal('catalog', initialPreferences)
  const [known, setKnown] = useLocal<Record<string, number[]>>('known', {})
  const [interval, setIntervalSeconds] = useLocal('interval', 30)
  const [manager, setManager] = useState<Manager>()
  const [discovery, setDiscovery] = useState<BoardDiscovery>()
  const [discovering, setDiscovering] = useState(false)
  const [sessionAccess, setSessionAccess] = useState<SessionEvent>()
  const [mediaRevision, setMediaRevision] = useState(0)
  const [errorRetry, setErrorRetry] = useState(0)
  const [manual, setManual] = useState('')
  const [notice, setNotice] = useState('')
  const [undo, setUndo] = useState<Saved>()
  const [unread, setUnread] = useState<Record<string, number>>({})
  const [newlySeen, setNewlySeen] = useState<Record<string, number[]>>({})
  const [snapshots, setSnapshots] = useState<Record<string, Thread | ThreadSummary[]>>({})
  const [preload, setPreload] = useState<string[]>([])
  const [previewCache, setPreviewCache] = useState<Record<string, Thread>>({})
  const pendingPreviews = useRef(new Set<string>())
  const [jump, setJump] = useState<{ key: string; post: number }>()
  const [now, setNow] = useState(Date.now)
  const [collapsed, setCollapsed] = useLocal('sidebar-collapsed', false)
  const dragging = useRef<string | undefined>(undefined)
  const knownRef = useRef(known)
  const discoveryRef = useRef(discovery)
  discoveryRef.current = discovery
  const sessionEventHandler = useRef<(event: SessionEvent) => void>(() => {})

  const discover = useCallback(async () => {
    setDiscovering(true)
    const result = await request(() => window.chan.discover())
    if (result.ok) setDiscovery(result.value)
    else setNotice(result.error)
    setDiscovering(false)
  }, [])

  useEffect(() => { void discover() }, [discover])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const shownActive = tabs.some(tab => tabKey(tab) === active) ? active : tabs[0] ? tabKey(tabs[0]) : ''
  useEffect(() => window.chan.postingEvents(event => eventHandler.current(event)), [])

  sessionEventHandler.current = event => {
    setSessionAccess(event)
    if (event.state === 'restored' && event.revision > 0) {
      composer.resetUnloadedOptions()
      setMediaRevision(event.revision)
      setErrorRetry(event.revision)
      if (discoveryRef.current?.source === 'historical') void discover()
      setNotice(current => !current || /verifica|acesso restrito|página html/i.test(current)
        ? (event.message ?? '') : current)
    }
  }

  useEffect(() => {
    const unsubscribe = window.chan.sessionEvents?.(event => sessionEventHandler.current(event))
    void request(() => window.chan.sessionState()).then(result => {
      if (result.ok && (result.value.state !== 'ok' || result.value.revision > 0)) {
        sessionEventHandler.current(result.value)
      }
    })
    return () => { unsubscribe?.() }
  }, [])

  eventHandler.current = event => {
    composer.postingEvent(event)
    if (event.state === 'confirmed') {
      const record = event.post
      setOwn(items => [record, ...items.filter(item => item.board !== record.board || item.postId !== record.postId)])
      const threadTarget = { board: record.board, threadId: record.threadId }
      setRevisions(current => {
        const next = { ...current }
        for (const target of [threadTarget, { board: record.board }]) next[tabKey(target)] = (next[tabKey(target)] ?? 0) + 1
        return next
      })
      open(threadTarget, false, record.postId)
      setNotice(record.created ? 'Fio publicado e confirmado.' : 'Post publicado e confirmado.')
    } else if (event.state === 'uncertain' || event.state === 'error') setNotice(event.message)
  }

  useEffect(() => {
    if (!own.length) return
    const ownByPost = new Map(own.map(record => [record.board + ':' + record.postId, record]))
    const seen = seenReplyNotices.current
    const newReplies: { board: string; id: number }[] = []
    for (const data of Object.values(snapshots)) {
      if (Array.isArray(data)) continue
      for (const post of data.replies) {
        const key = data.board + ':' + post.id
        if (seen.has(key) || ownByPost.has(key)) continue
        if (post.comment.some(part => {
          if (!part.quote) return false
          const record = ownByPost.get(part.quote.board + ':' + part.quote.postId)
          return record && (post.timestamp === null || post.timestamp + 1000 >= record.date)
        })) {
          seen.add(key)
          newReplies.push({ board: data.board, id: post.id })
        }
      }
    }
    if (newReplies.length) {
      setReplyNotices([...seen].slice(-1000))
      const last = newReplies.at(-1)!
      setNotice(newReplies.length === 1 ? 'Nova resposta citando você em /' + last.board + '/, post #' + last.id + '.'
        : newReplies.length + ' novas respostas citam seus posts.')
    }
  }, [snapshots, own, setReplyNotices])

  const ordered = [...tabs].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))

  function open(target: Tab, background = false, post?: number) {
    const key = tabKey(target)
    setTabs(items => items.some(item => tabKey(item) === key) ? items : [...items, target])
    setClosed(items => items.filter(item => tabKey(item) !== key))
    if (!background || !shownActive) {
      setActive(key)
      setManager(undefined)
      setNotice('')
    } else {
      setPreload(items => items.includes(key) ? items : [...items, key])
      setNotice(labelFor(target) + ' aberto em segundo plano.')
    }
    if (post !== undefined) setJump({ key, post })
    if (target.threadId !== undefined) {
      const catalogKey = tabKey({ board: target.board })
      setNewlySeen(value => ({ ...value, [catalogKey]: value[catalogKey]?.filter(id => id !== target.threadId) ?? [] }))
    }
  }

  function close(tab: Tab) {
    const key = tabKey(tab)
    const index = ordered.findIndex(item => tabKey(item) === key)
    if (shownActive === key) {
      const next = ordered[index + 1] ?? ordered[index - 1]
      setActive(next ? tabKey(next) : '')
    }
    setTabs(items => items.filter(item => tabKey(item) !== key))
    setPreload(items => items.filter(item => item !== key))
    setClosed(items => [tab, ...items.filter(item => tabKey(item) !== key)].slice(0, 12))
    setSnapshots(items => {
      const next = { ...items }
      delete next[key]
      return next
    })
  }

  function reorder(from: string, to: string) {
    if (from === to) return
    setTabs(items => {
      const origin = items.findIndex(tab => tabKey(tab) === from)
      const destination = items.findIndex(tab => tabKey(tab) === to)
      if (origin < 0 || destination < 0 || !!items[origin].pinned !== !!items[destination].pinned) return items
      const result = [...items]
      const [tab] = result.splice(origin, 1)
      result.splice(destination, 0, tab)
      return result
    })
  }

  function chooseManual(event: FormEvent) {
    event.preventDefault()
    const value = manual.trim().replace(/^\/|\/$/g, '')
    const exact = boards?.find(board => board.code.toLocaleLowerCase('pt-BR') === boardQuery)
    const found = exact ?? (boards?.length === 1 ? boards[0] : undefined)
    try { open({ board: found?.code ?? boardCode(value) }) }
    catch { setNotice('Código de board inválido.') }
  }

  async function openOfficial(target?: Target) {
    setNotice('')
    const result = await request(() => window.chan.openSite(target?.board, target?.threadId))
    if (!result.ok) setNotice(result.error)
  }

  function hide(item: Saved) {
    setHidden(items => items.some(entry => savedKey(entry) === savedKey(item)) ? items : [...items, item])
    setUndo(item)
  }

  function restore(item: Saved) {
    setHidden(items => items.filter(entry => savedKey(entry) !== savedKey(item)))
    setUndo(value => value && savedKey(value) === savedKey(item) ? undefined : value)
  }

  function favorite(item: Saved) {
    setFavorites(items => items.some(entry => savedKey(entry) === savedKey(item))
      ? items.filter(entry => savedKey(entry) !== savedKey(item)) : [...items, item])
  }

  const save = useCallback((key: string, position: Position) => {
    setPositions(value => {
      const previous = value[key]
      return previous?.top === position.top && previous?.anchor === position.anchor
        && previous?.offset === position.offset && previous?.read === position.read ? value : { ...value, [key]: position }
    })
  }, [setPositions])

  const onUnread = useCallback((key: string, count: number) => {
    setUnread(values => values[key] === count ? values : { ...values, [key]: count })
  }, [])

  const onSnapshot = useCallback((key: string, data: Thread | ThreadSummary[]) => {
    setSnapshots(items => ({ ...items, [key]: data }))
    if (!Array.isArray(data)) return
    const ids = data.map(thread => thread.id)
    const previous = knownRef.current[key]
    if (previous) {
      const prior = new Set(previous)
      const additions = ids.filter(id => !prior.has(id))
      if (additions.length) setNewlySeen(values => ({
        ...values, [key]: [...new Set([...(values[key] ?? []), ...additions])].filter(id => ids.includes(id)),
      }))
    }
    knownRef.current = { ...knownRef.current, [key]: ids }
    setKnown(knownRef.current)
  }, [setKnown])

  function hideBoard(board: Board) {
    setHiddenBoards(items => items.some(item => item.code === board.code) ? items : [...items, board])
    setUndoBoard(board)
  }

  function restoreBoard(code?: string) {
    setHiddenBoards(items => code ? items.filter(item => item.code !== code) : [])
    setUndoBoard(current => !code || current?.code === code ? undefined : current)
  }

  function preserveAnchor(viewport: HTMLDivElement | null, action: () => void) {
    const items = viewport?.querySelectorAll<HTMLElement>('[data-post]')
    const bounds = viewport?.getBoundingClientRect()
    const visibleTop = viewport?.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? bounds?.top ?? 0
    const anchor = items && [...items].find(node => node.getBoundingClientRect().bottom > visibleTop)
    const offset = anchor?.getBoundingClientRect().top
    action()
    if (viewport && anchor && offset !== undefined) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (anchor.isConnected) viewport.scrollTop += anchor.getBoundingClientRect().top - offset
      }))
    }
  }

  function confirmedDeletion(target: DeletionTarget) {
    setDeleting(undefined)
    setOwn(items => items.map(item => item.board === target.board && item.threadId === target.threadId
      && (target.kind === 'thread' || item.postId === target.postId)
      ? { ...item, ...(target.kind === 'attachments' ? { attachmentsDeleted: true } : { deleted: true }) } : item))
    setRevisions(values => {
      const next = { ...values }
      for (const view of [{ board: target.board }, { board: target.board, threadId: target.threadId }]) {
        const key = tabKey(view)
        next[key] = (next[key] ?? 0) + 1
      }
      return next
    })
    if (target.kind === 'thread') {
      const tab = tabs.find(item => item.board === target.board && item.threadId === target.threadId)
      if (tab) close(tab)
      open({ board: target.board })
    }
    setNotice(target.kind === 'attachments' ? 'Exclusão dos anexos confirmada.' : target.kind === 'thread'
      ? 'Exclusão do fio confirmada.' : 'Exclusão do post confirmada.')
  }

  function revealTree(target: Target) {
    const key = tabKey(target)
    setTreeReveal(value => ({ ...value, [key]: (value[key] ?? 0) + 1 }))
  }

  function follow(quote: Quote) {
    revealTree(quote)
    open({ board: quote.board, threadId: quote.threadId }, false, quote.postId)
  }

  function library(target?: Target) {
    setLibraryTarget(target ?? tabs.find(tab => tabKey(tab) === shownActive))
    setManager('media')
  }

  function setMedia(keys: string[], hide: boolean) {
    const changed = hide ? keys.filter(key => !mediaHidden.includes(key)) : keys
    setMediaHidden(items => hide ? [...new Set([...items, ...keys])] : items.filter(key => !keys.includes(key)))
    if (hide && changed.length) setUndoMedia(changed)
    if (!hide) setUndoMedia(items => items.filter(key => !keys.includes(key)))
  }

  async function reuse(target: Target, file: Attachment) {
    const result = await request(() => window.chan.importAttachment(file.url, file.name))
    if (result.ok) {
      composer.append(target, [result.value])
      composer.activate(target)
      setNotice('Anexo guardado no rascunho.')
    } else setNotice(result.error)
  }

  async function saveMedia(file: Attachment) {
    const result = await request(() => window.chan.saveLibrary(mediaFolder, file.url, file.name))
    setNotice(result.ok ? 'Arquivo salvo como ' + result.value + '.' : result.error)
  }

  const consumeJump = useCallback(() => setJump(undefined), [])

  function canPreview(quote: Quote) {
    const target = { board: quote.board, threadId: quote.threadId }
    return !hidden.some(item => tabKey(item.target) === tabKey(target) && (item.post === undefined || item.post === quote.postId))
  }

  function preview(quote: Quote) {
    if (!canPreview(quote)) return
    const key = tabKey(quote)
    const snapshot = snapshots[key]
    if ((snapshot && !Array.isArray(snapshot)) || previewCache[key] || pendingPreviews.current.has(key)) return
    pendingPreviews.current.add(key)
    void request(() => window.chan.thread(quote.board, quote.threadId)).then(result => {
      pendingPreviews.current.delete(key)
      if (result.ok) setPreviewCache(previous => Object.fromEntries([...Object.entries(previous), [key, result.value]].slice(-16)))
    })
  }


  const boardQuery = manual.trim().replace(/^\/|\/$/g, '').toLocaleLowerCase('pt-BR')
  const boards = discovery?.boards.filter(board => !boardQuery || board.code.toLocaleLowerCase('pt-BR').includes(boardQuery)
    || board.name.toLocaleLowerCase('pt-BR').includes(boardQuery))
  const visibleBoards = boards?.filter(board => !hiddenBoards.some(item => item.code === board.code))
  const currentBoard = tabs.find(tab => tabKey(tab) === shownActive)?.board
  const destinations: { key: Manager; label: string; icon: string }[] = [
    { key: 'favorites', label: 'Favoritos', icon: 'bookmark' },
    { key: 'media', label: 'Pasta de mídia', icon: 'media' },
    { key: 'history', label: 'Meus posts', icon: 'history' },
    { key: 'hidden', label: 'Ocultos', icon: 'hidden' },
    { key: 'settings', label: 'Configurações', icon: 'settings' },
  ]

  const verificationPending = sessionAccess?.state === 'verifying' || sessionAccess?.state === 'verification-required'

  return <MediaRecoveryContext.Provider value={mediaRevision}><ComposerContext.Provider value={composer}><div className={collapsed ? 'workspace compact' : 'workspace'}>
    <aside className="sidebar">
      <div className="sidebar-top"><h1>1500<span>chan</span></h1>
        <button className="icon-button" aria-label={collapsed ? 'Mostrar barra lateral' : 'Recolher barra lateral'}
          title={collapsed ? 'Mostrar barra lateral' : 'Recolher barra lateral'} onClick={() => setCollapsed(value => !value)}><Icon name="panel" /></button>
      </div>
      <nav className="destinations" aria-label="Aplicativo">
        {destinations.map(({ key, label, icon }) => <button key={key} className="nav-row" aria-current={manager === key ? 'page' : undefined}
          aria-label={label} title={label} onClick={() => key === 'media' ? library() : setManager(key)}>
          <Icon name={icon} /><span>{label}</span>
        </button>)}
      </nav>
      {!collapsed && <section className="board-navigation" aria-label="Boards">
        <div className="section-label"><h2>Boards</h2>
          <button className="icon-button" aria-label="Atualizar lista de boards" title="Atualizar lista de boards" disabled={discovering}
            onClick={() => void discover()}><Icon name="refresh" /></button>
        </div>
        <form onSubmit={chooseManual} className="board-search">
          <Icon name="search" />
          <input id="manual-board" aria-label="Buscar board ou digitar código" value={manual} maxLength={80} placeholder="Buscar ou digitar /board/" onChange={event => setManual(event.target.value)} />
          {manual && <button type="submit" className="icon-button" title="Abrir código digitado" aria-label="Abrir código digitado"><Icon name="next" /></button>}
        </form>
        {discovering && <p role="status" className="navigation-note">Buscando boards…</p>}
        {discovery?.source === 'historical' && <p className="navigation-note" title={discovery.warning}>Lista histórica</p>}
        <nav className="boards" aria-label="Lista de boards">
          {visibleBoards?.map(board => <div className="board-row" key={board.code}><button key={board.code} className="nav-row" title={'/' + board.code + '/ · ' + board.name}
            aria-current={!manager && currentBoard === board.code ? 'page' : undefined}
            onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
            onAuxClick={event => { if (event.button === 1) { event.preventDefault(); open({ board: board.code }, true) } }}
            onContextMenu={event => {
              event.preventDefault()
              event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.board-actions button')?.click()
            }}
            onClick={event => open({ board: board.code }, event.ctrlKey || event.metaKey)}>
            <strong>/{board.code}/</strong><span>{board.name}</span>
          </button><div className="board-actions"><Menu label={'Ações de /' + board.code + '/'}>{close => <>
            <MenuAction icon="hidden" onClick={() => { close(); hideBoard(board) }}>Ocultar board</MenuAction>
          </>}</Menu></div></div>)}
        </nav>
        {!discovering && visibleBoards?.length === 0 && <p className="navigation-note">Enter abre o código digitado.</p>}
      </section>}
      <button className="nav-row site-link" title="Site oficial" aria-label="Site oficial" onClick={() => void openOfficial()}>
        <Icon name="external" /><span>Site oficial</span>
      </button>
    </aside>
    <main>
      <div className="tabbar">
        <div className="tabs" aria-label="Abas abertas">
          {ordered.map((tab, index) => {
            const key = tabKey(tab)
            const selected = !manager && key === shownActive
            return <div className={selected ? 'tab selected' : 'tab'} key={key} draggable
              onDragStart={event => {
                dragging.current = key
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', key)
              }}
              onDragEnd={() => { dragging.current = undefined }}
              onDragOver={event => { if (dragging.current) event.preventDefault() }}
              onDrop={event => {
                event.preventDefault()
                if (dragging.current) reorder(dragging.current, key)
                dragging.current = undefined
              }}>
              <button className="tab-label" aria-current={selected ? 'page' : undefined}
                onClick={() => { setActive(key); setManager(undefined); setNotice('') }}
                onKeyDown={event => {
                  if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
                  event.preventDefault()
                  const neighbor = ordered[index + (event.key === 'ArrowLeft' ? -1 : 1)]
                  if (neighbor) reorder(key, tabKey(neighbor))
                }}
                onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
                onAuxClick={event => { if (event.button === 1) close(tab) }}>
                {labelFor(tab)}{!!unread[key] && <span className="unread-count">{unread[key]}</span>}
              </button>
              <button className="icon-button tab-pin" title={tab.pinned ? 'Desafixar aba' : 'Fixar aba'} aria-label={tab.pinned ? 'Desafixar aba' : 'Fixar aba'}
                aria-pressed={!!tab.pinned} onClick={() => setTabs(items => items.map(item => tabKey(item) === key ? { ...item, pinned: !item.pinned } : item))}><Icon name={tab.pinned ? 'pin' : 'pin-outline'} /></button>
              <button className="icon-button tab-close" aria-label={'Fechar aba ' + labelFor(tab)} title="Fechar aba" onClick={() => close(tab)}><Icon name="close" /></button>
            </div>
          })}
        </div>
        <button className="icon-button reopen-tab" disabled={!closed.length} title="Reabrir a última aba fechada" aria-label="Reabrir aba" onClick={() => { if (closed[0]) open(closed[0]) }}><Icon name="history" /></button>
      </div>
      {(verificationPending || notice || undo || undoBoard || !!undoMedia.length) && <div className="feedback activity" role="status">
        {verificationPending
          ? (sessionAccess.message ?? (sessionAccess.windowOpen
            ? 'Conclua a verificação na janela oficial para liberar as mídias.'
            : 'O site solicita verificação oficial para carregar as mídias.'))
          : notice || (undoBoard ? 'Board /' + undoBoard.code + '/ ocultada.' : undo ? undo.post !== undefined ? 'Post ocultado.' : 'Fio ocultado.' : 'Anexos ocultados.')}
        {verificationPending && <button onClick={() => void request(() => window.chan.verification()).then(result => { if (!result.ok) setNotice(result.error) })}>
          {sessionAccess.windowOpen ? 'Focar verificação' : 'Abrir verificação'}
        </button>}
        {verificationPending && <button onClick={() => void request(() => window.chan.retryMedia()).then(result => { if (!result.ok) setNotice(result.error) })}>
          Tentar após verificar
        </button>}
        {!verificationPending && undo && <button onClick={() => restore(undo)}>Desfazer ocultação</button>}
        {!verificationPending && undoBoard && <button onClick={() => restoreBoard(undoBoard.code)}>Desfazer ocultação da board</button>}
        {!verificationPending && !!undoMedia.length && <button onClick={() => setMedia(undoMedia, false)}>Desfazer ocultação de mídia</button>}
        {!verificationPending && notice && <button onClick={() => setNotice('')}>Dispensar</button>}
      </div>}
      {manager === 'media' && <MediaLibrary close={() => setManager(undefined)} folder={mediaFolder} setFolder={setMediaFolder}
        destination={libraryTarget ? labelFor(libraryTarget) : undefined}
        add={files => { if (libraryTarget) { composer.append(libraryTarget, files); composer.activate(libraryTarget) } }} />}
      {manager === 'settings' && <section className="manager settings">
        <header className="toolbar"><h1>Configurações</h1><button className="ghost" onClick={() => setManager(undefined)}>Voltar às abas</button></header>
        <div className="settings-content">
          <section className="settings-group"><h2>Leitura</h2>
            <label className="setting-row">Preferir árvore de respostas <input type="checkbox" checked={threaded} onChange={event => setThreaded(event.target.checked)} /></label>
            <label className="setting-row">Animar números finais repetidos <input type="checkbox" checked={rainbow} onChange={event => setRainbow(event.target.checked)} /></label>
            <label className="setting-row">Atualização automática de fios
              <select value={interval} onChange={event => setIntervalSeconds(Number(event.target.value))}>
                <option value={0}>Desativada</option>
                {[minimumInterval, 30, 60, 120].map(seconds => <option value={seconds} key={seconds}>A cada {seconds} s</option>)}
              </select>
            </label>
          </section>
          <section className="settings-group"><h2>Mídia</h2>
            <label className="setting-row">Animar GIFs nas miniaturas <input type="checkbox" checked={animateGif}
              onChange={event => setAnimateGif(event.target.checked)} /></label>
            <button className="secondary" onClick={() => library()}>Abrir pasta de mídia</button>
          </section>
          <ComposerSettings />
          <section className="settings-group"><h2>Navegação</h2>
            <label className="setting-row">Barra lateral compacta <input type="checkbox" checked={collapsed}
              onChange={event => setCollapsed(event.target.checked)} /></label>
            <label className="setting-row">Ocultar fios trancados <input type="checkbox" checked={!!preferences.hideLocked}
              onChange={event => setPreferences({ ...preferences, hideLocked: event.target.checked })} /></label>
            <button className="secondary" disabled={discovering} onClick={() => void discover()}>Atualizar lista de boards</button>
          </section>
        </div>
      </section>}
      {manager === 'history' && <section className="manager">
        <header className="toolbar"><h1>Meus posts</h1><button onClick={() => setManager(undefined)}>Voltar às abas</button></header>
        <div className="content">
          <input type="search" aria-label="Buscar no histórico pessoal" placeholder="Buscar no histórico pessoal"
            value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} />
          {!own.length && <p>Nenhuma publicação confirmada neste cliente.</p>}
          {own.filter(post => [post.board, post.threadId, post.postId, post.excerpt].join(' ')
            .toLocaleLowerCase('pt-BR').includes(historyQuery.toLocaleLowerCase('pt-BR')))
            .map(post => <article className="saved-item" key={post.board + ':' + post.postId}>
              <button onClick={() => open({ board: post.board, threadId: post.threadId }, false, post.postId)}>
                {post.created ? 'Fio' : 'Post'} #{post.postId} · /{post.board}/
              </button><span>{post.excerpt}{post.deleted ? ' · Excluído' : post.attachmentsDeleted ? ' · Anexos excluídos' : ''}</span>
              <time>{new Date(post.date).toLocaleString('pt-BR')}</time>
            </article>)}
        </div>
      </section>}
      {(manager === 'favorites' || manager === 'hidden') && <section className="manager">
        <header className="toolbar"><h1>{manager === 'favorites' ? 'Favoritos' : 'Conteúdo oculto'}</h1>
          <button onClick={() => setManager(undefined)}>Voltar às abas</button>
        </header>
        <div className="content">
          {manager === 'hidden' && <section className="hidden-board-list">
            <h2>Boards ocultas</h2>
            {hiddenBoards.length ? <>
              <button className="text-link" onClick={() => restoreBoard()}>Restaurar todas as boards</button>
              {hiddenBoards.map(board => <article key={board.code} className="saved-item">
                <strong>/{board.code}/</strong><span>{board.name}</span>
                <button className="secondary" onClick={() => restoreBoard(board.code)}>Restaurar board</button>
              </article>)}
            </> : <p className="muted">Nenhuma board oculta.</p>}
            <h2>Fios e posts ocultos</h2>
          </section>}
          {!(manager === 'favorites' ? favorites : hidden).length && <p>Nenhum item salvo.</p>}
          {(manager === 'favorites' ? favorites : hidden).map(item => <article key={savedKey(item)} className="saved-item">
            <button onClick={() => open(item.target, false, item.post)}>
              {labelFor(item.target)}{item.post !== undefined && ' · Post #' + item.post}
            </button>
            <span>{item.label}</span>
            <button onClick={() => manager === 'favorites' ? favorite(item) : restore(item)}>
              {manager === 'favorites' ? 'Remover favorito' : 'Restaurar'}
            </button>
          </article>)}
        </div>
      </section>}
      {!manager && !tabs.length && <p className="content muted">Selecione uma board para abrir o catálogo.</p>}
      {ordered.map(tab => {
        const key = tabKey(tab)
        const isThread = tab.threadId !== undefined
        const entry = { target: { board: tab.board, threadId: tab.threadId }, label: labelFor(tab) }
        const isFavorite = favorites.some(item => savedKey(item) === savedKey(entry))
        return <Panel key={key} target={tab} active={!manager && shownActive === key} loadInBackground={preload.includes(key)} interval={interval}
          position={positions[key]} revision={revisions[key]} errorRetry={errorRetry} jump={jump?.key === key ? jump.post : undefined} consumeJump={consumeJump}
          save={save} onUnread={onUnread} onSnapshot={onSnapshot}>
          {({ data, busy, error, unread: firstUnread, refresh, jumpUnread, viewport }) => <>
            <header className="toolbar context-toolbar">
              <div className="context-title">
                {isThread && <button className="text-link" title="Voltar ao catálogo" aria-label="Voltar ao catálogo" onClick={() => open({ board: tab.board })}>
                  <Icon name="back" />/{tab.board}/
                </button>}
                <h1>{isThread
                  ? (!Array.isArray(data) && data?.op.subject) || 'Fio #' + tab.threadId
                  : '/' + tab.board + '/'} </h1>
                {!isThread && <span className="context-description">{discovery?.boards.find(board => board.code === tab.board)?.name || 'Catálogo'}</span>}
              </div>
              <div className="toolbar-actions">
                {firstUnread !== undefined && <button className="icon-button" title="Próximo post não lido" aria-label="Próximo post não lido" onClick={() => { revealTree(tab); requestAnimationFrame(jumpUnread) }}><Icon name="down" /><small>{unread[key] ?? 0}</small></button>}
                {isThread && <button className="icon-button" aria-pressed={threaded} title={threaded ? 'Exibir em ordem cronológica' : 'Exibir árvore de respostas'}
                  aria-label={threaded ? 'Exibir em ordem cronológica' : 'Exibir árvore de respostas'}
                  onClick={() => preserveAnchor(viewport.current, () => setThreaded(value => !value))}><Icon name="list" /></button>}
                {isThread && <button className="icon-button toolbar-favorite" aria-pressed={isFavorite} aria-label={isFavorite ? 'Remover favorito' : 'Favoritar fio'} title={isFavorite ? 'Remover favorito' : 'Favoritar fio'} onClick={() => favorite(entry)}><Icon name="bookmark" /></button>}
                <button className="icon-button" title="Atualizar" aria-label="Atualizar" disabled={busy} onClick={refresh}><Icon name="refresh" /></button>
                <Menu label="Mais ações da página">{close => <>
                  <MenuAction icon="external" onClick={() => { close(); void openOfficial(tab) }}>Abrir página oficial</MenuAction>
                  {isThread && <MenuAction icon="back" onClick={() => { close(); open({ board: tab.board }) }}>Voltar ao catálogo</MenuAction>}
                </>}</Menu>
                <button className="primary action" onClick={() => composer.activate(tab)}><Icon name={isThread ? 'edit' : 'plus'} />{isThread ? 'Responder' : 'Criar fio'}</button>
              </div>
            </header>
            <div className="content">
              <ComposerPair target={tab} active={!manager && shownActive === key} viewport={viewport} openLibrary={() => library(tab)} />
              {busy && <p className="muted" role="status">{data ? 'Atualizando…' : 'Carregando…'}</p>}
              {error && <p className="feedback" role="alert">{error}</p>}
              {Array.isArray(data) && <Catalog data={data} newlySeen={newlySeen[key] ?? []} preferences={preferences}
                setPreferences={setPreferences} pins={pins} pin={id => setPins(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])}
                hidden={hidden} hide={hide} favorites={favorites} favorite={favorite} open={open} animateGif={animateGif} />}
              {data && !Array.isArray(data) && <ThreadPosts thread={data} unread={firstUnread} hidden={hidden} favorites={favorites}
                hide={hide} restore={restore} favorite={favorite} follow={follow} lookup={quote => canPreview(quote) ? lookupPost({ ...previewCache, ...snapshots }, quote) : undefined} preview={preview}
                viewport={viewport} now={now} quotePost={(post, selection) => composer.quote(tab, post, selection)}
                onDelete={setDeleting} rainbow={rainbow} threaded={threaded} reveal={treeReveal[key] ?? 0}
                own={own} mediaHidden={mediaHidden} setMedia={setMedia} animateGif={animateGif}
                reuse={file => { void reuse(tab, file) }} save={file => { void saveMedia(file) }} />}
              {isThread && data && !Array.isArray(data) && !data.replies.length && <p className="muted">Nenhuma resposta.</p>}
            </div>
          </>}
        </Panel>
      })}
    </main>
    {deleting && <DeleteDialog target={deleting} dismiss={() => setDeleting(undefined)} confirmed={confirmedDeletion} />}
  </div></ComposerContext.Provider></MediaRecoveryContext.Provider>
}
