import { editMedia } from './open-editor'
import { christmas, christmasParts } from '../shared/christmas'
import { Thumbnail, useThumbnail } from './Thumbnail'
import { YoutubeCover } from './YoutubeCover'
import { ArchiveContext } from './ArchiveContext'
import './archive-reading.css'
import { attachmentKey, embedKey } from '../shared/notifications'
import { createContext, memo, use, useMemo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { authorIdColors } from '../shared/author-id'
import { embedLink, embedPlayer, type MediaEmbed } from '../shared/embed'
import type { DeletionTarget, PersonalPost } from '../shared/composer'
import type { Attachment, Post, Quote, Thread } from '../shared/domain'
import { threadStatistics } from '../shared/navigation'
import { repeatedNumber, replyBacklinks, visibleReplies } from '../shared/thread-tree'
import { durationLabel, formatBytes } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { DownloadFeedbackContext, ReadingText, HideSpoilersContext, MediaRecoveryContext, postElementId, savedKey, withHiddenDetails, tabKey, type Saved, type Target } from './state'

const dates = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })

function timeAgo(timestamp: number, now: number) {
  const minutes = (timestamp - now) / 60000
  if (Math.abs(minutes) < 1) return 'agora'
  if (Math.abs(minutes) < 60) return relative.format(Math.trunc(minutes), 'minute')
  if (Math.abs(minutes) < 1440) return relative.format(Math.trunc(minutes / 60), 'hour')
  if (Math.abs(minutes) < 43200) return relative.format(Math.trunc(minutes / 1440), 'day')
  if (Math.abs(minutes) < 525600) return relative.format(Math.trunc(minutes / 43200), 'month')
  return relative.format(Math.trunc(minutes / 525600), 'year')
}

// Compartilhar apenas o quadro reduzido. Blobs em memória, nunca URLs
// revogadas ou originais. Uma falha não impede a próxima tentativa.
const gifFrames = new Map<string, Blob>()
let frameBytes = 0
const pendingFrames = new Map<string, { users: number; controller: AbortController; result: Promise<Blob> }>()

async function firstFrame(url: string, limit: number, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error()
  const bitmap = await createImageBitmap(await response.blob())
  try {
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
    signal.throwIfAborted()
    if (!blob) throw new Error()
    return blob
  } finally { bitmap.close() }
}

function acquireFrame(url: string, limit: number) {
  const key = limit + ':' + url
  const cached = gifFrames.get(key)
  if (cached) {
    gifFrames.delete(key)
    gifFrames.set(key, cached)
    return { result: Promise.resolve(cached), release() {} }
  }
  let task = pendingFrames.get(key)
  if (!task) {
    const controller = new AbortController()
    const result = firstFrame(url, limit, controller.signal).then(blob => {
      controller.signal.throwIfAborted()
      gifFrames.set(key, blob)
      frameBytes += blob.size
      while (gifFrames.size > 64 || frameBytes > 8 * 1024 * 1024) {
        const oldest = gifFrames.keys().next().value!
        frameBytes -= gifFrames.get(oldest)!.size
        gifFrames.delete(oldest)
      }
      return blob
    }).finally(() => {
      if (pendingFrames.get(key)?.controller === controller) pendingFrames.delete(key)
    })
    task = { controller, result, users: 0 }
    pendingFrames.set(key, task)
  }
  task.users++
  return { result: task.result, release() {
    if (--task.users === 0 && pendingFrames.get(key) === task) {
      pendingFrames.delete(key)
      task.controller.abort()
    }
  } }
}

export function StaticGif({ url, name, onError, limit = 180 }: { url: string; name: string; onError: () => void; limit?: number }) {
  const [frame, setFrame] = useState('')
  const [visible, setVisible] = useState(false)
  const place = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = place.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect() } })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    const task = acquireFrame(url, limit)
    let disposed = false
    let objectUrl = ''
    void task.result.then(blob => {
      if (disposed) return
      objectUrl = URL.createObjectURL(blob)
      setFrame(objectUrl)
    }).catch(() => { if (!disposed) onError() })
    return () => {
      disposed = true
      task.release()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, visible, limit])
  return frame ? <img src={frame} alt={name} /> : <span ref={place}>GIF · animação pausada</span>
}

const videoAudioKey = 'chan.v2.video-audio'

function restoreVideoAudio(video: HTMLVideoElement) {
  try {
    const saved = JSON.parse(localStorage.getItem(videoAudioKey) ?? 'null')
    if (typeof saved?.volume === 'number' && saved.volume >= 0 && saved.volume <= 1) video.volume = saved.volume
    if (typeof saved?.muted === 'boolean') video.muted = saved.muted
  } catch { /* Manter os padrões do player se a preferência não estiver disponível. */ }
}

function rememberVideoAudio({ volume, muted }: HTMLVideoElement) {
  try { localStorage.setItem(videoAudioKey, JSON.stringify({ volume, muted })) } catch { /* Armazenamento opcional. */ }
}

const Media = memo(function Media({ file, viewport, animateGif, hide, reuse, save, compact }: {
  file: Attachment; viewport: RefObject<HTMLDivElement | null>; animateGif: boolean
  compact?: boolean; hide?: () => void; reuse?: () => void; save?: () => void
}) {
  const archived = file.originalUrl !== undefined
  const mediaRevision = useContext(MediaRecoveryContext)
  const downloadFeedback = useContext(DownloadFeedbackContext)
  const [downloading, setDownloading] = useState(false)
  async function download(quick: boolean) {
    setDownloading(true)
    const result = await request(() => window.chan.downloadMedia(file.url, file.uploadedName || file.name, quick))
    setDownloading(false)
    if (!result.ok) downloadFeedback(result.error, true)
    else if (result.value) downloadFeedback('Arquivo salvo.')
  }
  function filename(name: string) {
    if (!file.url) return <span title={name}>{name}</span>
    return <button type="button" className="file-download" disabled={downloading} aria-label={'Baixar original ' + name}
      title={'Baixar original · ' + name}
      onClick={event => { event.stopPropagation(); void download(true) }}>{name}</button>
  }
  const placeholder = useThumbnail(file.spoiler, file.kind === 'image' || file.kind === 'video')
  const appliedRevision = useRef(mediaRevision)
  const [expanded, setExpanded] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const playOnExpand = useRef(false)
  const [manualPlay, setManualPlay] = useState(false)
  const [originalError, setOriginalError] = useState(false)
  const [failure, setFailure] = useState<'verification' | 'missing' | 'temporary' | 'unsupported' | 'decode'>()
  const waitForFailure = useRef(0)
  const waitForThumbFailure = useRef(0)
  const fail = (event: React.SyntheticEvent<HTMLImageElement | HTMLVideoElement | HTMLAudioElement>) => {
    const node = event.currentTarget
    const decode = node instanceof HTMLImageElement || (node.error?.code ?? 0) >= 3
    remember()
    setOriginalError(true)
    if (archived) { setFailure('decode'); return }
    const last = ++waitForFailure.current
    void request(() => window.chan.mediaStatus(file.url)).then(result => {
      if (last === waitForFailure.current) setFailure(result.ok ? result.value ?? (decode ? 'decode' : 'temporary') : 'temporary')
    })
  }
  const [thumbError, setThumbError] = useState(false)
  const [thumbFailure, setThumbFailure] = useState<typeof failure>()
  const [revision, setRevision] = useState('')
  const [thumbRevision, setThumbRevision] = useState('')
  const [duration, setDuration] = useState(file.duration)
  const [actionNotice, setActionNotice] = useState('')
  const thumbUrl = file.thumbnail && file.thumbnail + thumbRevision
  const imageUrl = file.url + revision
  function failThumb() {
    setThumbError(true)
    if (archived) { setThumbFailure('decode'); return }
    const last = ++waitForThumbFailure.current
    if (file.thumbnail) void request(() => window.chan.mediaStatus(file.thumbnail))
      .then(result => { if (last === waitForThumbFailure.current && result.ok) setThumbFailure(result.value ?? 'decode') })
  }
  const mediaAction = async (action: () => ReturnType<typeof window.chan.copyMediaText> | ReturnType<typeof window.chan.downloadMedia>) => {
    const result = await action().catch(() => ({ ok: false as const, error: 'Operação indisponível.' }))
    if (!result.ok) setActionNotice(result.error)
    else setActionNotice('')
  }
  const [ready, setReady] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const anchorOffset = useRef<number | null>(null)
  function remember() {
    if (viewport.current && frame.current) anchorOffset.current = frame.current.getBoundingClientRect().top - viewport.current.getBoundingClientRect().top
  }
  useLayoutEffect(() => {
    if (anchorOffset.current === null || !viewport.current || !frame.current) return
    const offset = frame.current.getBoundingClientRect().top - viewport.current.getBoundingClientRect().top
    if (Math.abs(offset - anchorOffset.current) > 1) viewport.current.scrollTop += offset - anchorOffset.current
    anchorOffset.current = null
    if (ready && video.current && !originalError) {
      const bounds = viewport.current.getBoundingClientRect()
      const top = viewport.current.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? bounds.top
      const rect = frame.current.getBoundingClientRect()
      // Só deslocar uma expansão ainda em vista, pelo necessário para operar o player.
      if (rect.top < bounds.bottom && rect.bottom > bounds.bottom) {
        viewport.current.scrollTop += Math.max(0, Math.min(rect.bottom - bounds.bottom + 6, rect.top - top - 4))
      }
    }
  }, [expanded, ready, originalError])

  useEffect(() => {
    if (archived || mediaRevision === appliedRevision.current) return
    appliedRevision.current = mediaRevision
    const retryThumb = thumbError && thumbFailure !== 'missing' && thumbFailure !== 'unsupported'
    const retryOriginal = originalError && failure !== 'missing' && failure !== 'unsupported'
    if (!retryThumb && !retryOriginal) return
    remember()
    const stamp = '?retry=' + mediaRevision
    if (retryThumb) {
      waitForThumbFailure.current++
      setThumbRevision(stamp)
      setThumbError(false)
      setThumbFailure(undefined)
    }
    if (retryOriginal) {
      waitForFailure.current++
      setRevision(stamp)
      setReady(false)
      setOriginalError(false)
      setFailure(undefined)
    }
  }, [archived, failure, mediaRevision, originalError, thumbError, thumbFailure])

  function toggle() {
    remember()
    playOnExpand.current = !expanded && file.kind === 'video'
    setManualPlay(false)
    waitForFailure.current++
    setFailure(undefined)
    setReady(false)
    setOriginalError(false)
    setExpanded(value => !value)
  }

  const hiddenImage = !!placeholder
  useEffect(() => {
    if (hiddenImage) setExpanded(false)
  }, [hiddenImage])
  const showOriginal = !!file.url && expanded && !originalError && !hiddenImage
  useLayoutEffect(() => {
    const player = audio.current
    if (player) return () => player.pause()
  }, [showOriginal, imageUrl])
  // Consumir a intenção uma vez, no commit do clique. Recargas de sessão,
  // metadados e snapshots do fio não devem disparar play().
  useLayoutEffect(() => {
    const player = video.current
    if (!showOriginal || !player) return
    restoreVideoAudio(player)
    if (playOnExpand.current) {
      playOnExpand.current = false
      void player.play().catch(() => {
        if (video.current === player && player.paused && !player.error) setManualPlay(true)
      })
    }
    return () => player.pause()
  }, [showOriginal, imageUrl])

  const showThumbnail = !hiddenImage && !!file.thumbnail && (!showOriginal || !ready) && !thumbError
  const thumbWidth = file.thumbnailWidth ?? file.width
  const thumbHeight = file.thumbnailHeight ?? file.height
  const limit = compact ? 165 : 255
  const reservedWidth = thumbWidth && thumbHeight
    ? Math.min(thumbWidth, limit, (compact ? 130 : limit) * thumbWidth / thumbHeight) : undefined
  const server = file.storedName || file.name
  const original = file.uploadedName || file.name
  const metadata = [file.format && !server.toLowerCase().endsWith('.' + file.format) ? file.format.toUpperCase() : '',
    formatBytes(file.size), file.width && file.height ? file.width + ' × ' + file.height : '',
    durationLabel(duration), file.spoiler ? 'Spoiler' : ''].filter(Boolean).join(', ')
  return <figure draggable={!!file.url && !!save && !hiddenImage}
    onDragStart={event => {
      if (!save || !file.url || hiddenImage) return
      event.dataTransfer.clearData()
      event.dataTransfer.effectAllowed = 'copy'
      event.dataTransfer.setData('application/x-sapo-post', JSON.stringify({ url: file.url, name: original }))
    }}
    onContextMenu={event => {
      if (!file.url || !['image','video'].includes(file.kind)) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.querySelector<HTMLButtonElement>('.media-caption button[aria-expanded="false"]')?.click()
    }}
    className={'attachment' + (showOriginal && ready ? ' expanded' : '')}
    style={{ '--thumb-width': (reservedWidth ?? limit) + 'px' } as CSSProperties}>
    <figcaption className="media-caption">
      <span className="caption-text">
        {!compact && <span>Arquivo{hide && <> (<button type="button" className="file-hide" onClick={hide}>esconder</button>)</>}</span>}
        {filename(server)}
        {(metadata || original !== server) && <span className="file-details">({metadata}
          {original !== server && <>{metadata && ', '}{filename(original)}</>})</span>}
      </span>
      <Menu label={'Ações do anexo ' + file.name}>{close => <>
        <div className="menu-fields media-details"><strong>{file.name}</strong>
          {file.storedName && <span>Nome no servidor: {file.storedName}</span>}
          {file.format && <span>Formato: {file.format.toUpperCase()}</span>}
          {file.hash && <span>MD5: {file.hash}</span>}
        </div>
        {file.uploadedName && <MenuAction onClick={() => { close(); void mediaAction(() => window.chan.copyMediaText(file.uploadedName!)) }}>Copiar nome original</MenuAction>}
        <MenuAction onClick={() => { close(); void mediaAction(() => window.chan.copyMediaText((file.originalUrl ?? file.url).replace('chan-media://1500chan', 'https://1500chan.org'))) }}>Copiar URL da mídia</MenuAction>
        {file.url && file.kind === 'image' && <MenuAction onClick={() => {
          close()
          void mediaAction(async () => {
            const copy = await window.chan.editorCopyImage(file.url)
            if (copy.ok) downloadFeedback('Imagem copiada.')
            return copy
          })
        }}>Copiar imagem</MenuAction>}
        {!archived && <MenuAction icon="external" onClick={() => { close(); void mediaAction(() => window.chan.openMedia(file.url)) }}>Abrir original</MenuAction>}
        {file.url && ['image','video'].includes(file.kind) && <MenuAction icon="cut"
          onClick={() => { close(); editMedia({ input: { kind:'post', url:file.url } }) }}>Editar</MenuAction>}
        {file.url && file.kind === 'video' && /^(mp4|webm)$/i.test(file.format || file.name.split('.').pop() || '') &&
          <MenuAction icon="cut" onClick={() => { close(); editMedia({gif:true, input:{ kind:'post', url:file.url }}) }}>Converter em GIF</MenuAction>}
        {file.url && <MenuAction icon="down" onClick={() => { close(); void download(false) }}>Salvar como…</MenuAction>}
        {file.url && reuse && <MenuAction icon="attach" onClick={() => { close(); reuse() }}>Reutilizar no rascunho</MenuAction>}
        {file.url && save && <MenuAction icon="down" onClick={() => { close(); save() }}>Salvar na /b/ folder</MenuAction>}
        {!archived && file.kind === 'image' && <MenuAction icon="external" onClick={() => { close(); void mediaAction(() => window.chan.openMedia(file.url, 'iqdb')) }}>Buscar no IQDB</MenuAction>}
        {hide && <MenuAction icon="hidden" onClick={() => { close(); hide() }}>Ocultar anexo</MenuAction>}
      </>}</Menu>
    </figcaption>
    <div ref={frame} className="media-frame">
      {showOriginal && file.kind === 'video' && <video ref={video}
        onVolumeChange={event => rememberVideoAudio(event.currentTarget)}
        onPlay={() => setManualPlay(false)}
        className={ready ? '' : 'pending-media'} controls preload="metadata" src={imageUrl}
        poster={showThumbnail ? thumbUrl : undefined}
        onLoadedMetadata={event => { remember(); setReady(true); if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration) }}
        onError={fail}
      />}
      {showOriginal && file.kind === 'audio' && <audio ref={audio} controls src={imageUrl} preload="metadata" onError={fail}
        onLoadedMetadata={event => { remember(); setReady(true); if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration) }} />}
      {placeholder ?? (!file.url && (!thumbUrl || thumbError) ? null
        : file.kind === 'document' ? <small>Documento · {file.name}</small> : file.kind === 'image' || !showOriginal || !ready ?
        <button className="media-button" type="button" aria-expanded={expanded} onClick={toggle} disabled={!file.url}
          title={expanded ? undefined : file.url ? 'Abrir ' + file.name : 'Somente a miniatura está disponível'}
          aria-label={expanded ? 'Recolher ' + file.name : (file.url ? 'Abrir ' : 'Miniatura de ') + file.name}>
          {showThumbnail && !animateGif && /\.gif$/i.test(file.thumbnail)
            ? <StaticGif limit={limit} key={thumbUrl} url={thumbUrl} name={file.name} onError={failThumb} />
            : showThumbnail && <img loading="lazy" src={thumbUrl} alt={file.name}
            width={thumbWidth} height={thumbHeight} className={reservedWidth ? 'reserved-thumb' : undefined}
            onLoad={event => { event.currentTarget.style.width = 'auto' }} onError={failThumb} />}
          {showOriginal && file.kind === 'image' && <img className={ready ? 'original-image' : 'pending-media'}
            src={imageUrl} alt={file.name} width={file.width} height={file.height}
            onLoad={() => { remember(); setReady(true) }}
            onError={fail} />}
          {!showThumbnail && (!showOriginal || !ready) && <span>{thumbError && !expanded
            ? thumbFailure === 'verification' ? 'Miniatura exige verificação' : thumbFailure === 'missing' ? 'Miniatura ausente'
              : thumbFailure === 'decode' ? 'Erro ao decodificar miniatura' : thumbFailure === 'unsupported' ? 'Miniatura sem suporte' : 'Miniatura indisponível'
            : expanded && !originalError ? 'Carregando original…' : file.kind === 'video' ? 'Abrir vídeo' : file.kind === 'audio' ? 'Abrir áudio' : 'Abrir imagem'}</span>}
          {showThumbnail && file.url && ['video', 'audio'].includes(file.kind) && <span className="video-label" aria-hidden="true">▶</span>}
        </button> : <button onClick={toggle}>Recolher {file.kind === 'audio' ? 'áudio' : 'vídeo'}</button>)}
      {showOriginal && ready && manualPlay && <small className="media-status" role="status">Use o botão de reprodução do vídeo.</small>}
      {showOriginal && !ready && showThumbnail && <small className="media-status" role="status">Carregando original…</small>}
      {archived && !hiddenImage && (!file.url || originalError || thumbError) && <small className="media-status" role="status">
        {!file.url ? 'Original indisponível na cópia local' : originalError ? 'Falha ao abrir o original salvo' : 'Falha ao abrir a miniatura salva'}
      </small>}
      {!archived && !hiddenImage && (originalError || thumbError) && <small className="media-status" role="status">
        {originalError ? failure === 'verification' ? 'Verificação necessária'
          : failure === 'missing' ? 'Original ausente no servidor' : failure === 'unsupported' ? 'Formato sem suporte'
          : failure === 'decode' ? 'Erro ao decodificar original' : 'Original temporariamente indisponível' : ''}
        <Menu label="Opções para carregar o original">{close => <>
          {(failure === 'verification' || thumbFailure === 'verification') && <MenuAction icon="external" onClick={() => { close(); void request(() => window.chan.verification()) }}>Abrir verificação</MenuAction>}
          <MenuAction icon="refresh" onClick={async () => {
            close()
            if (failure === 'verification' || thumbFailure === 'verification') {
              const restored = await request(() => window.chan.retryMedia())
              if (restored.ok && restored.value) return
            }
            remember()
            const stamp = '?retry=' + Date.now()
            if (originalError) {
              waitForFailure.current++
              setRevision(stamp)
              setReady(false)
              setOriginalError(false)
              setFailure(undefined)
            }
            if (thumbError) {
              waitForThumbFailure.current++
              setThumbRevision(stamp)
              setThumbError(false)
              setThumbFailure(undefined)
            }
          }}>{failure === 'verification' || thumbFailure === 'verification' ? 'Tentar após verificar' : 'Tentar novamente'}</MenuAction>
        </>}</Menu>
      </small>}
    </div>
    {actionNotice && <small className="media-status" role="status">{actionNotice}</small>}
  </figure>
})

function EmbeddedPlayer({ embed, localCover }: { embed: MediaEmbed; localCover?: string }) {
  const [expanded, setExpanded] = useState(false)
  const feedback = useContext(DownloadFeedbackContext)
  const archived = useContext(ArchiveContext)?.offline
  const spoiler = useThumbnail(embed.spoiler, false)
  const open = () => void request(() => window.chan.openEmbed(embedLink(embed))).then(result => {
    if (!result.ok) feedback(result.error, true)
  })
  if (spoiler) {
    if (expanded) setExpanded(false)
    return spoiler
  }
  if (archived) return <div className="post-embed">
    {localCover && <Thumbnail><div className="youtube-cover youtube-post">
      <img loading="lazy" className="cover" src={localCover} alt="Capa salva do YouTube" />
    </div></Thumbnail>}
    <button className="text-link" onClick={open}>Abrir no {embed.provider === 'youtube' ? 'YouTube' : 'Vocaroo'} <Icon name="external" /></button>
  </div>
  return <div className="post-embed">
    {!expanded && (embed.provider === 'youtube'
      ? <YoutubeCover surface="post" id={embed.id} play={() => setExpanded(true)} />
      : <button className="text-link" onClick={() => setExpanded(true)}>▶ Reproduzir áudio</button>)}
    {expanded && <>
      <iframe className={embed.provider} src={embedPlayer(embed)} title={embed.provider === 'youtube' ? 'YouTube' : 'Vocaroo'}
        sandbox="allow-scripts allow-same-origin" allow="autoplay 'none'; fullscreen" allowFullScreen />
      <button className="text-link" onClick={() => setExpanded(false)}>Recolher mídia</button>
      <button className="text-link" onClick={open}>Abrir no provedor <Icon name="external" /></button>
    </>}
  </div>
}

function AuthorId({ id, count, highlighted, toggle, loadCount }: {
  id: string; count?: number; highlighted?: boolean; toggle?: () => void; loadCount?: () => void
}) {
  const style = authorIdColors(id)
  return <span className="author-id-label" onPointerEnter={count === undefined ? loadCount : undefined}>
    {toggle
      ? <button type="button" className="author-id" aria-label={'ID ' + id} aria-pressed={highlighted}
        style={style} onClick={toggle}>{id}</button>
      : <span className="author-id" style={style}>{id}</span>}
    {count !== undefined && <span className="author-id-count"> ({count})</span>}
  </span>
}

type PreviewActions = {
  follow: (quote: Quote, background?: boolean) => void
  lookup: (quote: Quote) => Post | undefined
  preview: (quote: Quote) => void
}

const PresentPosts = createContext<{ board: string; threadId: number; ids: Set<number> } | null>(null)
const PreviewContext = createContext<{
  lookup: PreviewActions['lookup']
  mediaHidden: Set<string>
  animateGif: boolean
  authorLabel: (target: Quote, authorId: string) => React.ReactNode
} | null>(null)

// Ler do disco somente enquanto a prévia estiver aberta. O contexto local
// também protege as capas e referências aninhadas de requisições remotas.
function LocalPreview({ entry, quote, children }: {
  entry: string; quote: Quote; children: (post: Post) => React.ReactNode
}) {
  const archive = useContext(ArchiveContext)!
  const parent = useContext(PreviewContext)!
  const [post, setPost] = useState<Post>()
  const { board, threadId, postId } = quote
  const { read } = archive
  useEffect(() => {
    let closed = false
    void read(entry).then(thread => {
      if (closed || thread?.board !== board || thread.id !== threadId) return
      setPost(thread.op.id === postId ? thread.op : thread.replies.find(item => item.id === postId))
    })
    return () => { closed = true }
  }, [read, entry, board, threadId, postId])
  return post && <ArchiveContext.Provider value={{ ...archive, offline: true, saveLocalPost: undefined }}>
    <PresentPosts.Provider value={null}>
      <PreviewContext.Provider value={{ ...parent, lookup: () => undefined }}>{children(post)}</PreviewContext.Provider>
    </PresentPosts.Provider>
  </ArchiveContext.Provider>
}

const quoteKey = (quote: Quote) => tabKey(quote) + ':' + quote.postId
function QuoteLink({ quote, text, actions, ancestry, styles, appearance, unavailable }: {
  quote: Quote; text: string; actions: PreviewActions; ancestry: string[]; styles?: string; appearance?: CSSProperties
  unavailable?: boolean
}) {
  const display = useContext(ReadingText)
  const archive = useContext(ArchiveContext)
  const saved = archive?.find(quote)
  const key = quoteKey(quote)
  const eligible = ancestry.length <= 4 && !ancestry.includes(key)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const link = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<CSSProperties>()
  // Apenas uma prévia aberta acompanha mudanças nas outras abas.
  const live = position && eligible ? use(PreviewContext) : null
  const target = live?.lookup(quote)
  // Consultar a presença no fio em O(1), sem assinar o contexto de prévias
  // nem reler o arquivo a cada referência durante a renderização.
  const posts = saved ? use(PresentPosts) : null
  const sameThread = posts?.board === quote.board && posts.threadId === quote.threadId
  const present = live ? !!target : sameThread ? posts.ids.has(quote.postId) : posts && !!actions.lookup(quote)
  const local = present ? undefined : saved
  const open = !!position
  const stop = () => clearTimeout(timer.current)

  function place() {
    const anchor = link.current
    if (!anchor?.getClientRects().length) { setPosition(undefined); return }
    const rect = anchor.getBoundingClientRect()
    const clip = anchor.closest('.quote-preview, .panel')?.getBoundingClientRect()
    if (rect.bottom < Math.max(0, clip?.top ?? 0) || rect.top > Math.min(window.innerHeight, clip?.bottom ?? window.innerHeight)) {
      setPosition(undefined)
      return
    }
    const width = Math.min(330, window.innerWidth - 16)
    const top = Math.max(8, rect.bottom)
    const bottom = Math.max(8, window.innerHeight - rect.top)
    const below = window.innerHeight - top - 8
    const above = window.innerHeight - bottom - 8
    const flip = below < 220 && above > below
    setPosition({
      width, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      maxHeight: Math.min(400, flip ? above : below),
      ...(flip ? { bottom } : { top }),
    })
  }

  function start() {
    stop()
    if (!eligible || open) return
    timer.current = setTimeout(() => {
      if (!archive?.offline && !saved && !unavailable && !actions.lookup(quote)) actions.preview(quote)
      place()
    }, 270)
  }

  function leave(related: EventTarget | null) {
    if (related instanceof Node && (popup.current?.contains(related) || link.current?.contains(related))) return
    stop()
    timer.current = setTimeout(() => setPosition(undefined), 230)
  }

  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (!open) return
    const update = (event: Event) => { if (event.target !== popup.current) place() }
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open])

  function follow(background: boolean) {
    stop()
    setPosition(undefined)
    if (local) archive?.open(local, quote.postId, background)
    else actions.follow(quote, background)
  }

  if (!saved && (unavailable || archive?.offline)) {
    return <span className={styles} style={appearance}>{text}</span>
  }
  function preview(target: Post) {
    if (!live) return null
    return createPortal(<div className="quote-preview" style={position} tabIndex={0} ref={popup}
      role="region" aria-label={'Prévia do post #' + target.id}
      onPointerEnter={stop} onPointerLeave={event => leave(event.relatedTarget)}
      onFocus={stop} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) leave(event.relatedTarget) }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          link.current?.focus()
          stop()
          setPosition(undefined)
        }
      }}>
      <header className="post-meta">
        <Author post={target} /><span>/{quote.board}/ #{target.id}</span>
        {target.authorId && (local ? <AuthorId id={target.authorId} /> : live.authorLabel(quote, target.authorId))}
        {target.timestamp !== null && <time>{dates.format(target.timestamp)}</time>}
        {local ? <button className="text-link" onClick={() => follow(false)}>Abrir cópia local</button>
          : archive && (!archive.offline || archive.saveLocalPost) && <button className="text-link"
            onClick={() => archive.offline ? archive.saveLocalPost?.(target.id) : archive.savePost(quote, target)}>Salvar post</button>}
        {!!target.removedAt && <span className="muted">{archive?.offline ? 'Removido do site' : 'Apagado'}</span>}
      </header>
      {target.subject && <strong className="preview-subject">{display(target.subject)}</strong>}
      {target.comment.length ? <Comment post={target} actions={actions} ancestry={[...ancestry, key]} />
        : <p className="muted">Post sem texto.</p>}
      {target.embed && !live.mediaHidden.has(embedKey(quote, target.id, target.embed)) &&
        <EmbeddedPlayer key={target.embed.id} embed={target.embed} localCover={target.localCover} />}
      <div className="attachments">{target.attachments.map((file, index) => {
        const fileKey = attachmentKey(quote, target.id, index, file)
        if (live.mediaHidden.has(fileKey)) return null
        return <Media compact key={fileKey} file={file} viewport={popup} animateGif={live.animateGif} />
      })}</div>
    </div>, document.body)
  }

  return <span className={styles} style={appearance}>
    <button ref={link} className="quote" data-local={local ? true : undefined}
      title={local ? 'Abrir cópia local do post #' + quote.postId : undefined}
      onClick={event => follow(event.ctrlKey || event.metaKey)}
      onMouseDown={event => { if (event.button === 1) event.preventDefault() }}
      onAuxClick={event => { if (event.button === 1) { event.preventDefault(); follow(true) } }}
      onPointerEnter={start} onPointerLeave={event => leave(event.relatedTarget)} onFocus={start}
      onBlur={event => leave(event.relatedTarget)} onKeyDown={event => {
        if (event.key === 'ArrowDown' && popup.current) { event.preventDefault(); popup.current.focus() }
        if (event.key === 'Escape') { stop(); setPosition(undefined) }
      }}>{text}</button>
    {live && (target ? preview(target) : local && <LocalPreview key={local + key} entry={local} quote={quote}>{preview}</LocalPreview>)}
  </span>
}

// Só a apresentação recebe a inversão. Citar a seleção recupera os termos recebidos.
function readingText(text: string, display: (text: string) => string) {
  if (display !== christmas) return text
  return christmasParts(text).map((part, index) => part.original
    ? <span key={index} data-received={part.original}>{part.text}</span> : part.text)
}

function selectedText(selection: Selection) {
  const range = selection.getRangeAt(0)
  const parent = range.commonAncestorContainer
  const term = (parent instanceof Element ? parent : parent.parentElement)?.closest<HTMLElement>('[data-received]')
  if (term) return term.dataset.received
  const fragment = range.cloneContents()
  const terms = fragment.querySelectorAll<HTMLElement>('[data-received]')
  if (!terms.length) return selection.toString()
  for (const span of terms) span.textContent = span.dataset.received!
  return fragment.textContent
}

export function Comment({ post, actions, ancestry = [] }: {
  post: Post; actions?: PreviewActions; ancestry?: string[]
}) {
  const display = useContext(ReadingText)
  const protect = useContext(HideSpoilersContext)
  return <div className="comment">{post.comment.map((part, index) => {
    const styles = part.styles?.filter(style => protect || style !== 'spoiler').map(style => 'fmt-' + style).join(' ')
    const appearance = { color: part.color, backgroundColor: part.backgroundColor }
    const quote = part.quote ?? part.unavailableQuote
    const text = quote || part.href ? part.text : readingText(part.text, display)
    if (part.href && part.linkProof) return <span key={index} className={'fmt-link ' + (styles ?? '')}
      role="link" tabIndex={0} title={part.href} aria-description={part.href} style={appearance}
      data-comment-link={part.linkProof}>{text}</span>
    if (!quote || !actions) return styles || part.color || part.backgroundColor || part.href
      ? <span className={[styles, part.href && 'fmt-link'].filter(Boolean).join(' ')} style={appearance}
        title={part.href} key={index}>{text}</span> : text
    return <QuoteLink key={index} quote={quote} unavailable={!!part.unavailableQuote} text={part.text} actions={actions}
      ancestry={ancestry} styles={styles} appearance={appearance} />
  })}</div>
}

function Author({ post }: { post: Post }) {
  const named = post.author && post.author !== 'Anônimo'
  const icon = post.estadobola
  return <strong className={named ? 'post-author named' : 'post-author'}>
    {post.author || 'Anônimo'}{icon && <img className="estadobola" key={icon.url} src={icon.url}
      width={icon.width} height={icon.height} alt={icon.alt} title={icon.title}
      onError={event => { event.currentTarget.hidden = true }} />}
    {post.tripcode && <span className="tripcode"> {post.tripcode}</span>}
  </strong>
}

function Backlinks({ ids, thread, actions, ancestry }: {
  ids: number[]; thread: Required<Target>; actions: PreviewActions; ancestry: string[]
}) {
  const [all, setAll] = useState(false)
  const limit = 3
  return <span className="backlinks" role="group" aria-label="Citado por">
    {(all ? ids : ids.slice(0, limit)).map(id => <QuoteLink key={id} text={'>>' + id}
      quote={{ ...thread, postId: id }} actions={actions} ancestry={ancestry} />)}
    {ids.length > limit && <button className="text-link" aria-expanded={all}
      aria-label={all ? 'Recolher citações' : 'Mostrar todas as citações'}
      onClick={() => setAll(!all)}>{all ? 'Menos' : '+' + (ids.length - limit)}</button>}
  </span>
}

export function ThreadPosts({ thread, unread, resumeAt, hidden, favorites, hide, restore, favorite, follow, lookup, lookupThread, preview, viewport, quotePost, own, mediaHidden, setMedia, animateGif, reuse, save, onDelete, rainbow, threaded, reveal, busy, composerSlot, boardView, afterOp, boardThread, reply, replyBlocked }: {
  thread: Thread; unread?: number; resumeAt?: number; hidden: Saved[]; favorites: Saved[]
  hide: (item: Saved) => void; restore: (item: Saved) => void; favorite: (item: Saved) => void
  follow: (quote: Quote, background?: boolean) => void; lookup: (quote: Quote) => Post | undefined
  lookupThread: (target: Target) => Thread | undefined
  quotePost: (post: number, selection?: string) => void; own: PersonalPost[]
  mediaHidden: string[]; setMedia: (keys: string[], hide: boolean) => void; animateGif: boolean
  onDelete: (target: DeletionTarget) => void; rainbow: boolean; threaded: boolean; reveal: number
  reuse: (file: Attachment) => void; save?: (file: Attachment) => void
  preview: (quote: Quote) => void; viewport: RefObject<HTMLDivElement | null>; busy?: boolean
  composerSlot?: React.ReactNode
  boardView?: 'compact' | 'expanded'
  afterOp?: React.ReactNode
  boardThread?: Thread
  reply?: () => void
  replyBlocked?: string
}) {
  const archive = useContext(ArchiveContext)
  const isolatedPost = archive?.offline && !archive.saveLocalPost
  const target = useMemo(() => ({ board: thread.board, threadId: thread.id }), [thread.board, thread.id])
  const hiddenKeys = useMemo(() => new Set(hidden.map(savedKey)), [hidden])
  const favoriteKeys = useMemo(() => new Set(favorites.map(savedKey)), [favorites])
  const posts = useMemo(() => [thread.op, ...thread.replies], [thread])
  const [highlightIds, setHighlightIds] = useState<Set<string>>(() => new Set())
  const completeThread = boardView ? boardThread ?? lookupThread(target) : thread
  const blocked = boardView ? replyBlocked || (thread.locked ? 'Fio trancado.' : undefined) : undefined

  function navigate(quote: Quote, background?: boolean) {
    const panel = viewport.current
    if (boardView && !background && panel) {
      const post = panel.querySelector<HTMLElement>('.board-thread-preview[data-board="' + quote.board +
        '"][data-thread="' + quote.threadId + '"] #' + postElementId(quote.postId))
      if (post) {
        post.focus({ preventScroll: true })
        const top = panel.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? panel.getBoundingClientRect().top
        panel.scrollTop += post.getBoundingClientRect().top - top - 8
        return
      }
    }
    // Uma resposta omitida ainda pode existir. Deixar o leitor buscá-la.
    follow(quote, background)
  }

  const authorCounts = useMemo(() => {
    const counts = new Map<string, number>()
    if (completeThread) {
      for (const post of [completeThread.op, ...completeThread.replies]) {
        if (post.authorId) counts.set(post.authorId, (counts.get(post.authorId) ?? 0) + 1)
      }
    }
    return counts
  }, [completeThread])
  const mediaHiddenSet = useMemo(() => new Set(mediaHidden), [mediaHidden])
  function authorLabel(from: Quote, id: string) {
    const loadCount = archive?.offline ? undefined : () => preview(from)
    if (tabKey(from) !== tabKey(target)) {
      const otherThread = lookupThread(from)
      const count = otherThread && [otherThread.op, ...otherThread.replies].filter(post => post.authorId === id).length
      return <AuthorId id={id} count={count} loadCount={loadCount} />
    }
    return <AuthorId id={id} count={authorCounts.get(id)} loadCount={loadCount} highlighted={highlightIds.has(id)} toggle={() => {
      setHighlightIds(ids => {
        const updated = new Set(ids)
        if (!updated.delete(id)) updated.add(id)
        return updated
      })
    }} />
  }
  const ownKeys = useMemo(() => new Map(own.filter(post => !post.deleted)
    .map(post => [quoteKey(post), post])), [own])
  const source = boardThread ?? thread
  const present = useMemo(() => ({ board: source.board, threadId: source.id,
    ids: new Set([source.op.id, ...source.replies.map(post => post.id)]),
  }), [source])
  const events = usePostEvents({ follow: navigate, lookup, preview, quotePost, reply, onDelete, setMedia, save, reuse, hide, restore, favorite,
    source: () => source,
  })
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set())
  const [isolated, setIsolated] = useState<number>()
  useLayoutEffect(() => {
    setCollapsed(items => items.size ? new Set() : items)
    setIsolated(undefined)
  }, [reveal, threaded])
  const structure = useMemo(() => threaded ? visibleReplies(thread, collapsed, isolated) : undefined, [thread, threaded, collapsed, isolated])
  const rows = useMemo(() => structure?.rows ?? posts.map(post => ({ post, depth: 0, descendants: 0 })), [structure, posts])
  const stats = useMemo(() => boardView ? undefined : threadStatistics(thread).label, [thread, boardView])
  const backlinks = useMemo(() => replyBacklinks(source), [source])
  const articles = useMemo(() => {
    // Uma árvore reordenada pode pôr respostas anteriores abaixo da linha.
    const boundary = resumeAt === undefined ? -1 : rows.findIndex(row => row.post.id === resumeAt)
    const showBoundary = resumeAt !== undefined && boundary >= 0 && (!threaded || (isolated === undefined &&
      rows.every(({ post }, i) => (i < boundary) === (post.id < resumeAt))))
    return rows.map(({ post, depth, descendants }) => <PostRow key={post.id} post={post}
      target={target} isOp={post.id === target.threadId} depth={depth} descendants={descendants}
      marker={showBoundary && post.id === resumeAt} threaded={threaded} collapsed={collapsed.has(post.id)}
      setCollapsed={setCollapsed} setIsolated={setIsolated} replies={backlinks.get(post.id)}
      highlighted={!!post.authorId && highlightIds.has(post.authorId)} setHighlightIds={setHighlightIds}
      authorCount={post.authorId ? authorCounts.get(post.authorId) : undefined}
      hiddenKeys={hiddenKeys} favoriteKeys={favoriteKeys} ownKeys={ownKeys} events={events}
      mediaHiddenSet={mediaHiddenSet} animateGif={animateGif} viewport={viewport}
      rainbow={rainbow} boardView={boardView} blocked={blocked} />)
  }, [rows, target, thread.op, resumeAt, threaded, isolated, collapsed, backlinks, highlightIds, authorCounts,
    hiddenKeys, favoriteKeys, ownKeys, events, mediaHiddenSet, animateGif, viewport, rainbow, boardView, blocked])
  const replies = useMemo(() => boardView ? articles.slice(1) : articles, [boardView, articles])
  return <section className={'thread' + (boardView ? '' : ' thread-reader') + (boardView === 'compact' ? '' : ' reading-media')}>
    {!boardView && !isolatedPost && <div className="thread-stats-bar">
      <span className="thread-stats">{stats}</span>
      {threaded && <div className="tree-actions">
        <button className="text-link" onClick={() => setCollapsed(new Set(structure!.tree.counts.keys()))}>Recolher ramos</button>
        <span aria-hidden="true">·</span>
        <button className="text-link" onClick={() => setCollapsed(new Set())}>Expandir</button>
        {isolated !== undefined && <button className="secondary" onClick={() => { setCollapsed(new Set()); setIsolated(undefined) }}>Restaurar fio completo</button>}
      </div>}
    </div>}
    {!boardView && composerSlot}
    <PresentPosts.Provider value={present}>
      <PreviewContext.Provider value={{ lookup, mediaHidden: mediaHiddenSet, animateGif, authorLabel }}>
        {boardView ? <>{articles[0]}{afterOp}{replies}</> : articles}
      </PreviewContext.Provider>
    </PresentPosts.Provider>
  {!boardView && !archive?.offline && <footer className="thread-footer" role="status">
    {busy ? 'Atualizando fio…' : !thread.replies.length ? 'Nenhuma resposta ainda · Você está em dia.'
      : unread === undefined ? 'Você está em dia.' : 'Há respostas não lidas acima.'}
  </footer>}
  </section>
}

type PostActions = Pick<React.ComponentProps<typeof ThreadPosts>, 'follow' | 'lookup' | 'preview' | 'quotePost'
  | 'reply' | 'onDelete' | 'setMedia' | 'save' | 'reuse' | 'hide' | 'restore' | 'favorite'>
  & { source: () => Thread }

function usePostEvents(actions: PostActions) {
  const current = useRef(actions)
  useLayoutEffect(() => { current.current = actions })
  const canSave = !!actions.save
  return useMemo<PostActions>(() => ({
    follow: (quote, background) => current.current.follow(quote, background),
    source: () => current.current.source(),
    reply: () => current.current.reply?.(),
    lookup: quote => current.current.lookup(quote),
    preview: quote => current.current.preview(quote),
    quotePost: (id, selection) => current.current.quotePost(id, selection),
    onDelete: item => current.current.onDelete(item),
    setMedia: (keys, hide) => current.current.setMedia(keys, hide),
    save: canSave ? file => current.current.save?.(file) : undefined,
    reuse: file => current.current.reuse(file),
    hide: item => current.current.hide(item),
    restore: item => current.current.restore(item),
    favorite: item => current.current.favorite(item),
  }), [canSave])
}

type PostRowProps = {
  target: Required<Target>; post: Post; isOp: boolean; depth: number; descendants: number; marker: boolean
  threaded: boolean; collapsed: boolean; replies?: number[]; highlighted: boolean; authorCount?: number
  setCollapsed: React.Dispatch<React.SetStateAction<Set<number>>>
  setIsolated: (id: number) => void
  setHighlightIds: React.Dispatch<React.SetStateAction<Set<string>>>
  hiddenKeys: Set<string>; favoriteKeys: Set<string>; ownKeys: Map<string, PersonalPost>; events: PostActions
  mediaHiddenSet: Set<string>; animateGif: boolean; viewport: RefObject<HTMLDivElement | null>
  rainbow: boolean; boardView?: 'compact' | 'expanded'; blocked?: string
}

const PostRow = memo(function PostRow({ target, post, isOp, depth, descendants, marker, threaded, collapsed,
  setCollapsed, setIsolated, replies, highlighted, setHighlightIds, authorCount, hiddenKeys, favoriteKeys,
  ownKeys, events, mediaHiddenSet, animateGif, viewport, rainbow, boardView, blocked }: PostRowProps) {
  const display = useContext(ReadingText)
  const archive = useContext(ArchiveContext)
  const saved = !archive?.offline && archive?.find({ ...target, postId: post.id })
  const { hide, restore, favorite, quotePost, setMedia, reuse, save, onDelete } = events
  const item = { target, post: post.id, label: post.subject || post.comment.map(part => part.text).join('').slice(0, 100) || 'Post #' + post.id }
  const isHidden = hiddenKeys.has(savedKey(item))
  const isFavorite = favoriteKeys.has(savedKey(item))
  const ownership = ownKeys.get(savedKey(item))
  const isOwn = !!ownership
  const quotesOwn = !isOwn && post.comment.some(part => part.quote && ownKeys.has(quoteKey(part.quote)))
  const attachmentKeys = post.attachments.map((file, index) => attachmentKey(target, post.id, index, file))
  const embeddedKey = post.embed && embedKey(target, post.id, post.embed)
  if (embeddedKey) attachmentKeys.push(embeddedKey)
  const authorId = post.authorId
  const ancestry = [quoteKey({ ...target, postId: post.id })]
  function cite(button: HTMLButtonElement) {
    const selected = window.getSelection()
    const article = button.closest('article')
    const selection = selected && article?.contains(selected.anchorNode) && article.contains(selected.focusNode) && !selected.isCollapsed
      ? display === christmas ? selectedText(selected) : selected.toString() : undefined
    quotePost(post.id, selection)
  }
  return <article id={postElementId(post.id)} data-post={post.id} tabIndex={-1}
    style={threaded ? { '--depth': Math.min(depth, 5) } as CSSProperties : undefined}
    className={'post' + (post.removedAt && !isHidden ? ' removed-post' : '') + (depth ? ' tree-post' : '') + (isOp ? ' original-post' : '') + (quotesOwn ? ' quotes-you' : '') + (!isHidden && highlighted ? ' author-highlight' : '')}>
    {!isOp && !isHidden && marker &&
      <span className="unread-marker" role="separator" aria-label="Novas respostas a partir daqui" />}
    <header className="post-meta">
      {isOp && <strong className="op">OP</strong>}
      {isHidden ? <strong>Post oculto</strong> : <Author post={post} />}
      {!isHidden && post.timestamp !== null && <time title={timeAgo(post.timestamp, Date.now())}
        onPointerEnter={event => { event.currentTarget.title = timeAgo(post.timestamp!, Date.now()) }}
        dateTime={new Date(post.timestamp).toISOString()}>{dates.format(post.timestamp)}</time>}
      {!isHidden && authorId && <AuthorId id={authorId} count={authorCount} highlighted={highlighted}
        loadCount={archive?.offline ? undefined : () => events.preview({ ...target, postId: post.id })}
        toggle={() => setHighlightIds(ids => {
          const updated = new Set(ids)
          if (!updated.delete(authorId)) updated.add(authorId)
          return updated
        })} />}
      {!isHidden ? <button className={'text-link post-number' + (rainbow && repeatedNumber(post.id) ? ' repeating-number' : '')}
        title={blocked || (archive?.offline ? 'Citar no fio online' : 'Citar post #' + post.id)} disabled={!!blocked} aria-label={'Citar post #' + post.id} onMouseDown={event => event.preventDefault()} onClick={event => cite(event.currentTarget)}>#{post.id}</button>
        : <span>#{post.id}</span>}
      {archive && saved && !isHidden && <button className="text-link state-label" title="Abrir cópia local"
        onClick={() => archive.open(saved, post.id)}>Salvo</button>}
      {!!post.removedAt && !isHidden && <span className="muted removed-label" title={'Ausência detectada em ' + dates.format(post.removedAt)}>{archive?.offline ? 'Removido do site' : 'Apagado'}</span>}
      {boardView && isOp && !isHidden && <button type="button" className="text-link board-reply" onClick={events.reply}
        disabled={!!blocked} title={blocked || 'Responder ao fio #' + post.id}>[Responder]</button>}
      {boardView && isOp && blocked && <span className="muted">{blocked}</span>}
      {isOwn && <span className="state-label">Você</span>}
      {quotesOwn && <strong className="state-label">Cita você</strong>}
      {!isHidden && !!replies?.length && <Backlinks ids={replies} thread={target} actions={events} ancestry={ancestry} />}
      {threaded && descendants > 0 && <button className="ghost branch-toggle" aria-expanded={!collapsed}
        onClick={() => setCollapsed(items => {
          const next = new Set(items)
          if (next.has(post.id)) next.delete(post.id); else next.add(post.id)
          return next
        })}>{collapsed ? '+ ' + descendants + ' ocultos' : '− ' + descendants + ' respostas'}</button>}
      <div className="post-actions">
        {isHidden ? <button className="text-link" onClick={() => restore(item)}>Restaurar</button> :
          <Menu label={'Ações do post #' + post.id}>{close => <>
            {archive && !archive.offline && <MenuAction icon="archive" onClick={() => { close(); archive.savePost(target, post) }}>Salvar post</MenuAction>}
            {archive?.saveLocalPost && <MenuAction icon="archive" onClick={() => { close(); archive.saveLocalPost?.(post.id) }}>Salvar post</MenuAction>}
            {archive && !archive.offline && isOp && <MenuAction icon="archive"
              onClick={() => { close(); archive.saveThread(target, events.source()) }}>Salvar fio</MenuAction>}
            <MenuAction icon="bookmark" onClick={() => { close(); favorite(item) }}>{isFavorite ? 'Remover favorito' : 'Favoritar post'}</MenuAction>
            <MenuAction icon="hidden" onClick={() => { close(); hide(withHiddenDetails(item, post, post.subject || events.source().op.subject)) }}>Ocultar post</MenuAction>
            {threaded && !isOp && <MenuAction icon="list" onClick={() => { close(); setCollapsed(new Set()); setIsolated(post.id) }}>Isolar cadeia</MenuAction>}
            {!archive?.offline && ownership && (!isOp || ownership.created) && <MenuAction icon="close" danger onClick={() => {
              close(); onDelete({ board: target.board, threadId: target.threadId, postId: post.id, kind: isOp ? 'thread' : 'post' })
            }}>{isOp ? 'Excluir fio' : 'Excluir post'}</MenuAction>}
            {!archive?.offline && ownership && !!post.attachments.length && <MenuAction icon="close" danger onClick={() => {
              close(); onDelete({ board: target.board, threadId: target.threadId, postId: post.id, kind: 'attachments' })
            }}>Excluir somente anexos</MenuAction>}
            {attachmentKeys.some(key => !mediaHiddenSet.has(key)) && <MenuAction icon="hidden" onClick={() => { close(); setMedia(attachmentKeys, true) }}>Ocultar anexos</MenuAction>}
            {attachmentKeys.some(key => mediaHiddenSet.has(key)) && <MenuAction icon="refresh" onClick={() => { close(); setMedia(attachmentKeys, false) }}>Restaurar anexos</MenuAction>}
          </>}</Menu>}
      </div>
    </header>
    {!isHidden && <>
      {post.subject && <h2>{readingText(post.subject, display)}</h2>}
      {!!post.removedFiles && <small className="muted">{post.removedFiles === 1 ? 'Anexo removido' : post.removedFiles + ' anexos removidos'}</small>}
      {!!post.attachments.length && <div className="attachments">{post.attachments.map((file, index) => mediaHiddenSet.has(attachmentKeys[index])
        ? <button className="text-link" key={attachmentKeys[index]} onClick={() => setMedia([attachmentKeys[index]], false)}>Restaurar {file.name}</button>
        : <Media compact={boardView === 'compact'} key={attachmentKeys[index]} file={file} viewport={viewport} animateGif={animateGif}
          hide={() => setMedia([attachmentKeys[index]], true)} reuse={() => reuse(file)} save={save ? () => save(file) : undefined} />)}</div>}
      {post.embed && embeddedKey && (mediaHiddenSet.has(embeddedKey)
        ? <button className="text-link" onClick={() => setMedia([embeddedKey], false)}>Restaurar mídia incorporada</button>
        : <EmbeddedPlayer key={embeddedKey + String(post.embed.spoiler)} embed={post.embed} localCover={post.localCover} />)}
      {post.embedded && !post.embed && <small className="muted">Mídia não identificada</small>}
      <Comment post={post} actions={events} ancestry={ancestry} />
    </>}
  </article>
})
