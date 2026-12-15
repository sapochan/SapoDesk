export interface MediaEmbed {
  provider: 'youtube' | 'vocaroo'
  id: string
}

export function parseEmbed(value: string, playerUrl = false): MediaEmbed | undefined {
  if (value.length > 512) return
  try {
    const url = new URL(value.trim().replace(/^\/\//, 'https://'))
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname)) {
      const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
        : url.pathname === '/watch' ? url.searchParams.get('v')
        : playerUrl ? /^\/embed\/([^/]+)$/.exec(url.pathname)?.[1] : undefined
      if (id && /^[\w-]{11}$/.test(id)) return { provider: 'youtube', id }
    }
    if (['vocaroo.com', 'www.vocaroo.com', 'voca.ro'].includes(url.hostname)) {
      const id = (playerUrl ? /^\/(?:embed\/)?([a-z0-9]{2,12})$/i : /^\/([a-z0-9]{2,12})$/i).exec(url.pathname)?.[1]
      if (id) return { provider: 'vocaroo', id }
    }
  } catch { /* Link inválido. */ }
}

export function embedLink(embed: MediaEmbed): string {
  return embed.provider === 'youtube' ? 'https://www.youtube.com/watch?v=' + embed.id : 'https://voca.ro/' + embed.id
}

export function embedPlayer(embed: MediaEmbed): string {
  return embed.provider === 'youtube' ? 'https://www.youtube.com/embed/' + embed.id + '?autoplay=0'
    : 'https://vocaroo.com/embed/' + embed.id
}
