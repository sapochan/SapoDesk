import { Thumbnail } from './Thumbnail'
import mascot from './assets/pepe.jpeg'
import { editMedia } from './open-editor'
import { confirmCloseEditors, EditorHost, editorPrefix, EditorSession, EditorTabLabel, useEditorRequests } from './EditorHost'
import { InternetImports } from './InternetImports'
import type { ArchiveEntry } from '../shared/archive'
import { ArchiveContext } from './ArchiveContext'
import { ArchiveCenter, ArchiveConfirmation, ArchiveIndicator, ArchiveReader } from './Archives'
import { LOCAL, SAVED, targetFor, useArchive } from './useArchive'
import { stableMediaKey } from '../shared/notifications'
import { christmas } from '../shared/christmas'
import { AutoUpdate, IntervalSetting, useUpdates } from './Updates'
import { includesPublication } from '../shared/updates'
import { NewThreadCount, useNewThreads } from './NewThreads'
import { EventThumb, NotificationBell, Notifications } from './Notifications'
import { useSyncExternalStore, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { DeleteDialog } from './DeleteDialog'
import { FloodDialog } from './FloodDialog'
import type { DeletionTarget, PersonalPost, PostingEvent } from '../shared/composer'
import { ComposerContext, ComposerPair, ComposerSettings, AuxiliaryComposer, useComposer, type AttachSource } from './Composer'
import { MediaLibrary } from './MediaLibrary'
import type { Attachment, Board, BoardDiscovery, ChanClient, Quote, SessionEvent, Thread } from '../shared/domain'
import {
  closeTabsBatch, filterBoards, officialTargetForView, pinBoard, reorderPinnedBoards,
  resolveBoards, unpinBoard, type BatchTabCloseMode, type BoardPinState,
} from '../shared/navigation'
import { boardCode } from '../shared/site'
import { OVERBOARD, selectedBoards } from '../shared/catalog'
import { OverboardPicker, OverboardCreate, OverboardPages, useOverboard } from './Overboard'
import { Catalog, type CatalogPreferences } from './Catalog'
import { ProfileSettings, QuickProfiles, useProfiles } from './Profiles'
import { AppearanceSettings, MediaOptions, QuickSettings, useAppearance } from './Appearance'
import { AutomaticCovers } from './YoutubeCover'
import { BoardView } from './BoardView'
import { Toast } from './Toast'
import { lookupPost, Panel, request } from './Panel'
import { Icon, Menu, MenuAction, ScrollButtons } from './ui'
import { ThreadPosts } from './reading'
import { DownloadFeedbackContext, HideImagesContext, HideSpoilersContext, MediaRecoveryContext, ReadingText, savedKey, tabKey, useLocal, useDeferredMap, firstVisiblePost, type Position, type Saved, type Tab, type Target } from './state'

declare global {
  interface Window { chan: ChanClient }
}

type Manager = 'notifications' | 'favorites' | 'hidden' | 'media' | 'history' | 'settings'

const draftLabel = (target: Target) => target.threadId === undefined
  ? 'Novo fio em /' + target.board + '/'
  : 'Responder em /' + target.board + '/ ao #' + target.threadId

function localLabel(board: string) {
  const [code, ids] = board.split('/').slice(-2)
  try { return 'Local · /' + decodeURIComponent(code) + '/ #' + ids.split('#').at(-1) }
  catch { return 'Cópia local' }
}

const readingTabs = (tabs: Tab[]) => tabs.filter(tab => !tab.editor)
const readingKey = (key: string) => key.startsWith(editorPrefix) ? undefined : key
const labelFor = (target: Tab) => target.editor ? target.editor.read().name : target.board === SAVED ? 'Salvos' : target.board === OVERBOARD ? 'Overboard'
  : target.board.startsWith(LOCAL) ? localLabel(target.board)
  : '/' + target.board + '/' + (target.threadId === undefined ? '' : ' #' + target.threadId)
const initialPreferences: CatalogPreferences = { sort: 'activity', layout: 'list', size: 210 }
const isCatalogTab = (tab: Tab) => !tab.editor && tab.threadId === undefined && (!tab.board.startsWith('@') || tab.board === OVERBOARD)
const unchanged = (text: string) => text
const demoHistory = (posts: PersonalPost[]) => window.chan.personalPosts ? undefined : posts
type BoardMode = 'board' | 'catalog'

function DownloadFolder() {
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  async function change(action?: 'choose' | 'reset') {
    setBusy(true)
    const result = await request(() => window.chan.downloadFolder(action))
    setPath(result.ok ? result.value : result.error)
    setBusy(false)
  }
  useEffect(() => { void change() }, [])
  return <div className="setting-row">
    <span className="download-folder">Downloads · {path}</span>
    <div className="compact-controls">
      <button className="secondary" disabled={busy} onClick={() => void change('choose')}>Alterar pasta de downloads…</button>
      <button className="ghost" disabled={busy} onClick={() => void change('reset')}>Usar padrão do sistema</button>
    </div>
  </div>
}

export function App() {
  const [animateGif, setAnimateGif] = useLocal('animate-gif', true)
  const composer = useComposer(animateGif)
  const draftError = useSyncExternalStore(composer.drafts.subscribeError, composer.drafts.failed)
  const [hiddenBoards, setHiddenBoards] = useLocal<Board[]>('hidden-boards', [])
  const [manualBoards, setManualBoards] = useLocal<Board[]>('manual-boards', [])
  const [boardPins, setBoardPins] = useLocal<BoardPinState>('board-pins', { order: [], unpinned: [] })
  const [undoBoard, setUndoBoard] = useState<Board>()
  const [deleting, setDeleting] = useState<DeletionTarget>()
  const [rainbow, setRainbow] = useLocal('rainbow-posts', true)
  const [threaded, setThreaded] = useLocal('threaded-reading', false)
  const [treeReveal, setTreeReveal] = useState<Record<string, number>>({})
  const [demoOwn, setDemoOwn] = useLocal<PersonalPost[]>('personal-posts', [], [], demoHistory)
  const [sharedOwn, setSharedOwn] = useState<PersonalPost[]>([])
  const own = window.chan.personalPosts ? sharedOwn : demoOwn
  const setOwn = window.chan.personalPosts ? setSharedOwn : setDemoOwn
  const [removeChristmas, setRemoveChristmas] = useLocal('remove-christmas', false)
  const display = removeChristmas ? christmas : unchanged
  const [historyQuery, setHistoryQuery] = useState('')
  const [storedMedia, setMediaHidden] = useLocal<string[]>('hidden-media', [])
  const mediaHidden = useMemo(() => storedMedia.map(stableMediaKey), [storedMedia])
  const [hideImages, setHideImages] = useLocal('hide-images', false)
  const [youtubeCovers, setYoutubeCovers] = useLocal('youtube-covers', true, false)
  const appearance = useAppearance()
  const [hideSpoilers, setHideSpoilers] = useLocal('hide-spoilers', true)
  const mediaOptions = { animateGif, setAnimateGif, hideImages, setHideImages, hideSpoilers, setHideSpoilers, youtubeCovers, setYoutubeCovers }
  const [undoMedia, setUndoMedia] = useState<string[]>([])
  const [visitedLibrary, setVisitedLibrary] = useState(false)
  const [choosingDraft, chooseDraft] = useState(false)
  const [libraryOwner, setLibraryOwner] = useState<string>()
  const [libraryTarget, setLibraryTarget] = useState<Target>()
  const [mediaFolder, setMediaFolder] = useLocal('library-location', '')
  const [revisions, setRevisions] = useState<Record<string, number>>({})
  const eventHandler = useRef<(event: PostingEvent) => void>(() => {})
  const [tabs, setTabs] = useLocal<Tab[]>('tabs', [], [], readingTabs)
  const [active, setActive] = useLocal<string>('active', '', '', readingKey)
  const [closed, setClosed] = useLocal<Tab[]>('closed', [])
  const positions = useDeferredMap<Position>('positions')
  const [hidden, setHidden] = useLocal<Saved[]>('hidden', [])
  const [favorites, setFavorites] = useLocal<Saved[]>('favorites', [])
  const [pins, setPins] = useLocal<string[]>('pins', [])
  const [preferences, setPreferences] = useLocal('catalog', initialPreferences)
  const [sidePreferences, setSidePreferences] = useLocal<CatalogPreferences>('catalog-side-preferences', { ...initialPreferences, ...preferences })
  const [mainQueries, setMainQueries] = useLocal<Record<string, string>>('catalog-main-queries', {})
  const [sideQueries, setSideQueries] = useLocal<Record<string, string>>('catalog-side-queries', {})
  const [overSelection, setOverSelection] = useLocal<string[]>('overboard-boards', [])
  const [boardModes, setBoardModes] = useLocal<Record<string, BoardMode>>('board-modes', {})
  const [preferredBoardMode, setPreferredBoardMode] = useLocal<BoardMode>('board-preferred-mode', 'catalog')
  const [boardPages, setBoardPages] = useLocal<Record<string, number>>('board-pages', {})
  const modeFor = (board: string): BoardMode => boardModes[board] ?? (board === OVERBOARD ? 'catalog' : preferredBoardMode)
  function changeBoardMode(board: string, mode: BoardMode) {
    setBoardModes(previous => ({ ...previous, [board]: mode }))
    if (board !== OVERBOARD) setPreferredBoardMode(mode)
  }
  const [manager, setManager] = useState<Manager>()
  const [discovery, setDiscovery] = useState<BoardDiscovery>()
  const [lastBoards, setLastBoards] = useLocal<Board[]>('last-boards', [])
  const [discovering, setDiscovering] = useState(false)
  const [sessionAccess, setSessionAccess] = useState<SessionEvent>()
  const [mediaRevision, setMediaRevision] = useState(0)
  const [errorRetry, setErrorRetry] = useState(0)
  const [notice, setNoticeState] = useState<{ message: string; id?: number }>()
  const [floodNotices, setFloodNotices] = useState<{ id: number; detail: string }[]>([])
  const noticeSequence = useRef(0)
  const setNotice = useCallback((message: string) => {
    setNoticeState(message ? { message } : undefined)
  }, [])
  function transientNotice(value: string) {
    setNoticeState({ message: value, id: ++noticeSequence.current })
  }
  const downloadFeedback = useCallback((message: string, error?: boolean) => {
    if (error) setNotice(message)
    else transientNotice(message)
  }, [setNotice])
  const [undo, setUndo] = useState<Saved>()
  const [markRead, setMarkRead] = useState<Record<string, number>>({})
  const [postCounts, setUnread] = useState<Record<string, number>>({})
  const [preload, setPreload] = useState<string[]>([])
  const [previewCache, setPreviewCache] = useState<Record<string, Thread>>({})
  const pendingPreviews = useRef(new Set<string>())
  const previewFailures = useRef(new Map<string, number>())
  // Cada aba aberta em segundo plano conserva o seu salto até ficar visível.
  const [jumps, setJumps] = useState<Record<string, number>>({})

  // Three-pane layout preferences
  const [railCollapsed, setRailCollapsed] = useLocal('rail-collapsed', false)
  const [catalogCollapsed, setCatalogCollapsed] = useLocal('catalog-collapsed', false)
  const [catalogWidth, setCatalogWidth] = useLocal('catalog-width', 246)
  const [catalogBoard, setCatalogBoard] = useLocal('catalog-board', '')
  const catalogScrolls = useDeferredMap<number>('catalog-scrolls')
  const profiles = useProfiles(() => {
    const draftsSaved = composer.drafts.flush()
    const positionsSaved = positions.flush()
    const catalogSaved = catalogScrolls.flush()
    return draftsSaved && positionsSaved && catalogSaved
  }, setNotice)
  const ownInProfile = useMemo(() => window.chan.personalPosts
    ? own.filter(post => post.profileId === profiles.list?.active) : own, [own, profiles.list?.active])
  useEffect(() => {
    if (!window.chan.personalPosts) return
    let live = true
    void request(() => window.chan.personalPosts!()).then(result => {
      if (!live) return
      if (result.ok) setSharedOwn(current => [...current, ...result.value.filter(post => !current.some(item =>
        item.profileId === post.profileId && item.board === post.board && item.threadId === post.threadId && item.postId === post.postId))])
      else setNotice(result.error)
    })
    return () => { live = false }
  }, [])
  const restoredCatalogBoard = useRef('')
  const catalogViewportRef = useRef<HTMLDivElement>(null)
  const catalogDrag = useRef<AbortController>(null)
  const emptyReaderRef = useRef<HTMLDivElement>(null)
  const managerViewportRef = useRef<HTMLElement>(null)
  // Popovers & menus
  const [boardPickerAnchor, setBoardPickerAnchor] = useState<{ rect: DOMRect; source: 'rail' | 'catalog' }>()
  const [boardPickerQuery, setBoardPickerQuery] = useState('')
  const [validatingBoard, setValidatingBoard] = useState(false)
  const [boardPickerError, setBoardPickerError] = useState('')
  const pickerRegistration = useRef(0)
  const [railMenu, setRailMenu] = useState<{ board: Board; x: number; y: number }>()
  const [tabMenu, setTabMenu] = useState<{ tab: Tab; key: string; x: number; y: number }>()

  const draggingTab = useRef<string | undefined>(undefined)
  const draggingBoard = useRef<string | undefined>(undefined)
  const discoveryRef = useRef(discovery)
  discoveryRef.current = discovery
  const sessionEventHandler = useRef<(event: SessionEvent) => void>(() => {})

  const legacyFavoriteBoardCodes = useMemo(
    () => favorites.filter(item => item.target.threadId === undefined && item.post === undefined).map(item => item.target.board),
    [favorites],
  )
  const nonBoardFavorites = useMemo(
    () => favorites.filter(item => item.target.threadId !== undefined || item.post !== undefined),
    [favorites],
  )
  const localOnly = catalogCollapsed && !!tabs.length && !boardPickerAnchor &&
    tabs.every(tab => tab.editor || tab.board === SAVED || tab.board.startsWith(LOCAL))
  const registeredBoards = useMemo(() => {
    const boards = discovery?.boards ?? (localOnly ? lastBoards : [])
    const official = new Set(boards.map(board => board.code))
    return [...boards, ...manualBoards.filter(board => !official.has(board.code))]
  }, [discovery?.boards, manualBoards, lastBoards, localOnly])
  const resolvedBoards = useMemo(
    () => resolveBoards(registeredBoards, hiddenBoards, boardPins, legacyFavoriteBoardCodes),
    [boardPins, registeredBoards, hiddenBoards, legacyFavoriteBoardCodes],
  )

  const readers = useMemo(() => readingTabs(tabs), [tabs])
  const ordered = useMemo(
    () => [...tabs].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)),
    [tabs],
  )
  const shownActive = tabs.some(tab => tabKey(tab) === active) ? active : ordered[0] ? tabKey(ordered[0]) : ''
  const publicationNavigation = useRef(0)
  useLayoutEffect(() => {
    // Respeitar uma troca de aba enquanto o site ainda propaga a resposta.
    publicationNavigation.current++
  }, [shownActive, manager])
  const activeTab = ordered.find(tab => tabKey(tab) === shownActive)
  const tabStrip = useRef<HTMLDivElement>(null)
  const [tabOverflow, setTabOverflow] = useState(false)
  const [tabEdges, setTabEdges] = useState({ left: false, right: false })
  function syncTabEdges(strip: HTMLDivElement) {
    const left = strip.scrollLeft > 1
    const right = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1
    setTabEdges(previous => previous.left === left && previous.right === right ? previous : { left, right })
  }
  useLayoutEffect(() => {
    const strip = tabStrip.current
    const group = strip?.parentElement
    if (!strip || !group) return
    const measure = () => {
      const first = strip.firstElementChild?.getBoundingClientRect()
      const last = strip.lastElementChild?.getBoundingClientRect()
      setTabOverflow(!!first && !!last && last.right - first.left > group.clientWidth + 0.5)
      syncTabEdges(strip)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(group)
    observer.observe(strip)
    for (const tab of strip.children) observer.observe(tab)
    const wheel = (event: WheelEvent) => {
      if (event.deltaX || event.shiftKey || event.ctrlKey || !event.deltaY) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1
      const before = strip.scrollLeft
      strip.scrollLeft += event.deltaY * unit
      if (strip.scrollLeft !== before) event.preventDefault()
    }
    strip.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      strip.removeEventListener('wheel', wheel)
    }
  }, [ordered])
  function revealTab(strip = tabStrip.current) {
    strip?.querySelector('.tab.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  useLayoutEffect(() => {
    if (!manager) revealTab()
  }, [shownActive, manager, tabOverflow])
  function scrollTabs(direction: -1 | 1) {
    const strip = tabStrip.current
    if (!strip) return
    const start = strip.scrollLeft
    const origin = strip.getBoundingClientRect().left - start
    const boundaries = [...strip.children].map(tab => tab.getBoundingClientRect().left - origin)
    if (direction < 0) boundaries.reverse()
    const ahead = boundaries.filter(left => direction * (left - start) > 1)
    strip.scrollTo({
      left: ahead[2] ?? (direction < 0 ? 0 : strip.scrollWidth - strip.clientWidth),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  useEffect(() => {
    if (activeTab && !activeTab.board.startsWith('@') && activeTab.threadId === undefined) {
      setBoardModes(previous => previous[activeTab.board] ? previous : { ...previous, [activeTab.board]: preferredBoardMode })
    }
  }, [activeTab, preferredBoardMode, setBoardModes])

  const effectiveCatalogBoard = useMemo(() => {
    const hiddenSet = new Set(hiddenBoards.map(item => item.code))
    if (catalogBoard && !hiddenSet.has(catalogBoard)) return catalogBoard
    if (activeTab && !activeTab.board.startsWith('@') && !hiddenSet.has(activeTab.board)) return activeTab.board
    return resolvedBoards.pinned[0]?.code ?? resolvedBoards.visible[0]?.code ?? ''
  }, [activeTab, catalogBoard, hiddenBoards, resolvedBoards.pinned, resolvedBoards.visible])

  useEffect(() => {
    if (effectiveCatalogBoard && catalogBoard !== effectiveCatalogBoard) setCatalogBoard(effectiveCatalogBoard)
  }, [catalogBoard, effectiveCatalogBoard, setCatalogBoard])

  const discover = useCallback(async () => {
    setDiscovering(true)
    const result = await request(() => window.chan.discover())
    if (result.ok) {
      setDiscovery(result.value)
      setLastBoards(result.value.boards)
    } else setNotice(result.error)
    setDiscovering(false)
  }, [])

  // Ao restaurar somente cópias locais com a lateral recolhida, adiar
  // inclusive a descoberta de boards até o usuário voltar ao conteúdo online.
  const startedDiscovery = useRef(false)
  useEffect(() => {
    if (startedDiscovery.current || localOnly) return
    startedDiscovery.current = true
    void discover()
  }, [discover, localOnly])

  const overOpen = tabs.some(tab => tab.board === OVERBOARD)
  const overActive = !manager && activeTab?.board === OVERBOARD
  const overboards = useMemo(() => overOpen ? selectedBoards(resolvedBoards.visible, overSelection) : [],
    [overOpen, overSelection, resolvedBoards.visible])
  const verificationPending = sessionAccess?.state === 'verifying' || sessionAccess?.state === 'verification-required'
  const archive = useArchive({
    youtube: youtubeCovers === true && !hideImages, current: getPreviewThread, visible: canPreview, notify: downloadFeedback,
    readThread: target => updates.read(target),
    open: (id, post, background) => {
      const tab = { board: LOCAL + id }
      if (post) revealTree(tab)
      open(tab, background, post)
    },
  })
  const { tracker, minutes, setMinutes } = useNewThreads(positions.values, readers)
  const { updates, snapshots, rememberThread, busy: loading, errors, refresh: load, catalog, forget, threadAuto, catalogAuto, observePage,
    inbox, setInbox, bell } = useUpdates(tracker, ownInProfile, readers, manager || activeTab?.editor ? '' : shownActive,
    catalogCollapsed ? '' : effectiveCatalogBoard, boardModes, preferredBoardMode, verificationPending, overboards, archive.targets, archive.observe)
  const over = useOverboard(overboards, overActive, modeFor(OVERBOARD) === 'board', preferences, snapshots, loading, errors, hidden, pins)
  function chooseOverboards(codes: string[]) {
    setOverSelection(codes)
    over.resetPages()
  }
  const sideKey = tabKey({ board: effectiveCatalogBoard })
  const currentBoardHasCards = Boolean(effectiveCatalogBoard && catalog(effectiveCatalogBoard)?.length)
  const catalogRecovery = useRef(0)
  useEffect(() => {
    if (!errorRetry || catalogCollapsed || !effectiveCatalogBoard || loading[sideKey] || catalogRecovery.current === errorRetry) return
    catalogRecovery.current = errorRetry
    if (errors[sideKey]) load({ board: effectiveCatalogBoard })
  }, [catalogCollapsed, effectiveCatalogBoard, sideKey, loading, errors, errorRetry, load])

  useLayoutEffect(() => {
    const node = catalogViewportRef.current
    if (!node || !effectiveCatalogBoard || catalogCollapsed) return
    const targetScroll = catalogScrolls.values[effectiveCatalogBoard] ?? 0
    if (!currentBoardHasCards && targetScroll > 0) return
    node.scrollTop = targetScroll
    restoredCatalogBoard.current = effectiveCatalogBoard
  }, [catalogCollapsed, currentBoardHasCards, effectiveCatalogBoard])

  useLayoutEffect(() => () => { catalogScrolls.flush() }, [catalogScrolls, catalogCollapsed, effectiveCatalogBoard])
  useEffect(() => () => catalogDrag.current?.abort(), [catalogCollapsed])

  useEffect(() => window.chan.postingEvents(event => eventHandler.current(event)), [])

  sessionEventHandler.current = event => {
    setSessionAccess(event)
    if (event.state === 'restored' && event.revision > 0) {
      updates.restored()
      composer.resetUnloadedOptions()
      setMediaRevision(event.revision)
      setErrorRetry(event.revision)
      if (discoveryRef.current?.source === 'historical') void discover()
      const message = event.message
      const id = ++noticeSequence.current
      setNoticeState(current => !current || /verifica|acesso restrito|página html/i.test(current.message)
        ? (message ? { message, id } : undefined) : current)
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
    const fromBoard = composer.postingEvent(event)
    if (event.state === 'confirmed') {
      const record = event.post
      setOwn(items => [record, ...items.filter(item => item.profileId !== record.profileId || item.board !== record.board || item.threadId !== record.threadId || item.postId !== record.postId)])
      const threadTarget = { board: record.board, threadId: record.threadId }
      const boardTarget = { board: record.board }
      const boardKey = tabKey(boardTarget)
      const boardOpen = readers.some(tab => tabKey(tab) === boardKey)
      const traditional = modeFor(record.board) === 'board'
      if (boardOpen && traditional) {
        setRevisions(current => ({ ...current, [boardKey]: (current[boardKey] ?? 0) + 1 }))
      }
      const navigation = ++publicationNavigation.current
      const current = snapshots[tabKey(threadTarget)]
      const previousReplies = current && !Array.isArray(current)
        ? current.replies.filter(reply => !reply.removedAt && reply.id !== record.postId).length
        : catalog(record.board)?.find(item => item.id === record.threadId)?.replies ?? undefined
      const publication = { threadId: record.threadId, postId: record.postId, previousReplies }
      void updates.read(threadTarget, false, publication).then(result => {
        if (fromBoard || publicationNavigation.current !== navigation) return
        if (!result.ok) {
          setNotice('Publicação #' + record.postId + ' confirmada. Falha ao atualizar o fio. ' + result.error)
          return
        }
        const thread = result.value
        if (Array.isArray(thread) || thread.board !== record.board || thread.id !== record.threadId) return
        const found = includesPublication(thread, publication)
        if (!current) rememberThread(thread)
        if (found) revealTree(threadTarget)
        open(threadTarget, false, found ? record.postId : undefined)
        if (!found) transientNotice('Post #' + record.postId + ' confirmado, mas ainda indisponível nesta leitura. Atualize o fio em instantes.')
      })
      if ((boardOpen && !traditional) || (record.board === effectiveCatalogBoard && !catalogCollapsed) || overboards.includes(record.board)) {
        void updates.read(boardTarget, false, publication)
      }
      const published = record.created ? 'Fio publicado e confirmado.' : 'Post publicado e confirmado.'
      let message = published
      if (event.passwordInMemory) message += ' Senha de exclusão disponível até fechar o aplicativo ou trocar de perfil.'
      else if (event.passwordSaved === false) message += ' A senha de exclusão não pôde ser guardada.'
      transientNotice(message)
    } else if (event.state === 'flood') {
      const id = ++noticeSequence.current
      setFloodNotices(current => [...current, { id, detail: event.detail }])
    } else if (event.state === 'uncertain' || event.state === 'error') setNotice(event.message)
  }

  useEffect(() => {
    if (!boardPickerAnchor && !railMenu && !tabMenu) return
    const closePopups = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('.board-picker-popover, .action-menu, .board-picker-trigger')) return
      closeBoardPicker()
      setRailMenu(undefined)
      setTabMenu(undefined)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeBoardPicker()
        setRailMenu(undefined)
        setTabMenu(undefined)
      }
    }
    window.addEventListener('pointerdown', closePopups)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', closePopups)
      window.removeEventListener('keydown', onKey)
    }
  }, [boardPickerAnchor, railMenu, tabMenu])

  function selectCatalogBoard(code: string) {
    if (catalogViewportRef.current && effectiveCatalogBoard && restoredCatalogBoard.current === effectiveCatalogBoard) {
      const currentTop = catalogViewportRef.current.scrollTop
      catalogScrolls.save(effectiveCatalogBoard, currentTop)
    }
    if (code !== effectiveCatalogBoard) restoredCatalogBoard.current = ''
    setCatalogBoard(code)
    setCatalogCollapsed(false)
  }

  function toggleBoardPin(code: string) {
    const currentlyPinned = resolvedBoards.pinnedSet.has(code)
    if (currentlyPinned) {
      setBoardPins(state => unpinBoard(state, code))
      setFavorites(items => items.filter(item => !(item.target.board === code && item.target.threadId === undefined && item.post === undefined)))
    } else {
      setBoardPins(state => pinBoard({
        ...state, order: [...new Set([...state.order, ...resolvedBoards.pinned.map(board => board.code)])],
      }, code))
    }
  }

  function open(target: Tab, background = false, post?: number) {
    const key = tabKey(target)
    if (target.threadId === undefined && !target.board.startsWith('@')) setBoardModes(previous => previous[target.board]
      ? previous : { ...previous, [target.board]: preferredBoardMode })
    setTabs(items => items.some(item => tabKey(item) === key) ? items : [...items, target])
    setClosed(items => items.some(item => tabKey(item) === key) ? items.filter(item => tabKey(item) !== key) : items)
    if (!background || !shownActive) {
      setActive(key)
      setManager(undefined)
    } else {
      setPreload(items => items.includes(key) ? items : [...items, key])
      transientNotice(labelFor(target) + ' aberto em segundo plano.')
    }
    if (post !== undefined) setJumps(previous => ({ ...previous, [key]: post }))
    if (target.threadId !== undefined) tracker.markSeen(target.board, [target.threadId])
  }

  async function online(entry: ArchiveEntry, reply = false, post?: number, selection?: string) {
    const target = targetFor(entry)
    const result = await updates.read(target)
    if (!result.ok) { setNotice(result.error); return }
    const data = result.value
    if (Array.isArray(data) || data.board !== entry.board || data.id !== entry.threadId) {
      setNotice('Não foi possível confirmar o destino.')
      return
    }
    rememberThread(data)
    const jump = post ?? entry.postId
    const found = !jump || data.op.id === jump || data.replies.some(item => item.id === jump)
    open(target, false, found ? jump : undefined)
    if (!found) transientNotice('Post indisponível no site. Abrindo o fio original.')
    if (!reply) return
    if (data.locked) { setNotice('Fio trancado.'); return }
    if (post) composer.quote(target, post, selection)
    else composer.activate(target)
  }

  function discardScroll(keys: Set<string>) {
    for (const [key, position] of Object.entries(positions.values)) {
      // As páginas da Board e da Overboard têm posição própria dentro da aba.
      if (!keys.has(key) && !keys.has(key.split(':', 2).join(':'))) continue
      positions.save(key, { top: 0, seen: position.seen, read: position.read })
    }
    positions.flush()
  }

  function close(tab: Tab) {
    if (!confirmCloseEditors([tab])) return
    const key = tabKey(tab)
    const index = ordered.findIndex(item => tabKey(item) === key)
    if (shownActive === key) {
      const origin = tab.editor && ordered.find(item => tabKey(item) === tab.editor!.origin)
      const next = origin ?? ordered[index + 1] ?? ordered[index - 1]
      if (!manager && tab.editor?.via === 'library' && composer.libraryConfigured) setManager('media')
      setActive(next ? tabKey(next) : '')
    }
    setTabs(items => items.filter(item => tabKey(item) !== key))
    if (tab.editor) return
    composer.dismissFloating(key)
    if (key === shownActive && auxKey) composer.dismissFloating(auxKey)
    if (composer.picker?.key===key || key===shownActive && composer.picker?.key===auxKey) composer.setPicker(undefined)
    setPreload(items => items.filter(item => item !== key))
    setClosed(items => [tab, ...items.filter(item => tabKey(item) !== key)].slice(0, 12))
    consumeJump(key)
    const keys = new Set([key])
    discardScroll(keys)
    forget(keys)
  }

  function batchCloseTabs(referenceKey: string, mode: BatchTabCloseMode) {
    const unread = { ...postCounts }
    for (const tab of ordered) if (isCatalogTab(tab)) {
      unread[tabKey(tab)] = tracker.count(tab.board, overboards)
    }
    const { remaining, closed: removed } = closeTabsBatch(ordered, referenceKey, mode, unread)
    if (!removed.length || !confirmCloseEditors(removed)) return
    const removedKeys = new Set(removed.map(tabKey))
    if (composer.picker && (removedKeys.has(composer.picker.key) || removedKeys.has(shownActive) && composer.picker.key===auxKey)) {
      composer.setPicker(undefined)
    }
    if (removedKeys.has(shownActive)) {
      const keep = remaining.find(tab => tabKey(tab) === referenceKey) ?? remaining[0]
      setActive(keep ? tabKey(keep) : '')
    }
    setTabs(items => items.filter(item => !removedKeys.has(tabKey(item))))
    setPreload(items => items.filter(key => !removedKeys.has(key)))
    setClosed(items => [...readingTabs(removed).reverse(), ...items.filter(item => !removedKeys.has(tabKey(item)))].slice(0, 12))
    removedKeys.forEach(key => {
      consumeJump(key)
      composer.dismissFloating(key)
    })
    if (removedKeys.has(shownActive) && auxKey) composer.dismissFloating(auxKey)
    discardScroll(removedKeys)
    forget(removedKeys)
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

  function closeBoardPicker() {
    pickerRegistration.current++
    setBoardPickerAnchor(undefined)
  }

  function openPickedBoard(code: string, source = boardPickerAnchor?.source, background = false) {
    if (source === 'catalog') selectCatalogBoard(code)
    else open({ board: code }, background)
    closeBoardPicker()
  }

  async function submitBoardPicker(event?: FormEvent) {
    event?.preventDefault()
    if (validatingBoard || exactHiddenBoard) return
    if (exactBoard) { openPickedBoard(exactBoard.code); return }
    if (!manualCode) {
      if (pickerPinned.length + pickerOthers.length === 1) {
        openPickedBoard((pickerPinned[0] ?? pickerOthers[0]).code)
      }
      return
    }
    const code = manualCode
    const registration = pickerRegistration.current
    const source = boardPickerAnchor?.source
    setBoardPickerError('')
    setValidatingBoard(true)
    const result = await request(() => window.chan.validateBoard(code))
    setValidatingBoard(false)
    if (!result.ok) {
      if (registration === pickerRegistration.current) setBoardPickerError(result.error)
      return
    }
    setManualBoards(items => items.some(board => board.code === result.value.code) ? items : [...items, result.value])
    if (registration === pickerRegistration.current) openPickedBoard(result.value.code, source)
  }

  function removeManualBoard(code: string) {
    setManualBoards(items => items.filter(board => board.code !== code))
    setRailMenu(undefined)
    transientNotice('/' + code + '/ removida do seletor.')
  }

  async function openOfficial(target?: { board?: string; threadId?: number }) {
    setNotice('')
    const view = target?.board && target.threadId === undefined
      ? (activeTab?.board === target.board && modeFor(target.board) === 'board' ? boardPages[target.board] ?? 0 : 'catalog')
      : undefined
    const result = await request(() => window.chan.openSite(target?.board, target?.threadId, view))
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
    if (item.target.threadId === undefined && item.post === undefined) {
      toggleBoardPin(item.target.board)
      return
    }
    setFavorites(items => items.some(entry => savedKey(entry) === savedKey(item))
      ? items.filter(entry => savedKey(entry) !== savedKey(item)) : [...items, item])
  }

  const onUnread = useCallback((key: string, count: number) => {
    setUnread(values => values[key] === count ? values : { ...values, [key]: count })
  }, [])

  function hideBoard(board: Board) {
    setHiddenBoards(items => items.some(item => item.code === board.code) ? items : [...items, board])
    setUndoBoard(board)
  }

  function restoreBoard(code?: string) {
    setHiddenBoards(items => code ? items.filter(item => item.code !== code) : [])
    setUndoBoard(current => !code || current?.code === code ? undefined : current)
  }

  function preserveAnchor(viewport: HTMLDivElement | null, action: () => void) {
    const items = viewport?.getElementsByClassName('post')
    const bounds = viewport?.getBoundingClientRect()
    const visibleTop = viewport?.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? bounds?.top ?? 0
    const anchor = items?.[firstVisiblePost(items, visibleTop)]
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
    setOwn(items => items.map(item => (!window.chan.personalPosts || item.profileId === profiles.list?.active)
      && item.board === target.board && item.threadId === target.threadId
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
    if ((target.board === effectiveCatalogBoard && !catalogCollapsed) || overboards.includes(target.board)) load({ board: target.board })
    if (target.kind === 'thread') {
      const tab = tabs.find(item => item.board === target.board && item.threadId === target.threadId)
      if (tab) close(tab)
      open({ board: target.board })
    }
    transientNotice(target.kind === 'attachments' ? 'Exclusão dos anexos confirmada.' : target.kind === 'thread'
      ? 'Exclusão do fio confirmada.' : 'Exclusão do post confirmada.')
  }

  function revealTree(target: Target) {
    const key = tabKey(target)
    setTreeReveal(value => ({ ...value, [key]: (value[key] ?? 0) + 1 }))
  }

  const missingQuotes = useRef(new Map<string, number>())
  function follow(quote: Quote, background = false) {
    const key = tabKey(quote)
    if (snapshots[key] && !lookupPost(snapshots, quote)) {
      // A cópia pode estar defasada. Limitar novas tentativas por destino.
      const missingKey = key + ':' + quote.postId
      if ((missingQuotes.current.get(missingKey) ?? 0) > Date.now()) {
        transientNotice('Post #' + quote.postId + ' indisponível nesta leitura.')
        return
      }
      missingQuotes.current.delete(missingKey)
      missingQuotes.current.set(missingKey, Date.now() + 30000)
      if (missingQuotes.current.size > 32) missingQuotes.current.delete(missingQuotes.current.keys().next().value!)
      setRevisions(values => ({ ...values, [key]: (values[key] ?? 0) + 1 }))
    }
    revealTree(quote)
    open({ board: quote.board, threadId: quote.threadId }, background, quote.postId)
  }

  const currentDraft = libraryOwner && !tabs.some(tab => tabKey(tab) === libraryOwner) ? undefined : libraryTarget
  // Na Board e no Overboard o painel que contém a resposta rápida pode ser
  // diferente do fio de destino, inclusive se esse fio também tiver uma aba.
  function draftOwner(target: Target) {
    const key = tabKey(target)
    const aux = composer.auxFloatingTarget
    if (activeTab && !activeTab.editor && aux && tabKey(aux) === key &&
        (!aux.threadId || !activeTab.threadId && (activeTab.board === aux.board ||
          activeTab.board === OVERBOARD && overboards.includes(aux.board)))) return shownActive
    return readers.some(tab => tabKey(tab) === key) ? key : undefined
  }
  function selectDraft(target?: Target) {
    chooseDraft(false)
    setLibraryTarget(target)
    const board = target && tabs.find(tab => tab.board === target.board && tab.threadId === undefined)
    const owner = target && (overActive && overboards.includes(target.board) ? shownActive
      : draftOwner(target) ?? (board && tabKey(board)))
    setLibraryOwner(owner)
    if (target) void composer.loadOptions(target)
  }
  function library(target?: Target) {
    const fallback = activeTab?.board.startsWith('@') ? undefined : activeTab ?? (effectiveCatalogBoard ? { board: effectiveCatalogBoard } : undefined)
    selectDraft(target ?? fallback)
    setVisitedLibrary(true)
    setManager('media')
  }

  async function chooseLibraryInSettings() {
    const result = await request(() => window.chan.chooseLibrary())
    if (result.ok && result.value) {
      composer.setLibraryConfigured(true)
      composer.setLibraryName(result.value)
      setMediaFolder('')
      transientNotice('Pasta /b/ folder configurada: ' + result.value + '.')
    } else if (!result.ok) {
      setNotice(result.error)
    }
  }

  async function disconnectLibraryInSettings() {
    const result = await request(() => window.chan.clearLibrary())
    if (result.ok) {
      composer.setLibraryConfigured(false)
      composer.setLibraryName('')
      composer.setAttachSource('native')
      setMediaFolder('')
      transientNotice('/b/ folder desativada. Os arquivos originais foram mantidos.')
    } else {
      setNotice(result.error)
    }
  }

  function setMedia(keys: string[], hideItem: boolean) {
    const changed = hideItem ? keys.filter(key => !mediaHidden.includes(key)) : keys
    setMediaHidden(items => hideItem ? [...new Set([...items.map(stableMediaKey), ...keys])] : items.map(stableMediaKey).filter(key => !keys.includes(key)))
    if (hideItem && changed.length) setUndoMedia(changed)
    if (!hideItem) setUndoMedia(items => items.filter(key => !keys.includes(key)))
  }

  async function reuse(target: Target, file: Attachment) {
    const result = await request(() => window.chan.importAttachment(file.url, file.name))
    if (result.ok) {
      composer.append(target, [result.value])
      transientNotice('Anexo guardado no rascunho.')
    } else setNotice(result.error)
  }

  async function saveMedia(file: Attachment) {
    const result = await request(() => window.chan.saveLibrary(mediaFolder, file.url, file.name))
    if (result.ok) transientNotice('Arquivo salvo como ' + result.value + '.')
    else setNotice(result.error)
  }

  // Uma prévia antiga não pode reaparecer ao fechar uma aba já atualizada.
  useEffect(() => {
    setPreviewCache(current => {
      const keys = Object.keys(current).filter(key => snapshots[key])
      if (!keys.length) return current
      const remaining = { ...current }
      for (const key of keys) delete remaining[key]
      return remaining
    })
  }, [snapshots])

  const consumeJump = useCallback((key: string) => setJumps(previous => {
    if (!(key in previous)) return previous
    const next = { ...previous }
    delete next[key]
    return next
  }), [])

  function getPreviewThread(target: Target) {
    const key = tabKey(target)
    const snapshot = snapshots[key]
    return snapshot && !Array.isArray(snapshot) ? snapshot : previewCache[key]
  }

  function canPreview(quote: Quote) {
    const target = { board: quote.board, threadId: quote.threadId }
    return !hiddenBoards.some(board => board.code === quote.board)
      && !hidden.some(item => tabKey(item.target) === tabKey(target) && (item.post === undefined || item.post === quote.postId))
  }

  function preview(quote: Quote) {
    if (!canPreview(quote) || pendingPreviews.current.size >= 2) return
    const key = tabKey(quote)
    const snapshot = snapshots[key]
    if ((snapshot && !Array.isArray(snapshot)) || previewCache[key] || pendingPreviews.current.has(key) || (previewFailures.current.get(key) ?? 0) > Date.now()) return
    pendingPreviews.current.add(key)
    void updates.read(quote).then(result => {
      pendingPreviews.current.delete(key)
      if (!result.ok) {
        previewFailures.current.delete(key)
        previewFailures.current.set(key, Date.now() + Math.max(30000, result.retryAfterMs ?? 0))
        if (previewFailures.current.size > 32) previewFailures.current.delete(previewFailures.current.keys().next().value!)
      }
      if (result.ok && !Array.isArray(result.value)) {
        const thread = result.value
        setPreviewCache(previous => Object.fromEntries([...Object.entries(previous), [key, thread]].slice(-16)))
      }
    })
  }

  function tabTitle(tab: Tab): string {
    if (tab.board.startsWith('@')) return labelFor(tab)
    if (tab.threadId === undefined) return '/' + tab.board + '/ ' + (modeFor(tab.board) === 'board' ? 'Board' : 'Catálogo')
    const key = tabKey(tab)
    const snap = snapshots[key]
    const threadObj = snap && !Array.isArray(snap) ? snap : undefined
    const catalogEntry = catalog(tab.board)?.find(item => item.id === tab.threadId)
    const subject = threadObj?.op.subject || catalogEntry?.op.subject
    const excerpt = !subject
      ? (threadObj?.op.comment ?? catalogEntry?.op.comment ?? []).map(part => part.text).join('').trim().replace(/\s+/g, ' ').slice(0, 26)
      : ''
    return '/' + tab.board + '/ ' + (subject || excerpt || '#' + tab.threadId)
  }

  function startNewThread(board: string) {
    if (!board) return
    if (activeTab?.editor || !manager && !activeTab) {
      if (activeTab?.editor) open({ board })
      composer.activate({ board }, true, false)
    } else {
      const existingBoardTab = ordered.find(tab => tab.board === board && tab.threadId === undefined)
      if (existingBoardTab && !manager && shownActive === tabKey(existingBoardTab)) {
        composer.activate({ board }, true, false)
      } else {
        composer.activate({ board }, true, true)
      }
    }
  }

  const catalogBoardInfo = registeredBoards.find(board => board.code === effectiveCatalogBoard)
  const catalogThreads = effectiveCatalogBoard ? (catalog(effectiveCatalogBoard) ?? []) : []
  const isCatalogLoading = effectiveCatalogBoard ? !!loading[sideKey] : false
  const currentCatalogError = effectiveCatalogBoard ? (errors[sideKey] ?? '') : ''

  const officialTarget = activeTab?.board.startsWith('@') ? null : officialTargetForView(manager, activeTab, effectiveCatalogBoard || undefined)
  const officialLabel = officialTarget === null
    ? 'Abrir no site indisponível nesta tela'
    : officialTarget.threadId !== undefined
      ? `Abrir /${officialTarget.board}/ #${officialTarget.threadId} no site oficial`
      : officialTarget.board
        ? `Abrir /${officialTarget.board}/ no site oficial`
        : 'Abrir 1500chan no site oficial'

  const destinations: { key: Manager; label: string; icon: string }[] = [
    { key: 'favorites', label: 'Favoritos', icon: 'bookmark' },
    ...(composer.libraryConfigured ? [{ key: 'media' as const, label: '/b/ folder', icon: 'media' }] : []),
    { key: 'history', label: 'Meus posts', icon: 'posts' },
    { key: 'hidden', label: 'Ocultos', icon: 'hidden' },
    { key: 'settings', label: 'Configurações', icon: 'settings' },
  ]

  const pickerPinned = filterBoards(resolvedBoards.pinned, boardPickerQuery)
  const pickerOthers = filterBoards(resolvedBoards.unpinned, boardPickerQuery)
  const typedCode = boardPickerQuery.trim().replace(/^\/|\/$/g, '')
  const sameCode = (board: Board) => board.code.toLocaleLowerCase('pt-BR') === typedCode.toLocaleLowerCase('pt-BR')
  const exactBoard = resolvedBoards.visible.find(board => board.code === typedCode) ?? resolvedBoards.visible.find(sameCode)
  const exactHiddenBoard = !exactBoard && hiddenBoards.find(board => board.code === typedCode || sameCode(board))
  let manualCode: string | undefined
  if (!exactBoard && !exactHiddenBoard && typedCode) {
    try { manualCode = boardCode(typedCode) } catch { /* Busca por nome. */ }
  }

  // A resposta da Board acompanha o painel que conhece o estado do fio.
  // Uma criação iniciada pelo catálogo lateral pode não ter painel próprio.
  const activeReaderTargetKey = !manager
    ? (activeTab ? tabKey(activeTab) : effectiveCatalogBoard ? tabKey({ board: effectiveCatalogBoard }) : '')
    : ''
  const auxTarget = composer.auxFloatingTarget
  const auxKey = auxTarget ? tabKey(auxTarget) : ''
  const showAuxFloating = !manager && !activeTab?.editor && auxTarget && auxTarget.threadId === undefined && auxKey !== activeReaderTargetKey
  const draftTargets = useMemo(() => {
    const targets = ordered.filter(tab => !tab.board.startsWith('@'))
    if (effectiveCatalogBoard && !targets.some(tab => tab.board === effectiveCatalogBoard && !tab.threadId)) {
      targets.push({ board: effectiveCatalogBoard })
    }
    return targets
  }, [ordered, effectiveCatalogBoard])

  useEditorRequests(tabs, request => {
    const fromLibrary = manager === 'media'
    const current = fromLibrary ? currentDraft : activeTab && !activeTab.board.startsWith('@') ? activeTab : undefined
    const focused = document.activeElement?.closest('.composer-float')?.querySelector<HTMLElement>('[data-draft]')
    const target = request.target ?? (focused?.dataset.draft === auxKey ? auxTarget : current)
    const parent = activeTab?.editor
    const sameDraft = parent?.entry.target && target && tabKey(parent.entry.target) === tabKey(target)
    const owner = sameDraft ? parent.owner : target && (fromLibrary && currentDraft && tabKey(currentDraft) === tabKey(target)
      ? libraryOwner : draftOwner(target))
    const via = fromLibrary ? 'library' : request.target ? 'composer' : 'reader'
    const editor = new EditorSession({ ...request, target }, owner ?? (target?.threadId ? tabKey(target) : undefined), shownActive, via)
    open({ board: editorPrefix + editor.id, editor })
  })

  return <ArchiveContext.Provider value={archive.actions}><ReadingText.Provider value={display}><HideImagesContext.Provider value={hideImages}>
    <HideSpoilersContext.Provider value={hideSpoilers}><AutomaticCovers.Provider value={youtubeCovers === true}><DownloadFeedbackContext.Provider value={downloadFeedback}>
    <MediaRecoveryContext.Provider value={mediaRevision}><ComposerContext.Provider value={composer}>
    <div className={'app-shell' + (railCollapsed ? ' rail-hidden' : '')}>
      {!railCollapsed && <aside className="rail" aria-label="Navegação principal">
        <button type="button" className="rail-logo" title="SapoDesk · Ir ao leitor" aria-label="SapoDesk"
          onClick={() => setManager(undefined)}>
          <img src={mascot} width="36" height="36" alt="" draggable={false} />
        </button>

        <button
          type="button"
          className={'rail-explore board-picker-trigger' + (boardPickerAnchor?.source === 'rail' ? ' active' : '')}
          title="Explorar boards"
          aria-label="Explorar boards"
          aria-expanded={boardPickerAnchor?.source === 'rail'}
          onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect()
            pickerRegistration.current++
            setBoardPickerError('')
            setBoardPickerQuery('')
            setBoardPickerAnchor(current => current?.source === 'rail' ? undefined : { rect, source: 'rail' })
          }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
        </button>

        <button type="button" className={'rail-tool' + (overActive ? ' active' : '')}
          aria-current={overActive ? 'page' : undefined} title="Overboard" aria-label="Overboard"
          onClick={event => open({ board: OVERBOARD }, event.ctrlKey || event.metaKey)}
          onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
          onAuxClick={event => { if (event.button === 1) open({ board: OVERBOARD }, true) }}>
          <Icon name="rail-overboard" /><span>Overboard</span>
        </button>
        <nav className="rail-boards" aria-label="Boards fixadas">
          {resolvedBoards.pinned.map(board => {
            const isBoardSelected = !manager && activeTab?.board === board.code
            return <button
              key={board.code}
              type="button"
              draggable
              className={'rail-board' + (isBoardSelected ? ' active' : '')}
              title={`/${board.code}/ — ${board.name} (arraste para reordenar · botão direito para opções)`}
              aria-label={`/${board.code}/ ${board.name}`}
              aria-current={isBoardSelected ? 'true' : undefined}
              onDragStart={event => {
                draggingBoard.current = board.code
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', board.code)
              }}
              onDragEnd={() => { draggingBoard.current = undefined }}
              onDragOver={event => { if (draggingBoard.current) event.preventDefault() }}
              onDrop={event => {
                event.preventDefault()
                if (draggingBoard.current) {
                  setBoardPins(state => reorderPinnedBoards(resolvedBoards.pinned, state, draggingBoard.current!, board.code))
                }
                draggingBoard.current = undefined
              }}
              onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
              onAuxClick={event => {
                if (event.button === 1) {
                  event.preventDefault()
                  open({ board: board.code }, true)
                }
              }}
              onContextMenu={event => {
                event.preventDefault()
                setRailMenu({ board, x: event.clientX, y: event.clientY })
              }}
              onClick={event => {
                if (event.ctrlKey || event.metaKey) open({ board: board.code }, true)
                else open({ board: board.code })
              }}>
              /{board.code}/
            </button>
          })}
        </nav>

        <nav className="rail-tools" aria-label="Ferramentas">
          <button type="button" className={'rail-tool archive-rail' + (!manager && (activeTab?.board === SAVED || activeTab?.board.startsWith(LOCAL)) ? ' active' : '')}
            title="Salvos" aria-label="Salvos" onClick={() => open({ board: SAVED })}>
            <Icon name="rail-archive" /><span>Salvos</span><ArchiveIndicator archive={archive} />
          </button>
          <button type="button" className="rail-tool" title="Editor de mídia (Ctrl+E)" aria-label="Editor de mídia" onClick={() => editMedia()}>
            <Icon name="cut" /><span>Editor</span>
          </button>
          {destinations.map(({ key, label, icon }) => <button
            key={key}
            type="button"
            className={'rail-tool' + (manager === key ? ' active' : '')}
            aria-current={manager === key ? 'page' : undefined}
            aria-label={label}
            title={label}
            onDragOver={event => {
              if (key === 'media' && event.dataTransfer.types.includes('application/x-sapo-post')) {
                event.preventDefault()
                if (manager !== 'media') library()
              }
            }}
            onClick={() => key === 'media' ? library() : setManager(current => current === key ? undefined : key)}>
            <Icon name={'rail-' + icon} />
            <span>{key === 'settings' ? 'Ajustes' : label}</span>
          </button>)}
        </nav>
      </aside>}

      <div className="workspace-main">
        <header className="tabbar">
          <div className="pane-toggles">
            <button type="button" className="icon-button" aria-pressed={!railCollapsed}
              title={railCollapsed ? 'Mostrar barra de boards' : 'Recolher barra de boards'}
              aria-label={railCollapsed ? 'Mostrar barra de boards' : 'Recolher barra de boards'}
              onClick={() => setRailCollapsed(value => !value)}><Icon name="panel" /></button>
            <button type="button" className="icon-button" aria-pressed={!catalogCollapsed}
              title={catalogCollapsed ? 'Mostrar catálogo lateral' : 'Recolher catálogo lateral'}
              aria-label={catalogCollapsed ? 'Mostrar catálogo lateral' : 'Recolher catálogo lateral'}
              onClick={() => setCatalogCollapsed(value => !value)}><Icon name="sidebar" /></button>
          </div>

          <div className="tab-navigation">
            {tabOverflow && <button type="button" className="icon-button" aria-label="Rolar abas para a esquerda"
              title="Rolar abas para a esquerda" disabled={!tabEdges.left} onClick={() => scrollTabs(-1)}><Icon name="tab-left" /></button>}
            <div className="tabs" ref={tabStrip} onScroll={event => syncTabEdges(event.currentTarget)} aria-label="Abas abertas">
              {ordered.map((tab, index) => {
                const key = tabKey(tab)
                const count = postCounts[key]
                const selected = !manager && key === shownActive
                return <div className={'tab' + (selected ? ' selected' : '') + (tab.editor ? ' editor-tab' : '')} key={key} draggable
                  onContextMenu={event => {
                    event.preventDefault()
                    setTabMenu({ tab, key, x: event.clientX, y: event.clientY })
                  }}
                  onDragStart={event => {
                    draggingTab.current = key
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', key)
                  }}
                  onDragEnd={() => { draggingTab.current = undefined }}
                  onDragOver={event => { if (draggingTab.current) event.preventDefault() }}
                  onDrop={event => {
                    event.preventDefault()
                    if (draggingTab.current) reorder(draggingTab.current, key)
                    draggingTab.current = undefined
                  }}>
                  <button className="tab-label" title={tab.editor ? undefined : labelFor(tab) + ' · ' + display(tabTitle(tab))} aria-current={selected ? 'page' : undefined}
                    onClick={() => { if (selected) revealTab(); open(tab) }}
                    onKeyDown={event => {
                      if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
                      event.preventDefault()
                      const neighbor = ordered[index + (event.key === 'ArrowLeft' ? -1 : 1)]
                      if (neighbor) reorder(key, tabKey(neighbor))
                    }}
                    onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
                    onAuxClick={event => { if (event.button === 1) close(tab) }}>
                    {tab.pinned && <Icon name="pin" />}
                    {tab.editor ? <EditorTabLabel session={tab.editor} /> : <span>{display(tabTitle(tab))}</span>}
                    {isCatalogTab(tab) ? <NewThreadCount tracker={tracker} board={tab.board} overboards={overboards} />
                      : !!count && <span className="unread-count">{count}</span>}
                  </button>
                  <button className="icon-button tab-close" aria-label={'Fechar aba ' + labelFor(tab)} title="Fechar aba"
                    onClick={() => close(tab)}><Icon name="close" /></button>
                </div>
              })}
            </div>
            {tabOverflow && <button type="button" className="icon-button" aria-label="Rolar abas para a direita"
              title="Rolar abas para a direita" disabled={!tabEdges.right} onClick={() => scrollTabs(1)}><Icon name="tab-right" /></button>}
          </div>

          <button className="icon-button reopen-tab" disabled={!closed.length} title="Reabrir a última aba fechada"
            aria-label="Reabrir aba" onClick={() => { if (closed[0]) open(closed[0]) }}><Icon name="reopen" /></button>

          <NotificationBell inbox={inbox} setInbox={setInbox} visible={canPreview} follow={follow}
            viewAll={() => setManager('notifications')} />
          <QuickProfiles state={profiles} settings={() => setManager('settings')} />
          <QuickSettings appearance={appearance} media={mediaOptions} threadAuto={threadAuto} catalogAuto={catalogAuto}
            settings={() => setManager('settings')} />
          <button type="button" className="site-open-global ghost action" disabled={officialTarget === null}
            title={officialLabel} aria-label="Abrir no site"
            onClick={() => { if (officialTarget) void openOfficial(officialTarget) }}>
            <Icon name="external" /><span>Abrir no site</span>
          </button>
        </header>

        {createPortal(<>
          {!!floodNotices.length && <FloodDialog key={floodNotices[0].id} detail={floodNotices[0].detail}
            dismiss={() => setFloodNotices(current => current.slice(1))} />}
          <div className="app-toast-stack" aria-label="Avisos do aplicativo">
            <InternetImports />
            {draftError && <Toast label="Rascunho pendente" actions={
              <button className="secondary" onClick={() => composer.drafts.flush()}>Tentar salvar novamente</button>}>
              Não foi possível salvar o rascunho. As alterações estão apenas na memória. Libere espaço antes de fechar.
            </Toast>}
            {verificationPending && <Toast label="Verificação do site" actions={<>
              <button className="secondary" onClick={() => void request(() => window.chan.verification()).then(result => { if (!result.ok) setNotice(result.error) })}>
                {sessionAccess.windowOpen ? 'Focar verificação' : 'Abrir verificação'}
              </button>
              <button className="secondary" onClick={() => void request(() => window.chan.retryMedia()).then(result => { if (!result.ok) setNotice(result.error) })}>Tentar após verificar</button>
            </>}>
              {sessionAccess.message ?? (sessionAccess.windowOpen ? 'Conclua a verificação na janela oficial para liberar as mídias.' : 'O site solicita verificação oficial para carregar as mídias.')}
            </Toast>}
            {notice && notice.id === undefined && <Toast dismiss={() => setNotice('')}>{notice.message}</Toast>}
          </div>
          <div className="app-toast-stack app-toast-stack-transient" aria-label="Avisos temporários">
            {notice?.id !== undefined && <Toast key={notice.id} transient dismiss={() => setNotice('')}>{notice.message}</Toast>}
            {(undo || undoBoard || !!undoMedia.length) && <Toast key={JSON.stringify([undo && savedKey(undo), undoBoard?.code, undoMedia])} transient
              dismiss={() => { setUndo(undefined); setUndoBoard(undefined); setUndoMedia([]) }} actions={<>
                {undo && <button className="text-link" onClick={() => restore(undo)}>Desfazer ocultação</button>}
                {undoBoard && <button className="text-link" onClick={() => restoreBoard(undoBoard.code)}>Restaurar /{undoBoard.code}/</button>}
                {!!undoMedia.length && <button className="text-link" onClick={() => setMedia(undoMedia, false)}>Restaurar mídia</button>}
              </>}>
              {Number(!!undo) + Number(!!undoBoard) + Number(!!undoMedia.length) > 1 ? 'Conteúdo ocultado.' : undoBoard ? 'Board /' + undoBoard.code + '/ ocultada.' : undo ? undo.post !== undefined ? 'Post ocultado.' : 'Fio ocultado.' : 'Anexos ocultados.'}
            </Toast>}
          </div>
        </>, document.body)}

        <div className={'three-pane-body' + (catalogCollapsed || manager === 'media' ? ' catalog-hidden' : '')}
          style={{ '--catalog-width': `${catalogWidth}px` } as CSSProperties}>
          {!catalogCollapsed && <aside hidden={manager === 'media'} className="catalog-pane" aria-label="Catálogo lateral">
            <header className="catalog-pane-header">
              <button
                type="button"
                className="catalog-board-selector board-picker-trigger"
                aria-label="Selecionar board do catálogo"
                aria-expanded={boardPickerAnchor?.source === 'catalog'}
                title={effectiveCatalogBoard ? `/${effectiveCatalogBoard}/ — ${catalogBoardInfo?.name ?? 'Trocar board'}` : 'Selecionar board'}
                onClick={event => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  pickerRegistration.current++
                  setBoardPickerError('')
                  setBoardPickerQuery('')
                  setBoardPickerAnchor(current => current?.source === 'catalog' ? undefined : { rect, source: 'catalog' })
                }}>
                <strong>{effectiveCatalogBoard ? `/${effectiveCatalogBoard}/` : 'Boards'}</strong>
                {catalogBoardInfo?.name && <span className="catalog-board-name">— {catalogBoardInfo.name}</span>}
                <Icon name="chevron" />
              </button>
              {effectiveCatalogBoard && <button type="button" className="icon-button"
                title={`Criar fio em /${effectiveCatalogBoard}/`} aria-label={`Criar fio em /${effectiveCatalogBoard}/`}
                onClick={() => startNewThread(effectiveCatalogBoard)}><Icon name="plus" /></button>}
            </header>

            <div className="catalog-pane-scroll" ref={catalogViewportRef} onScroll={event => {
              if (!effectiveCatalogBoard || restoredCatalogBoard.current !== effectiveCatalogBoard) return
              if (document.documentElement.hasAttribute('data-theme-preview')) return
              const nextTop = event.currentTarget.scrollTop
              catalogScrolls.save(effectiveCatalogBoard, nextTop)
            }}>
              {currentCatalogError && <p className="feedback" role="alert">{currentCatalogError}</p>}
              {effectiveCatalogBoard ? <Catalog key={effectiveCatalogBoard} mediaHidden={mediaHidden}
                sidebar
                data={catalogThreads}
                tracker={tracker} active={manager !== 'media'}
                preferences={sidePreferences}
                setPreferences={setSidePreferences}
                search={sideQueries[effectiveCatalogBoard] ?? ''}
                onSearch={value => setSideQueries(previous => ({ ...previous, [effectiveCatalogBoard]: value }))}
                pins={pins}
                pin={id => setPins(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])}
                hidden={hidden}
                hide={hide}
                favorites={nonBoardFavorites}
                favorite={favorite}
                open={open}
                animateGif={animateGif}
                activeThreadKey={!manager ? shownActive : undefined}
                busy={isCatalogLoading}
                unread={postCounts}
                automatic={<AutoUpdate target={{ board: effectiveCatalogBoard }} preference={catalogAuto} updates={updates} />}
                onRefresh={() => load({ board: effectiveCatalogBoard })}
              /> : <p className="muted catalog-empty">{discovering ? 'Descobrindo boards…' : 'Escolha uma board em Todas.'}</p>}
            </div>

            <footer className="catalog-pane-footer">
              <span>
                {isCatalogLoading ? 'Catálogo · atualizando…'
                  : effectiveCatalogBoard ? `Catálogo · /${effectiveCatalogBoard}/ · ${catalogThreads.length} fios`
                  : 'Catálogo'}
              </span>
              {discovery?.source === 'historical' && <small title={discovery.warning}>Lista histórica</small>}
            </footer>

            <div className="catalog-resizer" role="separator" aria-orientation="vertical" aria-label="Redimensionar catálogo"
              onPointerDown={event => {
                if (event.button !== 0) return
                event.preventDefault()
                const pane = event.currentTarget.parentElement
                if (!pane) return
                const startX = event.clientX
                const startWidth = pane.getBoundingClientRect().width
                const pointerId = event.pointerId
                catalogDrag.current?.abort()
                const drag = new AbortController()
                catalogDrag.current = drag
                const options = { signal: drag.signal }
                const stop = (end: PointerEvent) => {
                  if (end.pointerId === pointerId) drag.abort()
                }
                window.addEventListener('pointermove', move => {
                  if (move.pointerId !== pointerId) return
                  const width = window.innerWidth
                  const maxAllowed = width <= 820 ? Math.min(225, width * 0.33) : Math.min(440, width * 0.48)
                  const next = Math.max(175, Math.min(maxAllowed, Math.round(startWidth + move.clientX - startX)))
                  setCatalogWidth(next)
                }, options)
                window.addEventListener('pointerup', stop, options)
                window.addEventListener('pointercancel', stop, options)
                window.addEventListener('blur', () => drag.abort(), options)
              }} />
          </aside>}

          <main className="reader-pane">
            {manager === 'notifications' && <Notifications animateGif={animateGif} inbox={inbox} setInbox={setInbox} follow={follow}
              visible={canPreview} mediaHidden={mediaHidden} close={() => setManager(undefined)} />}
            {manager === 'media' && choosingDraft && <div className="draft-choice" role="dialog" aria-label="Escolha o rascunho">
              <strong>Escolha o rascunho</strong>
              {ordered.filter(tab => !tab.board.startsWith('@')).map(tab => <button key={tabKey(tab)} className="secondary" onClick={() => selectDraft(tab)}>{draftLabel(tab)}</button>)}
              {effectiveCatalogBoard && !ordered.some(tab => tab.board === effectiveCatalogBoard && !tab.threadId) && <button onClick={() => selectDraft({ board: effectiveCatalogBoard })}>Novo fio em /{effectiveCatalogBoard}/</button>}
              <button autoFocus className="ghost" onClick={() => chooseDraft(false)}>Cancelar</button>
            </div>}
            {visitedLibrary && <MediaLibrary
              searchTarget={currentDraft} visible={manager === 'media'} autoGif={animateGif} chooseTarget={() => chooseDraft(true)}
              options={currentDraft && composer.options[tabKey(currentDraft)]}
              existingFiles={currentDraft && composer.drafts.get(tabKey(currentDraft)).files.length}
              close={() => setManager(undefined)}
              folder={mediaFolder}
              setFolder={setMediaFolder}
              destination={currentDraft ? draftLabel(currentDraft) : undefined}
              onConfigured={name => { composer.setLibraryConfigured(true); composer.setLibraryName(name) }}
              add={files => {
                if (!currentDraft) return
                composer.append(currentDraft, files)
                if (libraryOwner) setActive(libraryOwner)
              }}
            />}

            {manager === 'settings' && <section className="manager settings" ref={managerViewportRef}>
              <header className="toolbar reader-header"><h1>Configurações</h1><button className="ghost" onClick={() => setManager(undefined)}>Voltar ao leitor</button></header>
              <div className="settings-content">
                <ProfileSettings state={profiles} />
                <section className="settings-group"><h2>Leitura</h2>
                  <label className="setting-row">Modo árvore de respostas <input type="checkbox" checked={threaded} onChange={event => setThreaded(event.target.checked)} /></label>
                  <label className="setting-row">Animar números finais repetidos <input type="checkbox" checked={rainbow} onChange={event => setRainbow(event.target.checked)} /></label>
                  <label className="setting-row" title="Reversão visual aproximada do dicionário histórico">Remover filtros natalinos
                    <input type="checkbox" checked={removeChristmas} onChange={event => setRemoveChristmas(event.target.checked)} />
                  </label>
                  <IntervalSetting label="Atualização automática de fios" preference={threadAuto} />
                  <IntervalSetting label="Atualização automática de catálogos" preference={catalogAuto} />
                  <label className="setting-row">Duração do indicador de fio novo
                    <select value={minutes} onChange={event => setMinutes(Number(event.target.value))}>
                      <option value={15}>15 minutos</option>
                      <option value={30}>30 minutos</option>
                      <option value={60}>1 hora</option>
                      <option value={120}>2 horas</option>
                      <option value={0}>Desativado</option>
                    </select>
                  </label>
                </section>
                <AppearanceSettings appearance={appearance} />
                <section className="settings-group"><h2>Anexos e mídias</h2>
                  <label className="setting-row">Ao arquivar em Salvos
                    <select value={archive.originals ? 'original' : 'thumbnail'} onChange={event => archive.setOriginals(event.target.value === 'original')}>
                      <option value="original">Texto e mídias originais</option>
                      <option value="thumbnail">Texto e miniaturas</option>
                    </select>
                  </label>
                  <DownloadFolder />
                  <label className="setting-row">Origem padrão ao anexar
                    <select aria-label="Origem padrão ao anexar" value={composer.attachSource}
                      onChange={event => composer.setAttachSource(event.target.value as AttachSource)}>
                      <option value="native">Explorador nativo do sistema</option>
                      <option value="library">/b/ folder integrada</option>
                    </select>
                  </label>
                  <div className="setting-row">
                    <span>
                      /b/ folder opcional{composer.libraryConfigured && composer.libraryName ? ` · ${composer.libraryName}` : ' · Não configurada'}
                    </span>
                    <div className="compact-controls">
                      <button className="secondary" onClick={() => void chooseLibraryInSettings()}>
                        {composer.libraryConfigured ? 'Alterar pasta…' : 'Escolher pasta existente…'}
                      </button>
                      {composer.libraryConfigured && <button className="secondary" onClick={() => library()}>Abrir /b/ folder</button>}
                      {composer.libraryConfigured && <button className="ghost" onClick={() => void disconnectLibraryInSettings()}>Desativar</button>}
                    </div>
                  </div>
                  <p className="muted setting-note">Os arquivos permanecem no diretório original escolhido e nunca são enviados automaticamente.</p>
                  <MediaOptions settings={mediaOptions} />
                </section>
                <ComposerSettings />
                <section className="settings-group"><h2>Navegação</h2>
                  <label className="setting-row">Recolher barra de boards <input type="checkbox" checked={railCollapsed}
                    onChange={event => setRailCollapsed(event.target.checked)} /></label>
                  <label className="setting-row">Recolher catálogo lateral <input type="checkbox" checked={catalogCollapsed}
                    onChange={event => setCatalogCollapsed(event.target.checked)} /></label>
                  <label className="setting-row">Ocultar fios trancados <input type="checkbox" checked={!!preferences.hideLocked}
                    onChange={event => {
                      const hideLocked = event.target.checked
                      setPreferences(previous => ({ ...previous, hideLocked }))
                      setSidePreferences(previous => ({ ...previous, hideLocked }))
                      over.changePreferences({ ...over.preferences, hideLocked })
                    }} /></label>
                  <button className="secondary" disabled={discovering} onClick={() => void discover()}>Atualizar lista de boards</button>
                </section>
              </div>
              <ScrollButtons viewport={managerViewportRef} active={manager === 'settings'} />
            </section>}

            {manager === 'history' && <section className="manager" ref={managerViewportRef}>
              <header className="toolbar reader-header"><h1>Meus posts</h1><button className="ghost" onClick={() => setManager(undefined)}>Voltar ao leitor</button></header>
              <div className="content">
                <input type="search" aria-label="Buscar no histórico pessoal" placeholder="Buscar no histórico pessoal"
                  value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} />
                {!own.length && <p className="muted">Nenhuma publicação confirmada neste cliente.</p>}
                {own.filter(post => [post.board, post.threadId, post.postId, post.excerpt].join(' ')
                  .toLocaleLowerCase('pt-BR').includes(historyQuery.toLocaleLowerCase('pt-BR')))
                  .map(post => <article className="saved-item" key={[post.profileId, post.board, post.threadId, post.postId].join(':')}>
                    <button className="text-link" onClick={() => open({ board: post.board, threadId: post.threadId }, false, post.postId)}>
                      {post.created ? 'Fio' : 'Post'} #{post.postId} · /{post.board}/
                    </button><span>{post.excerpt}{post.deleted ? ' · Excluído' : post.attachmentsDeleted ? ' · Anexos excluídos' : ''}</span>
                    <time>{new Date(post.date).toLocaleString('pt-BR')}</time>
                    {post.profileId && <small>Perfil de origem: {profiles.list?.profiles.find(profile => profile.id === post.profileId)?.name
                      ?? post.profileName ?? post.profileId}{profiles.list && !profiles.list.profiles.some(profile => profile.id === post.profileId)
                        ? ' · Excluído' : ''}</small>}
                  </article>)}
              </div>
              <ScrollButtons viewport={managerViewportRef} active={manager === 'history'} />
            </section>}

            {(manager === 'favorites' || manager === 'hidden') && <section className="manager" ref={managerViewportRef}>
              <header className="toolbar reader-header"><h1>{manager === 'favorites' ? 'Favoritos' : 'Conteúdo oculto'}</h1>
                <button className="ghost" onClick={() => setManager(undefined)}>Voltar ao leitor</button>
              </header>
              <div className="content">
                {manager === 'favorites' && <section className="hidden-board-list">
                  <h2>Boards fixadas</h2>
                  {resolvedBoards.pinned.length ? resolvedBoards.pinned.map(board => <article key={board.code} className="saved-item">
                    <button className="text-link" onClick={() => open({ board: board.code })}>/{board.code}/</button>
                    <span>{board.name}</span>
                    <button className="secondary" onClick={() => toggleBoardPin(board.code)}>Desafixar</button>
                  </article>) : <p className="muted">Nenhuma board fixada. Use Todas para fixar boards.</p>}
                  <h2>Fios e posts favoritos</h2>
                </section>}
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
                {!(manager === 'favorites' ? nonBoardFavorites : hidden).length && <p className="muted">Nenhum item salvo.</p>}
                {(manager === 'favorites' ? nonBoardFavorites : hidden).map(item => {
                  const thumbnail = item.details?.thumbnails.find(file => !mediaHidden.includes(file.key) &&
                    (!hideSpoilers || !file.spoiler))
                  return <article key={savedKey(item)} className="saved-item">
                    {manager === 'hidden' ? <>
                      {thumbnail && <Thumbnail spoiler={thumbnail.spoiler}>
                        <EventThumb url={thumbnail.url} animate={animateGif} />
                      </Thumbnail>}
                      <div className="hidden-item-details">
                        <strong>/{item.target.board}/ · {item.post === undefined || item.post === item.target.threadId ? 'Fio' : 'Resposta'} #{item.post ?? item.target.threadId}</strong>
                        <span>{display(item.details ? item.details.title || 'Sem título' : item.label)}</span>
                        {item.details?.excerpt && <span className="muted">{display(item.details.excerpt)}</span>}
                      </div>
                    </> : <>
                      <button className="text-link" onClick={() => open(item.target, false, item.post)}>
                        {labelFor(item.target)}{item.post !== undefined && ' · Post #' + item.post}
                      </button>
                      <span>{item.label}</span>
                    </>}
                    <button className="secondary" onClick={() => manager === 'favorites' ? favorite(item) : restore(item)}>
                      {manager === 'favorites' ? 'Remover favorito' : 'Restaurar'}
                    </button>
                  </article>
                })}
              </div>
              <ScrollButtons viewport={managerViewportRef} active={manager === 'favorites' || manager === 'hidden'} />
            </section>}

            {!manager && !shownActive && <div className="panel empty-reader-panel" ref={emptyReaderRef}>
              <header className="toolbar reader-header">
                <div className="context-title">
                  <h1>{effectiveCatalogBoard ? `/${effectiveCatalogBoard}/` : 'SapoDesk'}</h1>
                  {catalogBoardInfo?.name && <span className="context-description">{catalogBoardInfo.name}</span>}
                </div>
                {effectiveCatalogBoard && <div className="toolbar-actions">
                  <button type="button" className="secondary action" onClick={() => open({ board: effectiveCatalogBoard })}>Abrir /{effectiveCatalogBoard}/</button>
                  <button type="button" className="primary action" onClick={() => composer.activate({ board: effectiveCatalogBoard }, true, false)}>
                    <Icon name="plus" />Criar fio
                  </button>
                </div>}
              </header>
              <div className="content reader-content">
                {effectiveCatalogBoard && <ComposerPair
                  target={{ board: effectiveCatalogBoard }}
                  active={!manager && !shownActive}
                  viewport={emptyReaderRef}
                  openLibrary={() => library({ board: effectiveCatalogBoard })}
                  defaultOpen={false}
                />}
                <p className="muted reader-placeholder">
                  {effectiveCatalogBoard
                    ? `Selecione um fio no catálogo de /${effectiveCatalogBoard}/ ou abra o formulário acima para criar um novo fio.`
                    : 'Escolha uma board para começar a leitura.'}
                </p>
              </div>
              <ScrollButtons viewport={emptyReaderRef} active={!manager && !shownActive} />
            </div>}

            {ordered.map(tab => {
              const key = tabKey(tab)
              const isThread = tab.threadId !== undefined
              const isTabActive = !manager && shownActive === key
              if (tab.editor) return <EditorHost key={key} session={tab.editor} tabs={readers}
                active={isTabActive} targets={draftTargets} close={() => close(tab)}
                attached={(target, owner, keepEditor) => {
                  if (!keepEditor) setTabs(items => items.filter(item => tabKey(item) !== key))
                  if (owner) {
                    setManager(undefined)
                    setActive(owner)
                  } else open(target)
                  const sameForm = tab.editor?.via === 'composer' && tab.editor.owner === owner && owner === tabKey(target)
                  // O formulário do próprio fio já tem a posição, a seleção e a visualização escolhidas.
                  if (!sameForm) composer.activate(target, true, !!owner && owner !== tabKey(target))
                }} />
              if (tab.board === SAVED) return <ArchiveCenter key={key} archive={archive} active={isTabActive}
                online={online} hidden={hidden} mediaHidden={mediaHidden} animateGif={animateGif} removed={ids => {
                  const keep = (item: Tab) => !item.board.startsWith(LOCAL) || !ids.includes(item.board.slice(LOCAL.length))
                  setTabs(current => current.filter(keep))
                  setClosed(current => current.filter(keep))
                }} />
              if (tab.board.startsWith(LOCAL)) {
                if (!isTabActive) return null
                const archiveId = tab.board.slice(LOCAL.length)
                const item = archive.store.get(archiveId)
                return <ArchiveReader key={key} archive={archive} archiveId={archiveId} target={tab}
                  online={online} back={() => open({ board: SAVED })}
                  markRead={markRead[key]} position={positions.values[key]} jump={jumps[key]} consumeJump={consumeJump}
                  save={positions.save} flush={positions.flush} onUnread={onUnread}
                  toggleTree={viewport => preserveAnchor(viewport, () => setThreaded(value => !value))}
                  reader={{ hidden, favorites: nonBoardFavorites, hide, restore, favorite, own: ownInProfile, rainbow, threaded,
                    reveal: treeReveal[key] ?? 0, mediaHidden, setMedia, animateGif,
                    reuse: file => { if (item) void reuse(targetFor(item), file) },
                    save: composer.libraryConfigured ? file => { void saveMedia(file) } : undefined }} />
              }
              const mixed = tab.board === OVERBOARD
              const boardMode = modeFor(tab.board)
              const isTraditional = !isThread && boardMode === 'board'
              const pageNumber = isTraditional && !mixed ? Math.max(0, boardPages[tab.board] ?? 0) : undefined
              const positionKey = mixed ? `${key}:${boardMode}:${over.page}` : isTraditional ? `${key}:board:${pageNumber}` : key
              const entry = { target: { board: tab.board, threadId: tab.threadId }, label: tabTitle(tab) }
              const isFavorite = isThread
                ? nonBoardFavorites.some(item => savedKey(item) === savedKey(entry))
                : resolvedBoards.pinnedSet.has(tab.board)
              const threadData = !Array.isArray(snapshots[key]) ? snapshots[key] : undefined
              const watch = mixed || hiddenBoards.some(board => board.code === tab.board) ? undefined : bell(tab)
              const watchLabel = (watch?.enabled ? 'Parar de acompanhar ' : 'Acompanhar ') +
                (isThread ? 'novas respostas no fio' : 'novos fios na board')
              const pagination = mixed && !isTraditional && <OverboardPages {...over} />
              return <Panel key={mixed ? key + boardMode : positionKey} className={mixed ? 'overboard' : undefined} target={tab} active={isTabActive} loadInBackground={preload.includes(key)}
                markRead={markRead[key]} position={positions.values[positionKey]} positionKey={positionKey} boardPageNumber={pageNumber}
                snapshot={mixed ? (overboards.length ? over.shown : undefined) : snapshots[key]}
                loading={mixed ? over.busy : loading[key]} waitForContent={mixed && over.waiting}
                failure={mixed ? over.failed.join(', ') : errors[key]} load={load} observePage={observePage}
                revision={revisions[key]} errorRetry={errorRetry} jump={jumps[key]} consumeJump={consumeJump}
                save={positions.save} flush={positions.flush} onUnread={onUnread}>
                {({ data, boardPage: nativePage, replyBlocks, onAvailability, busy, error, resumeAt, unread: firstUnread, refresh, jumpUnread, viewport }) => {
                  const boardPage = mixed ? over.boardPage : nativePage
                  const quick = isTabActive && isTraditional && auxTarget?.threadId !== undefined
                    && (mixed ? overboards.includes(auxTarget.board) : auxTarget.board === tab.board)
                    ? auxTarget : undefined
                  const quickThread = quick && boardPage?.threads.find(entry => entry.thread.board === quick.board && entry.thread.id === quick.threadId)?.thread
                  const locked = 'Fio trancado.'
                  return <>
                  <header className="toolbar reader-header">
                    <div className="context-title">
                      {isThread && <>
                        <button type="button" className="catalog-return" title={`Voltar à board /${tab.board}/`}
                          aria-label={`Voltar à board /${tab.board}/`} onClick={() => open({ board: tab.board })}>
                          <Icon name="back" /><span>/{tab.board}/</span>
                        </button>
                        <span className="header-divider" aria-hidden="true" />
                      </>}
                      <h1>{mixed ? 'Overboard' : isThread
                        ? display(threadData?.op.subject || `Fio #${tab.threadId}`)
                        : `/${tab.board}/`}</h1>
                      {isThread && ((!Array.isArray(data) && data?.op.subject) || threadData?.op.subject) && (
                        <small className="thread-id-badge">#{tab.threadId}</small>
                      )}
                      {mixed && !!overboards.length && <Menu label="Editar boards" icon="filter" text={overboards.length + (overboards.length === 1 ? ' board' : ' boards')}
                        popupClass="overboard-selection">{close => <OverboardPicker boards={resolvedBoards.visible} selected={overboards}
                          apply={codes => { close(); chooseOverboards(codes) }} />}</Menu>}
                      {!mixed && !isThread && <span className="context-description">{registeredBoards.find(board => board.code === tab.board)?.name || (isTraditional ? 'Board' : 'Catálogo')}</span>}
                    </div>
                    {(!mixed || !!overboards.length) && <div className="toolbar-actions">
                      {!isThread && <div className="segmented board-view-switch" role="group" aria-label="Visualização da board">
                        <button type="button" aria-pressed={boardMode === 'board'} onClick={() => changeBoardMode(tab.board, 'board')}>Board</button>
                        <button type="button" aria-pressed={boardMode === 'catalog'} onClick={() => changeBoardMode(tab.board, 'catalog')}>Catálogo</button>
                      </div>}
                      {firstUnread !== undefined && <button className="icon-button" title="Próximo post não lido" aria-label="Próximo post não lido"
                        onClick={() => { revealTree(tab); requestAnimationFrame(jumpUnread) }}><Icon name="down" /><small>{postCounts[key] ?? 0}</small></button>}
                      {isThread && <label className="tree-checkbox" title="Alternar modo árvore de respostas">
                        <input type="checkbox" checked={threaded}
                          onChange={event => preserveAnchor(viewport.current, () => setThreaded(event.target.checked))} />
                        <span>Modo árvore</span>
                      </label>}
                      {isThread && <button className="icon-button" aria-label="Salvar fio"
                        title={archive.actions.savedThread(tab) ? 'Fio salvo · Atualizar arquivo' : 'Salvar fio'}
                        aria-pressed={archive.actions.savedThread(tab)} onClick={() => archive.actions.saveThread(tab)}>
                        <Icon name="archive" />
                      </button>}
                      {!mixed && <button className="icon-button toolbar-favorite" aria-pressed={isFavorite}
                        aria-label={isFavorite ? 'Remover favorito' : (isThread ? 'Favoritar fio' : 'Fixar board')}
                        title={isFavorite ? 'Remover favorito' : (isThread ? 'Favoritar fio' : 'Fixar board')}
                        onClick={() => favorite(entry)}><Icon name="bookmark" /></button>}
                      {watch && <button className="icon-button contextual-bell" aria-pressed={watch.enabled}
                        aria-label={watchLabel} title={watchLabel} onClick={watch.toggle}><Icon name="bell" /></button>}
                      <span className="refresh-pair">
                        {(!isTraditional || mixed) && isTabActive && <AutoUpdate target={tab} boards={mixed ? overboards : undefined} preference={isThread ? threadAuto : catalogAuto} updates={updates} />}
                        <button className="icon-button" title="Atualizar" aria-label="Atualizar" disabled={busy} onClick={refresh}><Icon name="refresh" /></button>
                      </span>
                      {mixed ? <OverboardCreate codes={overboards} create={startNewThread} /> :
                      <button className="primary action" disabled={threadData?.locked} onClick={() => composer.activate(tab)}>
                        {isThread ? 'Responder' : <><Icon name="plus" />Criar fio</>}
                      </button>}
                    </div>}
                  </header>
                  <div className="content reader-content">
                    {mixed && !overboards.length && <OverboardPicker boards={resolvedBoards.visible} selected={overboards} apply={chooseOverboards} />}
                    {mixed && !!over.failed.length && <p className="overboard-errors" role="status">
                      Indisponível agora · {over.failed.map(board => <span key={board} title={errors[tabKey({ board })]}>/{board}/ </span>)}
                    </p>}
                    {!mixed && (!data || Array.isArray(data)) && <ComposerPair target={tab} active={isTabActive} viewport={viewport} openLibrary={() => library(tab)} />}
                    {busy && !data && !boardPage && <p className="muted" role="status">Carregando…</p>}
                    {!mixed && error && <p className="feedback" role="alert">{error}</p>}
                    {pagination}
                    {(!isTraditional || mixed) && Array.isArray(data) && <Catalog mixed={mixed} controlsOnly={isTraditional} busy={busy}
                      mediaHidden={mediaHidden} unread={postCounts} data={data} tracker={tracker} active={isTabActive}
                      visited={mixed && isTabActive ? positions.values : undefined}
                      preferences={mixed ? over.preferences : preferences} setPreferences={mixed ? over.changePreferences : setPreferences}
                      search={mixed ? over.search : mainQueries[tab.board] ?? ''}
                      onSearch={mixed ? over.changeSearch : value => setMainQueries(previous => ({ ...previous, [tab.board]: value }))} pins={pins} pin={id => setPins(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])}
                      hidden={hidden} hide={hide} favorites={nonBoardFavorites} favorite={favorite} open={open} animateGif={animateGif} />}
                    {pagination}
                    {isTraditional && (!mixed || !!overboards.length) && boardPage && <BoardView tracker={tracker} active={isTabActive} data={boardPage} hidden={hidden} busy={busy} open={open}
                      onPage={mixed ? over.changePage : page => setBoardPages(previous => ({ ...previous, [tab.board]: page }))}
                      updates={updates} viewport={viewport} onAvailability={onAvailability}
                      renderThread={(thread, omittedNotice, fullThread, expanded) => {
                        const target = { board: thread.board, threadId: thread.id }
                        return <ThreadPosts thread={thread} boardView={expanded ? 'expanded' : 'compact'} boardThread={fullThread}
                          reply={() => composer.activate(target, true, true)} replyBlocked={replyBlocks[tabKey(target)]}
                          afterOp={omittedNotice} hidden={hidden} favorites={nonBoardFavorites}
                          hide={hide} restore={restore} favorite={favorite} follow={follow}
                          lookup={quote => {
                            if (!canPreview(quote)) return
                            const same = quote.board === thread.board && quote.threadId === thread.id
                            const local = same ? fullThread ?? thread : boardPage.threads.find(item =>
                              item.thread.board === quote.board && item.thread.id === quote.threadId)?.thread
                            const match = local?.id === quote.postId ? local.op : local?.replies.find(post => post.id === quote.postId)
                            if (match || (same && fullThread)) return match
                            return lookupPost(snapshots[tabKey(quote)] ? snapshots : previewCache, quote)
                          }}
                          preview={quote => {
                            if (!fullThread || tabKey(quote) !== tabKey(target)) preview(quote)
                          }} lookupThread={getPreviewThread}
                          viewport={viewport} quotePost={(post, selection) => composer.quote(target, post, selection, true)}
                          onDelete={setDeleting} rainbow={rainbow} threaded={false} reveal={0}
                          own={ownInProfile} mediaHidden={mediaHidden} setMedia={setMedia} animateGif={animateGif}
                          reuse={file => { void reuse(target, file) }}
                          save={composer.libraryConfigured ? file => { void saveMedia(file) } : undefined} />
                      }} />}
                    {data && !Array.isArray(data) && <ThreadPosts thread={data} unread={firstUnread} resumeAt={resumeAt} hidden={hidden} favorites={nonBoardFavorites}
                      hide={hide} restore={restore} favorite={favorite} follow={follow}
                      lookup={quote => canPreview(quote) ? lookupPost(snapshots[tabKey(quote)] ? snapshots : previewCache, quote) : undefined}
                      preview={preview} lookupThread={getPreviewThread} viewport={viewport} quotePost={(post, selection) => composer.quote(tab, post, selection)}
                      onDelete={setDeleting} rainbow={rainbow} threaded={threaded} reveal={treeReveal[key] ?? 0}
                      own={ownInProfile} mediaHidden={mediaHidden} setMedia={setMedia} animateGif={animateGif}
                      reuse={file => { void reuse(tab, file) }}
                      save={composer.libraryConfigured ? file => { void saveMedia(file) } : undefined}
                      busy={busy}
                      composerSlot={<ComposerPair target={tab} blocked={data.locked ? locked : undefined} active={isTabActive} viewport={viewport} openLibrary={() => library(tab)} />} />}
                  </div>
                  <ScrollButtons viewport={viewport} active={isTabActive} />
                  {quick && boardPage && <AuxiliaryComposer key={auxKey} target={quick} boardReply openLibrary={() => library(quick)}
                    blocked={!quickThread ? 'O fio não aparece mais nesta página. Confira sua disponibilidade.'
                      : quickThread.locked ? locked : replyBlocks[auxKey]} />}
                </>
                }}
              </Panel>
            })}
          </main>
        </div>
      </div>

      {showAuxFloating && <AuxiliaryComposer key={auxKey} target={auxTarget} openLibrary={() => library(auxTarget)} />}
      <ArchiveConfirmation archive={archive} />
      {deleting && <DeleteDialog target={deleting} dismiss={() => setDeleting(undefined)} confirmed={confirmedDeletion} />}

      {boardPickerAnchor && createPortal(
        <div className="board-picker-popover" role="dialog" aria-label="Seletor de boards" style={{
          left: Math.max(8, Math.min(boardPickerAnchor.rect.right + 6, window.innerWidth - 358)),
          top: Math.max(8, Math.min(boardPickerAnchor.rect.top, window.innerHeight - 240)),
          maxHeight: Math.max(160, Math.min(540, window.innerHeight - Math.max(8, Math.min(boardPickerAnchor.rect.top, window.innerHeight - 240)) - 8)),
        }}>
          <div className="board-picker-head">
            <strong>Boards</strong>
            <button type="button" className="icon-button" title="Atualizar lista de boards" aria-label="Atualizar lista de boards"
              disabled={discovering} onClick={() => void discover()}><Icon name="refresh" /></button>
            <button type="button" className="icon-button" title="Fechar seletor" aria-label="Fechar seletor"
              onClick={closeBoardPicker}><Icon name="close" /></button>
          </div>
          <form onSubmit={submitBoardPicker} className="board-search">
            <Icon name="search" />
            <input autoFocus aria-label="Buscar board ou digitar código" value={boardPickerQuery} maxLength={80}
              placeholder="Buscar ou digitar /board/" onChange={event => {
                pickerRegistration.current++
                setBoardPickerError('')
                setBoardPickerQuery(event.target.value)
              }} />
          </form>
          {discovery?.source === 'historical' && <p className="navigation-note" title={discovery.warning}>Lista histórica de fallback</p>}
          {boardPickerError && <p className="inline-warning" role="alert">{boardPickerError}</p>}
          <div className="board-picker-list">
            {manualCode && <button type="button" className="board-picker-add" disabled={validatingBoard}
              onClick={() => void submitBoardPicker()}>
              <Icon name="plus" /> {validatingBoard ? 'Verificando board…' : 'Adicionar /' + manualCode + '/'}
            </button>}
            {exactHiddenBoard && <p className="navigation-note">/{exactHiddenBoard.code}/ está oculta.{' '}
              <button className="text-link" onClick={() => restoreBoard(exactHiddenBoard.code)}>Restaurar</button>
            </p>}
            {[{ title: 'Fixadas', boards: pickerPinned }, { title: 'Demais boards', boards: pickerOthers }]
              .filter(group => group.boards.length).map(group => <section key={group.title} aria-label={group.title}>
              <h3 className="board-picker-group">{group.title}</h3>
              {group.boards.map(board => {
              const pinned = resolvedBoards.pinnedSet.has(board.code)
              return <div className="board-picker-row" key={board.code}>
                <button type="button" className="board-picker-select"
                  aria-current={(boardPickerAnchor.source === 'catalog' ? effectiveCatalogBoard : activeTab?.board) === board.code ? 'true' : undefined}
                  onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
                  onAuxClick={event => {
                    if (event.button === 1 && boardPickerAnchor.source === 'rail') {
                      event.preventDefault(); openPickedBoard(board.code, 'rail', true)
                    }
                  }}
                  onClick={event => openPickedBoard(board.code, boardPickerAnchor.source, event.ctrlKey || event.metaKey)}>
                  <strong>/{board.code}/</strong>
                  <span>{board.name}</span>
                </button>
                <button type="button" className="icon-button" aria-pressed={pinned}
                  title={pinned ? 'Desafixar da barra' : 'Fixar na barra'}
                  aria-label={(pinned ? 'Desafixar ' : 'Fixar ') + '/' + board.code + '/'}
                  onClick={() => toggleBoardPin(board.code)}>
                  <Icon name={pinned ? 'pin' : 'pin-outline'} />
                </button>
                <Menu label={`Ações de /${board.code}/`}>{close => <>
                  <MenuAction icon="hidden" onClick={() => { close(); hideBoard(board) }}>Ocultar board</MenuAction>
                  {manualBoards.some(item => item.code === board.code) && <MenuAction icon="close"
                    onClick={() => { close(); removeManualBoard(board.code) }}>Remover registro manual</MenuAction>}
                </>}</Menu>
              </div>
            })}</section>)}
            {!pickerPinned.length && !pickerOthers.length && !manualCode && !exactHiddenBoard
              && <p className="navigation-note">Nenhuma board encontrada.</p>}
          </div>
        </div>,
        document.body,
      )}

      {railMenu && createPortal(
        <div className="action-menu context-popup" role="menu" aria-label={`Ações de /${railMenu.board.code}/`}
          style={{
            left: Math.max(8, Math.min(railMenu.x, window.innerWidth - 210)),
            top: Math.max(8, Math.min(railMenu.y, window.innerHeight - 150)),
          }}>
          <MenuAction icon="pin" onClick={() => { toggleBoardPin(railMenu.board.code); setRailMenu(undefined) }}>Desafixar board</MenuAction>
          <MenuAction icon="plus" onClick={() => { startNewThread(railMenu.board.code); setRailMenu(undefined) }}>
            Novo fio em /{railMenu.board.code}/
          </MenuAction>
          <MenuAction icon="hidden" onClick={() => { hideBoard(railMenu.board); setRailMenu(undefined) }}>Ocultar board</MenuAction>
          {manualBoards.some(board => board.code === railMenu.board.code) && <MenuAction icon="close"
            onClick={() => removeManualBoard(railMenu.board.code)}>Remover registro manual</MenuAction>}
        </div>,
        document.body,
      )}

      {tabMenu && createPortal(
        <div className="action-menu context-popup" role="menu" aria-label={`Ações da aba ${labelFor(tabMenu.tab)}`}
          style={{
            left: Math.max(8, Math.min(tabMenu.x, window.innerWidth - 220)),
            top: Math.max(8, Math.min(tabMenu.y, window.innerHeight - 302)),
          }}>
          <MenuAction icon={tabMenu.tab.pinned ? 'pin-outline' : 'pin'} onClick={() => {
            setTabs(items => items.map(item => tabKey(item) === tabMenu.key ? { ...item, pinned: !item.pinned } : item))
            setTabMenu(undefined)
          }}>{tabMenu.tab.pinned ? 'Desafixar aba' : 'Fixar aba'}</MenuAction>
          {isCatalogTab(tabMenu.tab) && <MenuAction onClick={() => {
            const boards = tabMenu.tab.board === OVERBOARD ? overboards : [tabMenu.tab.board]
            for (const board of boards) tracker.markAll(board)
            setTabMenu(undefined)
          }}>Marcar todos como vistos</MenuAction>}
          {tabMenu.tab.threadId && <MenuAction icon="archive" onClick={() => {
            archive.actions.saveThread(tabMenu.tab)
            setTabMenu(undefined)
          }}>Salvar fio</MenuAction>}
          {tabMenu.tab.threadId && !!postCounts[tabMenu.key] && <MenuAction onClick={() => {
            setMarkRead(values => ({ ...values, [tabMenu.key]: (values[tabMenu.key] ?? 0) + 1 }))
            setTabMenu(undefined)
          }}>Marcar fio como lido</MenuAction>}
          <MenuAction onClick={() => { batchCloseTabs(tabMenu.key, 'others'); setTabMenu(undefined) }}>Fechar outras abas</MenuAction>
          <MenuAction onClick={() => { batchCloseTabs(tabMenu.key, 'right'); setTabMenu(undefined) }}>Fechar abas à direita</MenuAction>
          <MenuAction onClick={() => { batchCloseTabs(tabMenu.key, 'read'); setTabMenu(undefined) }}>Fechar abas lidas</MenuAction>
          <MenuAction onClick={() => { batchCloseTabs(tabMenu.key, 'unpinned'); setTabMenu(undefined) }}>Fechar não fixadas</MenuAction>
          <MenuAction icon="close" danger onClick={() => { close(tabMenu.tab); setTabMenu(undefined) }}>Fechar aba</MenuAction>
        </div>,
        document.body,
      )}
    </div>
  </ComposerContext.Provider></MediaRecoveryContext.Provider></DownloadFeedbackContext.Provider></AutomaticCovers.Provider></HideSpoilersContext.Provider></HideImagesContext.Provider></ReadingText.Provider></ArchiveContext.Provider>
}
