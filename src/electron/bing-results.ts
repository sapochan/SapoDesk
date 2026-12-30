import type { WebContents } from 'electron'
import type { ImageResult, PageResults } from '../shared/internet'
import { fetchImage, imageName, imageSource, webUrl } from './image-source'
import { extension, mimeByExtension } from '../shared/composer'

type Link = { href: string; title: string; text: string; source?: string; thumb: string }

function resultsPage(value: string) {
  const url = webUrl(value)
  return url?.protocol === 'https:' && /^(www\.)?bing\.com$/.test(url.hostname) && url.pathname === '/images/search'
}

export const bingThumb = (url: URL) => url.protocol === 'https:' &&
  /^(th\.bing\.com|tse[0-9]*\.mm\.bing\.net)$/.test(url.hostname) &&
  /^\/th(?:\/|$)/i.test(url.pathname) && !/imgraw/i.test(url.search)

export function bingResult(link: Link): ImageResult | undefined {
  if (!resultsPage(link.href)) return
  const params = new URL(link.href).searchParams
  const original = webUrl(imageSource('', link.href).original)
  const source = webUrl(link.source) ?? webUrl(params.get('rurl'))
  const src = webUrl(link.thumb)
  const thumb = src && bingThumb(src) ? src.href : /^data:image\/(png|webp|jpeg|gif|avif);base64,[a-z0-9+/=]+$/i.test(link.thumb)
    && link.thumb.length <= 256 * 1024 ? link.thumb : ''
  const format = original && extension(original.pathname)
  const dimension = (key: string) => {
    const value = Number(params.get(key))
    return Number.isInteger(value) && value > 0 && value < 100000 ? value : undefined
  }
  return {
    page: link.href, original: original?.href, origin: source?.href, thumb,
    title: link.title.slice(0, 200), width: dimension('expw'), height: dimension('exph'),
    format: format && /^(gif|jpe?g|webp|avif|bmp|png)$/.test(format) ? format : undefined,
    animated: format === 'gif' || /\b(GIF|animated|animad[ao])\b/i.test(link.text),
    size: link.text.match(/\b\d+(?:[.,]\d+)?\s*[km]i?b\b/i)?.[0],
  }
}

// Modo de leitura local de uma página aberta pelo usuário. Só links de imagens
// já renderizadas. Sem consultar scripts, serviços internos ou páginas seguintes.
function visibleLinks(scroll = false): Link[] | null {
  if (location.protocol !== 'https:' || !/^(www\.)?bing\.com$/.test(location.hostname) || location.pathname !== '/images/search') return null
  const visible = (element: Element) => {
    const r = element.getBoundingClientRect()
    return r.width && r.height && r.top < innerHeight && r.bottom > 0 && element.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})
  }
  for (const el of document.querySelectorAll('dialog[open],[role=dialog],[aria-modal=true],iframe[src*="captcha"],[id*=consent i],[id*=cookie i]')) {
    if (visible(el) && (el.matches('dialog,[role=dialog],iframe,[aria-modal=true]') || el.querySelector('button,[role=button]'))) return null
  }
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button,[role=button]'))
  if (buttons.some(b => /^(reject( all)?|recusar( tudo)?|rejeitar( tudo)?)$/i.test(b.innerText.trim()) && visible(b))) return null
  if (scroll) {
    window.scrollBy(0, Math.round(innerHeight * .82))
    return []
  }
  const items: Link[] = []
  for (const img of Array.from(document.images).slice(0, 500)) {
    const a = img.closest('a[href]') as HTMLAnchorElement | null
    if (!a || !visible(img)) continue
    const r = img.getBoundingClientRect()
    if (r.width < 60 || r.height < 45 || r.right < 0 || r.left > innerWidth || a.href.length > 16384) continue
    if (!/[?&](mediaurl|murl|view=detail)/i.test(a.href)) continue
    const group = a.closest<HTMLElement>('li,article') ?? a.parentElement
    const source = group?.querySelector<HTMLAnchorElement>('a[href^=http]:not([href*="bing.com/"])')
    const x = Math.max(0, Math.round(r.left)), y = Math.max(0, Math.round(r.top))
    const width = Math.min(innerWidth, Math.round(r.right)) - x
    const height = Math.min(innerHeight, Math.round(r.bottom)) - y
    if (width < 48 || height < 36) continue
    items.push({ href: a.href, source: source?.href.slice(0, 16385), title: (a.title || img.title || img.alt).slice(0, 200),
      text: group?.innerText.slice(0, 350) ?? '', thumb: (img.currentSrc || img.src).length <= 256 * 1024 ? img.currentSrc || img.src : '' })
    if (items.length >= 30) break
  }
  return items
}

export async function readBing(web: WebContents, query: string, more: boolean): Promise<PageResults> {
  const current = () => !web.isDestroyed() && resultsPage(web.getURL()) &&
    new URL(web.getURL()).searchParams.get('q')?.trim().toLowerCase() === query.trim().toLowerCase()
  if (!current()) return {items: [], message: 'A página mudou. Confira a pesquisa no navegador.'}
  const read = (scroll: boolean): Promise<Link[] | null> => web.executeJavaScriptInIsolatedWorld(1001,
    [{ code: '(' + String(visibleLinks) + ')(' + scroll + ')' }])
  if (more && !await read(true)) return {items: [], message: 'Confira a solicitação do Bing.'}
  await new Promise(resolve => setTimeout(resolve, more ? 650 : 380))
  if (!current()) return {items: []}
  const links = await read(false)
  if (!links) return { items: [], message: 'Confira a solicitação do Bing.' }
  const items: ImageResult[] = []
  for (const link of links) {
    const item = bingResult(link)
    if (item?.thumb) items.push(item)
  }
  return { items }
}

// Só os endereços de miniatura da página ativa. A interface recebe uma
// referência local opaca. Cada salto passa pelos limites e pela validação DNS.
export class BingThumbnails {
  private job = new AbortController()
  private links = new Map<string,string>()
  private cache = new Map<string,Promise<Response>>()
  private next = 0
  constructor(private id:string) {}
  add(url:string) {
    const key = 'chan-file://import/thumb/'+this.id+'/'+this.next++
    if (this.links.size>=150) this.links.delete(this.links.keys().next().value!)
    this.links.set(key,url)
    return key
  }
  close() {
    this.job.abort()
    this.cache.clear()
    this.links.clear()
  }
  async get(key:string) {
    const url = this.links.get(key)
    if (!url) return new Response(null,{status:404})
    let response = this.cache.get(url)
    if (!response) {
      if (this.cache.size>=48) this.cache.delete(this.cache.keys().next().value!)
      response = this.load(url).catch(()=>new Response(null,{status:404}))
      this.cache.set(url,response)
    }
    return (await response).clone()
  }
  private async load(url:string) {
    const signal = AbortSignal.any([this.job.signal,AbortSignal.timeout(8000)])
    const {bytes,name} = await fetchImage(url,signal,()=>{},undefined,bingThumb)
    const mime = mimeByExtension[extension(imageName(name,bytes))]
    return new Response(new Uint8Array(bytes),{headers:{
      'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'
    }})
  }
}
