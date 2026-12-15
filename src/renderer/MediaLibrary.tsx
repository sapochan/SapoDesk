import { useEffect, useRef, useState } from 'react'
import type { DraftFile, LocalEntry } from '../shared/composer'
import { extension, mimeByExtension } from '../shared/composer'
import { MediaViewer } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { useLocal } from './state'

function VideoThumbnail({ url }: { url: string }) {
  const element = useRef<HTMLVideoElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!element.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect() }
    })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [])
  return <video ref={element} src={visible ? url : undefined} muted preload="metadata" onLoadedMetadata={event => {
    const node = event.currentTarget
    if (Number.isFinite(node.duration) && node.duration > 0) node.currentTime = Math.min(node.duration / 2, 0.4)
  }} />
}

export function MediaLibrary({ close, add, folder, setFolder, destination, onConfigured }: {
  close: () => void; add: (files: DraftFile[]) => void; folder: string; setFolder: (folder: string) => void; destination?: string
  onConfigured?: (name: string) => void
}) {
  const [rows, setRows] = useState<LocalEntry[]>([])
  const [viewing, setViewing] = useState<string>()
  const [root, setRoot] = useState('')
  const [rootId, setRootId] = useState('')
  const [more, setMore] = useState(false)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useLocal('library-sort', 'name')
  const [thumbSize, setThumbSize] = useLocal('library-thumb-size', 140)
  const [tagFilter, setTagFilter] = useState('')
  const [tags, setTags] = useLocal<Record<string, string[]>>('library-tags', {})
  const [used, setUsed] = useLocal<Record<string, { count: number; date: number }>>('library-usage', {})
  const [picked, setPicked] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [newFolder, setNewFolder] = useState('')
  const [creating, setCreating] = useState(false)
  const [changing, setChanging] = useState<{ path: string; name: string }>()
  const [duplicates, setDuplicates] = useState<string[][]>()
  const [pending, setPending] = useState(false)
  const folderKey = (path: string) => rootId + ':' + path

  async function page(offset: number, alive = () => true) {
    setPending(true)
    const prefix = rootId + ':'
    const useRank = sort === 'recent' || sort === 'used' ? Object.entries(used).filter(([key]) => key.startsWith(prefix))
      .sort(([, a], [, b]) => sort === 'recent' ? b.date - a.date : b.count - a.count)
      .map(([key]) => key.slice(prefix.length)) : undefined
    const wantedTags = tagFilter ? Object.entries(tags).filter(([key, values]) => key.startsWith(prefix)
      && values.some(tag => tag.toLocaleLowerCase('pt-BR').includes(tagFilter.toLocaleLowerCase('pt-BR'))))
      .map(([key]) => key.slice(prefix.length)) : undefined
    const result = await request(() => window.chan.listLibrary(folder, offset, search, sort, useRank, wantedTags))
    if (!alive()) return
    setPending(false)
    if (result.ok) {
      setRoot(result.value.root)
      setRootId(result.value.rootId)
      setRows(value => offset ? [...value, ...result.value.entries] : result.value.entries)
      setMore(result.value.more)
    } else {
      setRows([])
      setNotice(result.error)
      setMore(false)
    }
  }

  const filteringRoot = sort === 'recent' || sort === 'used' || tagFilter ? rootId : ''
  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => {
      setRows([])
      setDuplicates(undefined)
      setPicked([])
      void page(0, () => alive)
    }, 180)
    return () => { alive = false; clearTimeout(timer) }
  }, [folder, filteringRoot, search, sort, tagFilter, tags, used, revision])

  async function attach(paths: string[]) {
    if (!paths.length || !destination) return
    setPending(true)
    const result = await request(() => window.chan.attachLibrary(paths))
    setPending(false)
    if (!result.ok) { setNotice(result.error); return }
    setUsed(value => {
      const next = { ...value }
      for (const path of paths) {
        const key = folderKey(path)
        next[key] = { count: (value[key]?.count ?? 0) + 1, date: Date.now() }
      }
      return next
    })
    add(result.value)
    close()
  }

  const shown = rows
  const viewable = shown.filter(entry => entry.preview)
  const index = viewable.findIndex(entry => entry.relative === viewing)
  const viewed = viewable[index]

  async function chooseFolder() {
    const result = await request(() => window.chan.chooseLibrary())
    if (result.ok && result.value) {
      setFolder('')
      setRootId('')
      setNotice('')
      setRevision(value => value + 1)
      onConfigured?.(result.value)
    } else if (!result.ok) setNotice(result.error)
  }
  const parents = folder ? folder.split('/') : []

  return <section className="manager library">
    <header className="toolbar">
      <h1>/b/ folder</h1>
      <button className="ghost" onClick={close}>Voltar ao leitor</button>
    </header>
    <div className="content">
      <div className="library-toolbar">
        <nav aria-label="Caminho da pasta" className="breadcrumbs">
          <button className="text-link" onClick={() => root ? setFolder('') : void chooseFolder()}><Icon name="folder" />{root || 'Escolher pasta'}</button>
          {parents.map((part, index) => <span key={index}><Icon name="next" />
            <button className="text-link" aria-current={index === parents.length - 1 ? 'page' : undefined}
              onClick={() => setFolder(parents.slice(0, index + 1).join('/'))}>{part}</button>
          </span>)}
        </nav>
        <button className="primary action" disabled={!destination || pending || !picked.length} onClick={() => void attach(picked)}>
          <Icon name="attach" />Anexar{picked.length ? ' (' + picked.length + ')' : ''}
        </button>
        <Menu label="Ações da pasta">{closeMenu => <>
          <MenuAction icon="folder" onClick={() => { closeMenu(); void chooseFolder() }}>Escolher pasta</MenuAction>
          {root && <>
            <MenuAction icon="plus" onClick={() => { closeMenu(); setCreating(true) }}>Criar subpasta</MenuAction>
            <MenuAction icon="external" onClick={() => {
              closeMenu(); void request(() => window.chan.openLibrary(folder)).then(result => { if (!result.ok) setNotice(result.error) })
            }}>Abrir no gerenciador</MenuAction>
            <MenuAction icon="search" onClick={async () => {
              closeMenu(); setPending(true)
              const result = await request(() => window.chan.libraryDuplicates(folder))
              setPending(false)
              if (result.ok) setDuplicates(result.value)
              else setNotice(result.error)
            }}>Verificar duplicados</MenuAction>
          </>}
        </>}</Menu>
      </div>
      <div className="library-search">
        <div className="search-field"><Icon name="search" /><input aria-label="Buscar por nome" placeholder="Buscar arquivos"
          value={search} onChange={event => setSearch(event.target.value)} /></div>
        <select aria-label="Ordenação dos arquivos" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="name">Nome</option><option value="size">Tamanho</option><option value="date">Modificação</option>
          <option value="recent">Uso recente</option><option value="used">Frequência de uso</option>
        </select>
        <div className="segmented" role="group" aria-label="Tamanho das miniaturas">
          <button type="button" className="icon-button" title="Diminuir miniaturas" aria-label="Diminuir miniaturas"
            disabled={thumbSize <= 96} onClick={() => setThumbSize(size => Math.max(96, size - 22))}><Icon name="minimize" /></button>
          <button type="button" className="icon-button" title="Aumentar miniaturas" aria-label="Aumentar miniaturas"
            disabled={thumbSize >= 240} onClick={() => setThumbSize(size => Math.min(240, size + 22))}><Icon name="plus" /></button>
        </div>
        <Menu label="Filtrar arquivos" icon="filter">{() => <div className="menu-fields">
          <label>Etiqueta <input aria-label="Filtrar por etiqueta" value={tagFilter} onChange={event => setTagFilter(event.target.value)} /></label>
        </div>}</Menu>
        {tagFilter && <button className="ghost" onClick={() => setTagFilter('')}>{tagFilter} <Icon name="close" /></button>}
        {destination ? <small className="muted library-destination">Rascunho {destination}</small>
          : <small className="muted library-destination">Abra uma board ou fio para anexar.</small>}
      </div>
      {creating && <form className="compact-controls" onSubmit={async event => {
        event.preventDefault()
        const result = await request(() => window.chan.createFolder(folder, newFolder.trim()))
        if (result.ok) { setNewFolder(''); setCreating(false); setRevision(value => value + 1) } else setNotice(result.error)
      }}>
        <input autoFocus aria-label="Nome da nova subpasta" placeholder="Nome da subpasta" value={newFolder} onChange={event => setNewFolder(event.target.value)} />
        <button className="secondary" type="submit" disabled={!newFolder.trim()}>Criar</button>
        <button className="ghost" type="button" onClick={() => setCreating(false)}>Cancelar</button>
      </form>}
      {duplicates && <div className="feedback" role="status">
        {duplicates.length ? 'Arquivos idênticos nesta pasta' : 'Nenhum duplicado nesta pasta.'}
        {duplicates.map((group, index) => <div key={index}>{group.join(' · ')}</div>)}
      </div>}
      {notice && <p className="feedback" role="status">{notice}</p>}
      {!shown.length && !pending && root && <p className="muted">Nenhum arquivo nesta visualização.</p>}
      <div className="library-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))` }}>{shown.map(entry => {
        const selected = picked.includes(entry.relative)
        return <article key={entry.relative} className={'library-file' + (selected ? ' selected-file' : '')}>
          {entry.directory ? <button className="library-folder" onClick={() => { setNotice(''); setFolder(entry.relative) }}>
            <span className="library-thumbnail"><Icon name="folder" /></span><strong>{entry.name}</strong>
          </button> : <>
            {entry.preview ? <button className="library-inspect" aria-label={'Inspecionar ' + entry.name}
              onClick={() => setViewing(entry.relative)}>
              <span className="library-thumbnail">
                {['webm', 'mp4', 'ogv'].includes(extension(entry.name))
                  ? <VideoThumbnail url={entry.preview} />
                  : <img src={entry.preview} alt="" loading="lazy" />}
              </span>
            </button> : <span className="library-thumbnail"><Icon name="text" /></span>}
            <button className="library-select" aria-label={'Selecionar ' + entry.name} aria-pressed={selected} onClick={() =>
              setPicked(value => selected ? value.filter(path => path !== entry.relative) : [...value, entry.relative])}>
              {selected && <span className="selection-mark" aria-hidden="true">✓</span>}
              <strong title={entry.name}>{entry.name}</strong>
              <small>{(entry.size / 1024).toFixed(1)} KiB · {extension(entry.name).toUpperCase() || 'Arquivo'}</small>
            </button>
            <div className="library-file-actions"><Menu label={'Ações de ' + entry.name}>{closeMenu => <>
              {destination && !pending && <MenuAction icon="attach" onClick={() => { closeMenu(); void attach([entry.relative]) }}>Anexar arquivo</MenuAction>}
              <MenuAction icon="edit" onClick={() => { closeMenu(); setChanging({ path: entry.relative, name: entry.name }) }}>Renomear no disco…</MenuAction>
              <form className="menu-fields" onSubmit={event => {
                event.preventDefault()
                const input = new FormData(event.currentTarget).get('tags')
                setTags(value => ({ ...value, [folderKey(entry.relative)]: String(input ?? '').split(',').map(tag => tag.trim()).filter(Boolean) }))
                closeMenu()
              }}>
                <label>Etiquetas<input name="tags" aria-label={'Etiquetas de ' + entry.name} placeholder="Separar por vírgula"
                  defaultValue={(tags[folderKey(entry.relative)] ?? []).join(', ')} /></label>
                <button type="submit" className="secondary">Salvar etiquetas</button>
              </form>
            </>}</Menu></div>
          {changing?.path === entry.relative && <div className="compact-controls">
            <input aria-label="Novo nome no disco" value={changing.name} onChange={event => setChanging({ ...changing, name: event.target.value })} />
            <button onClick={async () => {
              const result = await request(() => window.chan.renameLibrary(entry.relative, changing.name))
              if (!result.ok) { setNotice(result.error); return }
              const before = folderKey(entry.relative), after = folderKey(result.value)
              if (before !== after) {
                setTags(value => { const next = { ...value, [after]: value[before] ?? [] }; delete next[before]; return next })
                setUsed(value => { const next = { ...value }; if (value[before]) next[after] = value[before]; delete next[before]; return next })
              }
              setChanging(undefined)
              setRevision(value => value + 1)
            }}>Confirmar no disco</button>
            <button onClick={() => setChanging(undefined)}>Cancelar</button>
          </div>}
        </>}
        </article>
      })}</div>
      {viewed?.preview && <MediaViewer file={{ name: viewed.name, url: viewed.preview,
        mime: mimeByExtension[extension(viewed.name)] ?? '', size: viewed.size }} close={() => setViewing(undefined)}
        first={index === 0} last={index === viewable.length - 1}
        move={direction => setViewing(viewable[index + direction]?.relative ?? viewing)}
        actions={destination && <button className="secondary" onClick={() => void attach([viewed.relative])}>Anexar</button>} />}
      {more && <button disabled={pending} onClick={() => void page(rows.length)}>Carregar mais</button>}
      {pending && <p role="status" className="muted">Carregando…</p>}
    </div>
  </section>
}
