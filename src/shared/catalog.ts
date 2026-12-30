import type { Board, BoardPage, ThreadSummary } from './domain'
import { navTabKey as tabKey } from './navigation'
import type { Snapshot, Target } from './updates'

export const OVERBOARD = '@overboard'
export type Sort = 'activity' | 'created' | 'replies' | 'attachments'

export function selectedBoards(visible: Board[], selection: string[]) {
  const enabled = new Set(Array.isArray(selection) ? selection : [])
  return visible.map(board => board.code).filter(code => enabled.has(code))
}

export const summaryKey = (item: ThreadSummary) => tabKey({ board: item.board, threadId: item.id })

// Os catálogos individuais já têm IDs únicos por board. Manter as mesmas
// referências permite reaproveitar os cartões em atualizações parciais.
export function mergedCatalog(boards: string[], snapshots: Record<string, Snapshot>) {
  return boards.flatMap(board => {
    const data = snapshots[tabKey({ board })]
    return Array.isArray(data) ? data.filter(item => item.board === board) : []
  })
}

export function catalogItems(items: ThreadSummary[], query: string, sort: Sort,
  hidden: { target: Target; post?: number }[], pins: string[], mixed = false) {
  const suppressed = new Set(hidden.filter(item => item.post === undefined).map(item => tabKey(item.target)))
  const pinned = new Set(pins)
  const match = query.trim().toLocaleLowerCase('pt-BR')
  // Sem last_modified, preserve a ordem de bump recebida na board individual.
  const nativeOrder = !mixed && sort === 'activity' && items.some(item => item.activity === null)
  const score = (item: ThreadSummary) => {
    if (nativeOrder) return 0
    if (sort === 'replies') return item.replies ?? 0
    if (sort === 'attachments') return item.attachmentCount
    if (sort === 'created') return item.op.timestamp ?? 0
    return item.activity ?? item.recentReplies?.at(-1)?.timestamp ?? item.op.timestamp ?? 0
  }
  return items.filter(item => !suppressed.has(summaryKey(item))
    && (!match || [mixed ? '/' + item.board + '/' : '', item.id, item.op.author, item.op.subject, item.op.comment.map(part => part.text).join('')]
      .join(' ').toLocaleLowerCase('pt-BR').includes(match)))
    .sort((a, b) => Number(pinned.has(summaryKey(b))) - Number(pinned.has(summaryKey(a))) || score(b) - score(a)
      || (mixed ? a.board.localeCompare(b.board, 'pt-BR') || b.id - a.id : sort === 'activity' ? 0 : b.id - a.id))
}

const previews = new WeakMap<ThreadSummary, BoardPage['threads'][number]>()
export function mixedBoardPage(items: ThreadSummary[], page: number, hasNext: boolean): BoardPage {
  return { board: OVERBOARD, page, hasNext, threads: items.map(item => {
    let preview = previews.get(item)
    if (!preview) {
      const { board, id, op, locked, recentReplies = [] } = item
      preview = { boardPage: item.boardPage, thread: { board, id, op, locked, replies: recentReplies }, totalReplies: item.replies }
      previews.set(item, preview)
    }
    return preview
  }) }
}
