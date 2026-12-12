import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { DeletionTarget, PersonalPost } from '../shared/composer'
import type { Attachment, Post, Quote, Thread } from '../shared/domain'
import { repeatedNumber, visibleReplies } from '../shared/thread-tree'
import { durationLabel, formatBytes } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { MediaRecoveryContext, postElementId, savedKey, tabKey, type Saved, type Target } from './state'

const dates = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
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

export function StaticGif({ url, name, onError }: { url: string; name: string; onError: () => void }) {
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
    const controller = new AbortController()
    let objectUrl = ''
    void (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new Error()
        const bitmap = await createImageBitmap(await response.blob())
        try {
          if (controller.signal.aborted) return
          const canvas = document.createElement('canvas')
          const scale = Math.min(1, 180 / Math.max(bitmap.width, bitmap.height))
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
          if (blob && !controller.signal.aborted) {
            objectUrl = URL.createObjectURL(blob)
            setFrame(objectUrl)
          }
        } finally { bitmap.close() }
      } catch { if (!controller.signal.aborted) onError() }
    })()
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [url, visible])
  return frame ? <img src={frame} alt={name} /> : <span ref={place}>GIF · animação pausada</span>
}

const Media = memo(function Media({ file, viewport, animateGif, hide, reuse, save }: {
  file: Attachment; viewport: RefObject<HTMLDivElement | null>; animateGif: boolean
  hide: () => void; reuse: () => void; save: () => void
}) {
  const mediaRevision = useContext(MediaRecoveryContext)
  const appliedRevision = useRef(mediaRevision)
  const [expanded, setExpanded] = useState(false)
  const [originalError, setOriginalError] = useState(false)
  const [failure, setFailure] = useState<'verification' | 'missing' | 'temporary' | 'unsupported'>()
  const waitForFailure = useRef(0)
  const waitForThumbFailure = useRef(0)
  const fail = () => {
    remember()
    setOriginalError(true)
    const last = ++waitForFailure.current
    void request(() => window.chan.mediaStatus(file.url)).then(result => {
      if (last === waitForFailure.current) setFailure(result.ok ? result.value : 'temporary')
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
    const last = ++waitForThumbFailure.current
    if (file.thumbnail) void request(() => window.chan.mediaStatus(file.thumbnail))
      .then(result => { if (last === waitForThumbFailure.current && result.ok) setThumbFailure(result.value) })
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
  }, [expanded, ready, originalError])

  useEffect(() => {
    if (mediaRevision === appliedRevision.current) return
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
  }, [failure, mediaRevision, originalError, thumbError, thumbFailure])

  function toggle() {
    remember()
    waitForFailure.current++
    setFailure(undefined)
    setReady(false)
    setOriginalError(false)
    setExpanded(value => !value)
  }

  const showOriginal = expanded && !originalError
  const showThumbnail = !!file.thumbnail && (!file.spoiler || expanded) && (!showOriginal || !ready) && !thumbError
  return <figure className={'attachment' + (showOriginal && ready ? ' expanded' : '')}>
    <div ref={frame} className="media-frame">
      {showOriginal && file.kind === 'video' && <video
        className={ready ? '' : 'pending-media'} controls preload="metadata" src={imageUrl}
        poster={showThumbnail ? thumbUrl : undefined}
        onLoadedMetadata={event => { remember(); setReady(true); if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration) }}
        onError={fail}
      />}
      {showOriginal && file.kind === 'audio' && <audio controls src={imageUrl} preload="metadata" onError={fail}
        onLoadedMetadata={event => { remember(); setReady(true); if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration) }} />}
      {file.kind === 'document' ? <small>Documento · {file.name}</small> : file.kind === 'image' || !showOriginal || !ready ?
        <button className="media-button" type="button" aria-expanded={expanded} onClick={toggle}
          title={expanded ? 'Recolher' : 'Abrir ' + file.name}
          aria-label={expanded ? 'Recolher ' + file.name : 'Abrir ' + file.name}>
          {showThumbnail && !animateGif && /\.gif$/i.test(file.thumbnail) && !expanded
            ? <StaticGif key={thumbUrl} url={thumbUrl} name={file.name} onError={failThumb} />
            : showThumbnail && <img loading="lazy" src={thumbUrl} alt={file.name}
            width={file.thumbnailWidth ?? file.width} height={file.thumbnailHeight ?? file.height} onError={failThumb} />}
          {showOriginal && file.kind === 'image' && <img className={ready ? 'original-image' : 'pending-media'}
            src={imageUrl} alt={file.name} width={file.width} height={file.height}
            onLoad={() => { remember(); setReady(true) }}
            onError={fail} />}
          {file.spoiler && !expanded && <><img className="native-spoiler" loading="lazy" alt=""
            src="chan-media://1500chan/static/spoiler.png" onError={event => { event.currentTarget.hidden = true }} /><span>Revelar spoiler</span></>}
          {!showThumbnail && (!showOriginal || !ready) && !(file.spoiler && !expanded) && <span>{thumbError && !expanded
            ? thumbFailure === 'verification' ? 'Miniatura exige verificação' : thumbFailure === 'missing' ? 'Miniatura ausente' : 'Miniatura indisponível'
            : expanded && !originalError ? 'Carregando original…' : file.kind === 'video' ? 'Abrir vídeo' : file.kind === 'audio' ? 'Abrir áudio' : 'Abrir imagem'}</span>}
          {showThumbnail && file.kind === 'video' && <span className="video-label">Vídeo</span>}
        </button> : <button onClick={toggle}>Recolher {file.kind === 'audio' ? 'áudio' : 'vídeo'}</button>}
      {showOriginal && !ready && showThumbnail && <small className="media-status" role="status">Carregando original…</small>}
      {(originalError || thumbError) && <small className="media-status" role="status">
        {originalError ? failure === 'verification' ? 'Verificação necessária'
          : failure === 'missing' ? 'Original removido' : failure === 'unsupported' ? 'Formato sem suporte' : 'Original indisponível' : ''}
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
    <div className="media-caption">
      <figcaption title={file.name}>
        <span>{file.name}</span>
        <small>{[formatBytes(file.size), file.width && file.height ? file.width + ' × ' + file.height : '', durationLabel(duration), file.spoiler ? 'Spoiler' : ''].filter(Boolean).join(' · ')}</small>
      </figcaption>
      <Menu label={'Ações do anexo ' + file.name}>{close => <>
        <div className="menu-fields media-details"><strong>{file.name}</strong>
          {file.storedName && <span>Nome no servidor: {file.storedName}</span>}
          {file.format && <span>Formato: {file.format.toUpperCase()}</span>}
          {file.hash && <span>MD5: {file.hash}</span>}
        </div>
        {file.uploadedName && <MenuAction onClick={() => { close(); void mediaAction(() => window.chan.copyMediaText(file.uploadedName!)) }}>Copiar nome original</MenuAction>}
        <MenuAction onClick={() => { close(); void mediaAction(() => window.chan.copyMediaText(file.url.replace('chan-media://1500chan', 'https://1500chan.org'))) }}>Copiar URL da mídia</MenuAction>
        <MenuAction icon="external" onClick={() => { close(); void mediaAction(() => window.chan.openMedia(file.url)) }}>Abrir original</MenuAction>
        <MenuAction icon="down" onClick={() => { close(); void mediaAction(() => window.chan.downloadMedia(file.url, file.name)) }}>Salvar como…</MenuAction>
        <MenuAction icon="attach" onClick={() => { close(); reuse() }}>Reutilizar no rascunho</MenuAction>
        <MenuAction icon="down" onClick={() => { close(); save() }}>Salvar na pasta</MenuAction>
        {file.kind === 'image' && <MenuAction icon="external" onClick={() => { close(); void mediaAction(() => window.chan.openMedia(file.url, 'iqdb')) }}>Buscar no IQDB</MenuAction>}
        <MenuAction icon="hidden" onClick={() => { close(); hide() }}>Ocultar anexo</MenuAction>
      </>}</Menu>
    </div>
    {actionNotice && <small className="media-status" role="status">{actionNotice}</small>}
  </figure>
})

function QuoteLink({ quote, text, target, follow, preview, styles }: {
  quote: Quote; text: string; target?: Post; follow: (quote: Quote) => void
  preview?: (quote: Quote) => void; styles?: string
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const link = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<CSSProperties>()
  const stop = () => clearTimeout(timer.current)
  const start = () => {
    stop()
    const rect = link.current?.getBoundingClientRect()
    if (rect) {
      const width = Math.min(270, window.innerWidth - 16)
      setPosition({ width, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        ...(rect.bottom + 130 > window.innerHeight ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) })
    }
    if (preview && !target) timer.current = setTimeout(() => preview(quote), 400)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  return <span className={'quote-wrap ' + (styles ?? '')} onMouseEnter={start} onMouseLeave={stop}>
    <button ref={link} className="quote" onClick={() => follow(quote)} onFocus={start} onBlur={stop}>{text}</button>
    {target && position && <span className="quote-preview" style={position} role="tooltip">
      <strong>{target.author || 'Anônimo'} · #{target.id}</strong>
      <span>{target.comment.map(value => value.styles?.includes('spoiler') ? '[spoiler]' : value.text).join('').slice(0, 400) || 'Post sem texto.'}</span>
    </span>}
  </span>
}

export function Comment({ post, follow, lookup, preview }: {
  post: Post; follow?: (quote: Quote) => void; lookup?: (quote: Quote) => Post | undefined
  preview?: (quote: Quote) => void
}) {
  return <div className="comment">{post.comment.map((part, index) => {
    const styles = part.styles?.map(style => 'fmt-' + style).join(' ')
    if (!part.quote || !follow) return styles || part.color || part.backgroundColor || part.href
      ? <span className={[styles, part.href && 'fmt-link'].filter(Boolean).join(' ')} style={{ color: part.color, backgroundColor: part.backgroundColor }}
        title={part.href} key={index}>{part.text}</span> : part.text
    const quote = part.quote
    return <QuoteLink key={index} quote={quote} text={part.text} target={lookup?.(quote)}
      follow={follow} preview={preview} styles={styles} />
  })}</div>
}

export function ThreadPosts({ thread, unread, hidden, favorites, hide, restore, favorite, follow, lookup, preview, viewport, now, quotePost, own, mediaHidden, setMedia, animateGif, reuse, save, onDelete, rainbow, threaded, reveal }: {
  thread: Thread; unread?: number; hidden: Saved[]; favorites: Saved[]
  hide: (item: Saved) => void; restore: (item: Saved) => void; favorite: (item: Saved) => void
  follow: (quote: Quote) => void; lookup: (quote: Quote) => Post | undefined
  quotePost: (post: number, selection?: string) => void; own: PersonalPost[]
  mediaHidden: string[]; setMedia: (keys: string[], hide: boolean) => void; animateGif: boolean
  onDelete: (target: DeletionTarget) => void; rainbow: boolean; threaded: boolean; reveal: number
  reuse: (file: Attachment) => void; save: (file: Attachment) => void
  preview: (quote: Quote) => void; viewport: RefObject<HTMLDivElement | null>; now: number
}) {
  const target: Target = { board: thread.board, threadId: thread.id }
  const hiddenKeys = new Set(hidden.map(savedKey))
  const favoriteKeys = new Set(favorites.map(savedKey))
  const posts = [thread.op, ...thread.replies]
  const mediaHiddenSet = new Set(mediaHidden)
  const ownKeys = new Map(own.filter(post => !post.deleted).map(post => [post.board + ':' + post.postId, post]))
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set())
  const [isolated, setIsolated] = useState<number>()
  useLayoutEffect(() => { setCollapsed(new Set()); setIsolated(undefined) }, [reveal, threaded])
  const structure = threaded ? visibleReplies(thread, collapsed, isolated) : undefined
  const rows = structure?.rows ?? posts.map(post => ({ post, depth: 0, descendants: 0 }))
  const backlinks = new Map<number, number[]>()
  for (const post of posts) {
    for (const part of post.comment) {
      const quote = part.quote
      if (!quote || quote.board !== thread.board || quote.threadId !== thread.id) continue
      const ids = backlinks.get(quote.postId) ?? []
      if (!ids.includes(post.id)) ids.push(post.id)
      backlinks.set(quote.postId, ids)
    }
  }
  return <section className="thread">
    {threaded && <div className="tree-actions">
      <button className="text-link" onClick={() => setCollapsed(new Set(structure!.tree.counts.keys()))}>Recolher ramos</button>
      <button className="text-link" onClick={() => setCollapsed(new Set())}>Expandir ramos</button>
      {isolated !== undefined && <button className="secondary" onClick={() => { setCollapsed(new Set()); setIsolated(undefined) }}>Restaurar fio completo</button>}
    </div>}
    {rows.map(({ post, depth, descendants }) => {
    const item = { target, post: post.id, label: post.subject || post.comment.map(part => part.text).join('').slice(0, 100) || 'Post #' + post.id }
    const isHidden = hiddenKeys.has(savedKey(item))
    const isFavorite = favoriteKeys.has(savedKey(item))
    const ownership = ownKeys.get(thread.board + ':' + post.id)
    const isOwn = !!ownership
    const quotesOwn = !isOwn && post.comment.some(part => part.quote && ownKeys.has(part.quote.board + ':' + part.quote.postId))
    const attachmentKeys = post.attachments.map((file, index) => tabKey(target) + ':' + post.id + ':' + index + ':' + file.url)
    const isOp = post === thread.op
    function cite(button: HTMLButtonElement) {
      const selected = window.getSelection()
      const article = button.closest('article')
      const selection = selected && article?.contains(selected.anchorNode) && article.contains(selected.focusNode)
        ? selected.toString() : undefined
      quotePost(post.id, selection)
    }

    return <article key={post.id} id={postElementId(post.id)} data-post={post.id} tabIndex={-1}
      style={threaded ? { '--depth': Math.min(depth, 5) } as CSSProperties : undefined}
      className={'post' + (depth ? ' tree-post' : '') + (isOp ? ' original-post' : '') + (quotesOwn ? ' quotes-you' : '')}>
      {post.id === unread && <div className="unread-marker">Posts não lidos</div>}
      <header className="post-meta">
        {isOp && <strong className="op">OP</strong>}
        <strong className="post-author">{isHidden ? 'Post oculto' : post.author || 'Anônimo'}</strong>
        {!isHidden && post.authorId && <span className="author-id" title={'Identificador do autor: ' + post.authorId}>ID {post.authorId}</span>}
        {!isHidden ? <button className={'text-link post-number' + (rainbow && repeatedNumber(post.id) ? ' repeating-number' : '')} title={'Citar post #' + post.id}
          aria-label={'Citar post #' + post.id} onMouseDown={event => event.preventDefault()} onClick={event => cite(event.currentTarget)}>#{post.id}</button>
          : <span>#{post.id}</span>}
        {isOwn && <span className="state-label">Você</span>}
        {quotesOwn && <strong className="state-label">Cita você</strong>}
        {!isHidden && post.timestamp !== null && <time title={dates.format(post.timestamp)}
          dateTime={new Date(post.timestamp).toISOString()}>{timeAgo(post.timestamp, now)}</time>}
        {threaded && descendants > 0 && <button className="ghost branch-toggle" aria-expanded={!collapsed.has(post.id)}
          onClick={() => setCollapsed(items => {
            const next = new Set(items)
            if (next.has(post.id)) next.delete(post.id); else next.add(post.id)
            return next
          })}>{collapsed.has(post.id) ? '+ ' + descendants + ' ocultos' : '− ' + descendants + ' respostas'}</button>}
        <div className="post-actions">
          {isHidden ? <button className="text-link" onClick={() => restore(item)}>Restaurar</button> :
            <Menu label={'Ações do post #' + post.id}>{close => <>
              <MenuAction icon="bookmark" onClick={() => { close(); favorite(item) }}>{isFavorite ? 'Remover favorito' : 'Favoritar post'}</MenuAction>
              <MenuAction icon="hidden" onClick={() => { close(); hide(item) }}>Ocultar post</MenuAction>
              {threaded && !isOp && <MenuAction icon="list" onClick={() => { close(); setCollapsed(new Set()); setIsolated(post.id) }}>Isolar cadeia</MenuAction>}
              {ownership && (!isOp || ownership.created) && <MenuAction icon="close" danger onClick={() => {
                close(); onDelete({ board: thread.board, threadId: thread.id, postId: post.id, kind: isOp ? 'thread' : 'post' })
              }}>{isOp ? 'Excluir fio' : 'Excluir post'}</MenuAction>}
              {ownership && !!post.attachments.length && <MenuAction icon="close" danger onClick={() => {
                close(); onDelete({ board: thread.board, threadId: thread.id, postId: post.id, kind: 'attachments' })
              }}>Excluir somente anexos</MenuAction>}
              {attachmentKeys.some(key => !mediaHiddenSet.has(key)) && <MenuAction icon="hidden" onClick={() => { close(); setMedia(attachmentKeys, true) }}>Ocultar anexos</MenuAction>}
              {attachmentKeys.some(key => mediaHiddenSet.has(key)) && <MenuAction icon="refresh" onClick={() => { close(); setMedia(attachmentKeys, false) }}>Restaurar anexos</MenuAction>}
            </>}</Menu>}
        </div>
      </header>
      {!isHidden && <>
        {post.subject && <h2>{post.subject}</h2>}
        {!!post.attachments.length && <div className="attachments">{post.attachments.map((file, index) => mediaHiddenSet.has(attachmentKeys[index])
          ? <button className="text-link" key={attachmentKeys[index]} onClick={() => setMedia([attachmentKeys[index]], false)}>Restaurar {file.name}</button>
          : <Media key={attachmentKeys[index]} file={file} viewport={viewport} animateGif={animateGif}
            hide={() => setMedia([attachmentKeys[index]], true)} reuse={() => reuse(file)} save={() => save(file)} />)}</div>}
        <Comment post={post} follow={follow} lookup={lookup} preview={preview} />
        {!!backlinks.get(post.id)?.length && <div className="backlinks">
          Citado por {backlinks.get(post.id)?.map(id => <Comment key={id}
            post={{ ...post, comment: [{ text: '>>' + id, quote: { board: thread.board, threadId: thread.id, postId: id } }] }}
            follow={follow} lookup={lookup} preview={preview} />)}
        </div>}
      </>}
    </article>
  })}</section>
}
