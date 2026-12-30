import type { Board, Thread } from './domain'

export interface BoardPinState {
  order: string[]
  unpinned: string[]
}

export interface NavTab {
  board: string
  threadId?: number
  pinned?: boolean
}

export type BatchTabCloseMode = 'others' | 'right' | 'read' | 'unpinned'

export const navTabKey = ({ board, threadId }: { board: string; threadId?: number }) => board + ':' + (threadId ?? '')

export function resolveBoards(
  discovered: Board[],
  hidden: Board[],
  pinState: BoardPinState,
  legacyFavoriteBoards: string[] = [],
): { visible: Board[]; pinned: Board[]; unpinned: Board[]; pinnedSet: Set<string> } {
  const hiddenCodes = new Set(hidden.map(board => board.code))
  const unpinnedSet = new Set(pinState.unpinned)
  const visible = discovered.filter(board => !hiddenCodes.has(board.code))
  const visibleByCode = new Map(visible.map(board => [board.code, board]))

  const orderedCodes: string[] = []
  const seen = new Set<string>()
  const initial = ['b', 'pc', 'c']
  for (const code of [...pinState.order, ...legacyFavoriteBoards, ...initial]) {
    if (!seen.has(code) && visibleByCode.has(code) && !unpinnedSet.has(code)) {
      seen.add(code)
      orderedCodes.push(code)
    }
  }

  const pinned = orderedCodes.map(code => visibleByCode.get(code)!)
  const pinnedSet = new Set(orderedCodes)
  const unpinned = visible.filter(board => !pinnedSet.has(board.code))
  return { visible, pinned, unpinned, pinnedSet }
}

export function pinBoard(pinState: BoardPinState, code: string): BoardPinState {
  return {
    order: pinState.order.includes(code) ? pinState.order : [...pinState.order, code],
    unpinned: pinState.unpinned.filter(item => item !== code),
  }
}

export function unpinBoard(pinState: BoardPinState, code: string): BoardPinState {
  return {
    order: pinState.order.filter(item => item !== code),
    unpinned: pinState.unpinned.includes(code) ? pinState.unpinned : [...pinState.unpinned, code],
  }
}

export function reorderPinnedBoards(
  currentPinned: Board[],
  pinState: BoardPinState,
  fromCode: string,
  toCode: string,
): BoardPinState {
  if (fromCode === toCode) return pinState
  const codes = currentPinned.map(board => board.code)
  const from = codes.indexOf(fromCode)
  const to = codes.indexOf(toCode)
  if (from < 0 || to < 0) return pinState
  const next = [...codes]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  const preservedTail = pinState.order.filter(code => !next.includes(code) && !pinState.unpinned.includes(code))
  return {
    order: [...next, ...preservedTail],
    unpinned: pinState.unpinned,
  }
}

export function filterBoards(boards: Board[], query: string): Board[] {
  const clean = query.trim().replace(/^\/|\/$/g, '').toLocaleLowerCase('pt-BR')
  if (!clean) return boards
  return boards.filter(board => board.code.toLocaleLowerCase('pt-BR').includes(clean)
    || board.name.toLocaleLowerCase('pt-BR').includes(clean))
}

export function threadStatistics(thread: Thread): { replies: number; media: number; uniqueIds: number; label: string } {
  const posts = [thread.op, ...thread.replies]
  const replies = thread.replies.length
  const media = posts.reduce((total, post) => total + post.attachments.length, 0)
  const ids = new Set<string>()
  for (const post of posts) {
    if (post.authorId) ids.add(post.authorId)
  }
  const uniqueIds = ids.size
  const parts = [
    `${replies} ${replies === 1 ? 'resposta' : 'respostas'}`,
    `${media} ${media === 1 ? 'mídia' : 'mídias'}`,
  ]
  if (uniqueIds > 0) parts.push(`${uniqueIds} ${uniqueIds === 1 ? 'ID' : 'IDs'}`)
  return { replies, media, uniqueIds, label: parts.join(' · ') }
}

export function closeTabsBatch<T extends NavTab>(
  orderedTabs: T[],
  referenceKey: string,
  mode: BatchTabCloseMode,
  unreadByKey: Record<string, number>,
): { remaining: T[]; closed: T[] } {
  const referenceIndex = orderedTabs.findIndex(tab => navTabKey(tab) === referenceKey)
  const remaining: T[] = []
  const closed: T[] = []
  orderedTabs.forEach((tab, index) => {
    const key = navTabKey(tab)
    let shouldClose = false
    if (!tab.pinned) {
      if (mode === 'unpinned') shouldClose = true
      else if (mode === 'others') shouldClose = key !== referenceKey
      else if (mode === 'right') shouldClose = referenceIndex >= 0 && index > referenceIndex
      else if (mode === 'read') shouldClose = !('editor' in tab) && !(unreadByKey[key] > 0)
    }
    if (shouldClose) closed.push(tab)
    else remaining.push(tab)
  })
  return { remaining, closed }
}

export function officialTargetForView(
  manager: string | undefined,
  activeTab: { board: string; threadId?: number } | undefined,
  catalogBoard: string | undefined,
): { board?: string; threadId?: number } | null {
  if (manager !== undefined) return null
  if (activeTab) return { board: activeTab.board, threadId: activeTab.threadId }
  if (catalogBoard) return { board: catalogBoard }
  return {}
}

export function shouldShowFloatingComposer(options: {
  active: boolean
  embeddedVisible: boolean
  hasContent: boolean
  dismissed: boolean
  explicitEmpty: boolean
}): boolean {
  if (!options.active || options.embeddedVisible) return false
  if (options.hasContent) return !options.dismissed
  return options.explicitEmpty && !options.dismissed
}
