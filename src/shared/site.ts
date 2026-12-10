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

export function boardPath(board: string): string {
  return '/' + encodeURIComponent(boardCode(board))
}

export function officialPage(board: unknown, threadId: unknown): string {
  if (board === undefined) {
    if (threadId !== undefined) throw new Error('Informe a board do fio.')
    return ROOT
  }
  const path = boardPath(boardCode(board)) + '/'
  return new URL(threadId === undefined ? path : path + 'res/' + postNumber(threadId) + '.html', ROOT).href
}
