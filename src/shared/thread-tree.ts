import type { Post, Thread } from './domain'

export function repeatedNumber(id: number): boolean {
  return /(\d)\1+$/.test(String(id))
}

export function replyBacklinks(thread: Thread) {
  const links = new Map<number, number[]>()
  for (const post of [thread.op, ...thread.replies]) {
    for (const { quote } of post.comment) {
      if (!quote || quote.board !== thread.board || quote.threadId !== thread.id) continue
      const ids = links.get(quote.postId)
      if (!ids) links.set(quote.postId, [post.id])
      // Cada post é visitado uma vez, mesmo se contiver várias citações iguais.
      else if (ids.at(-1) !== post.id) ids.push(post.id)
    }
  }
  return links
}

export function replyTree(thread: Thread) {
  const posts = [thread.op, ...thread.replies]
  const existing = new Set(posts.map(post => post.id))
  const children = new Map<number, Post[]>()
  const parent = new Map<number, number>()
  const roots: Post[] = []
  for (const post of posts) {
    let chosen = 0
    for (const part of post.comment) {
      const quote = part.quote
      if (quote && quote.board === thread.board && quote.threadId === thread.id
          && quote.postId < post.id && quote.postId > chosen && existing.has(quote.postId)) chosen = quote.postId
    }
    if (!chosen || post.id === thread.op.id) roots.push(post)
    else {
      parent.set(post.id, chosen)
      const group = children.get(chosen) ?? []
      group.push(post)
      children.set(chosen, group)
    }
  }
  const counts = new Map<number, number>()
  for (const id of [...existing].sort((a, b) => b - a)) {
    const ancestor = parent.get(id)
    if (ancestor !== undefined) counts.set(ancestor, (counts.get(ancestor) ?? 0) + 1 + (counts.get(id) ?? 0))
  }
  return { roots, children, parent, counts }
}

export function visibleReplies(thread: Thread, collapsed: ReadonlySet<number>, isolated?: number) {
  const tree = replyTree(thread)
  const allowed = new Set<number>()
  if (isolated !== undefined) {
    for (let id: number | undefined = isolated; id !== undefined; id = tree.parent.get(id)) allowed.add(id)
    const queue = [isolated]
    while (queue.length) {
      const id = queue.pop()!
      for (const post of tree.children.get(id) ?? []) {
        allowed.add(post.id)
        queue.push(post.id)
      }
    }
  }
  const rows: { post: Post; depth: number; descendants: number }[] = []
  const queue = tree.roots.slice().reverse().map(post => ({ post, depth: 0 }))
  while (queue.length) {
    const row = queue.pop()!
    const id = row.post.id
    if (isolated !== undefined && !allowed.has(id)) continue
    rows.push({ ...row, descendants: tree.counts.get(id) ?? 0 })
    if (collapsed.has(id)) continue
    const children = tree.children.get(id) ?? []
    for (let i = children.length - 1; i >= 0; i--) queue.push({
      post: children[i], depth: row.depth + (id === thread.op.id ? 0 : 1),
    })
  }
  return { rows, tree }
}
