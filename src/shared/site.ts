export const ROOT = 'https://1500chan.org/'
export const PARTITION = 'persist:1500chan'

export function boardCode(value: unknown): string {
  if (typeof value !== 'string' || !/^[\p{L}\p{M}\p{N}_$-]{1,40}$/u.test(value)) {
    throw new Error('Código de board inválido.')
  }
  return value
}

export function postNumber(value: unknown): number {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Número de post inválido.')
  }
  return id
}

export function siteUrl(value: string, base = ROOT): URL {
  const url = new URL(value, base)
  if (url.protocol !== 'https:' || !['1500chan.org', 'www.1500chan.org'].includes(url.host)
      || url.username || url.password) {
    throw new Error('Endereço fora do site oficial.')
  }
  return url
}

// O site usa nomes numéricos e diferencia a extensão .PNG de .png.
export const estadobolaPath = /^\/static\/bolas\/[0-9]{1,4}\.png$/i

export function boardPath(board: string): string {
  return '/' + encodeURIComponent(boardCode(board))
}

export const maxBoardPage = 999

export function boardPageIndex(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maxBoardPage) {
    throw new Error('Página inválida.')
  }
  return value
}

export function officialPage(board?: unknown, threadId?: unknown, view?: unknown): string {
  if (board === undefined) {
    if (threadId !== undefined) throw new Error('Informe a board do fio.')
    return ROOT
  }
  const path = boardPath(boardCode(board)) + '/'
  if (threadId !== undefined) return new URL(path + 'res/' + postNumber(threadId) + '.html', ROOT).href
  if (view === 'catalog') return new URL(path + 'catalog.html', ROOT).href
  const page = view === undefined ? 0 : boardPageIndex(view)
  return new URL(page === 0 ? path : path + (page + 1) + '.html', ROOT).href
}
