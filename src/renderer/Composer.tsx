import { ImageSession, EngineSelector, useImageEngine } from './image-engine'
import { Still } from './LibraryPane'
import './picker.css'
import { editMedia, editable } from './open-editor'
import { attachmentLimit, transferredLinks, type Source } from '../shared/internet'
import { lazy, Suspense, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { draftMediaMode, draftWithFormOptions, emptyDraft, extension, hasDraftContent, renamed, type DeletionPasswordSettings, type Draft, type DraftFile, type FormOptions, type PostingEvent, type RenameMode, type RenameRule } from '../shared/composer'
import { parseEmbed } from '../shared/embed'
import { shouldShowFloatingComposer } from '../shared/navigation'
import { MediaViewer, formatBytes } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { defaultRules, importVanillaRules, insertText, previewPieces, quoteText, wrapText, type FormattingRule } from './composer-tools'
import { HideImagesContext, MediaRecoveryContext, tabKey, useDeferredMap, useLocal, type Target } from './state'

const ImagePicker = lazy(()=>import('./ImagePicker.js').then(m=>({default:m.ImagePicker})))
const FolderPicker = lazy(()=>import('./FolderPicker.js').then(m=>({default:m.FolderPicker})))

type TextEntry = { id: string; title: string; text: string; abbreviation?: string }
type Cursor = { start: number; end: number }
type Layout = { x: number; y: number; width: number; height: number; manualHeight?: boolean }
const defaultWidth = 680
const defaultHeight = 440
const previousDefaultRules = JSON.stringify(defaultRules.filter(rule => rule.suffix))
const currentRules = (rules: FormattingRule[]) => JSON.stringify(rules) === previousDefaultRules ? defaultRules : rules
const textEditingKeys = new Set(['a', 'c', 'v', 'x', 'y', 'z'])
export type AttachSource = 'native' | 'library'
type Settings = {
  spell: boolean
  preview: boolean
  source: boolean
  auto: boolean
  rename: RenameRule
  width?: number
  flagChoices?: Record<string, string>
}

const defaults: Settings = {
  spell: false, preview: true, source: false, auto: false,
  rename: { mode: 'original', length: 10 },
}

// O editor embutido e o flutuante observam somente o próprio destino.
// A digitação não precisa passar por App nem pelas abas em segundo plano.
function useDraftStore() {
  const storage = useDeferredMap<Draft | undefined>('drafts')
  const [store] = useState(() => {
    const enabled = (draft: Draft) => draft.noCountry === false || !!draft.flag
    const withoutFlags = (draft: Draft): Draft => ({ ...draft, noCountry: true, flag: '' })
    // Remover autorizações antigas. As próximas escolhas ficam só em memória.
    for (const [key, value] of Object.entries(storage.values)) {
      if (value && enabled(value)) storage.save(key, withoutFlags(value))
    }
    const temporary = new Map<string, Draft>()
    const listeners = new Map<string, Set<() => void>>()
    return {
      get: (key: string) => temporary.get(key) ?? storage.values[key] ?? emptyDraft,
      subscribe(key: string, notify: () => void) {
        const group = listeners.get(key) ?? new Set()
        listeners.set(key, group)
        group.add(notify)
        return () => {
          group.delete(notify)
          if (!group.size) listeners.delete(key)
        }
      },
      save(key: string, value?: Draft) {
        temporary.delete(key)
        if (value && enabled(value)) {
          temporary.set(key, value)
          value = withoutFlags(value)
        }
        storage.save(key, value)
        listeners.get(key)?.forEach(notify => notify())
      },
      flush: storage.flush,
      failed: storage.failed,
      subscribeError: storage.subscribeError,
    }
  })
  return store
}

function useDraft(store: ReturnType<typeof useDraftStore>, key: string) {
  const subscribe = useCallback((notify: () => void) => store.subscribe(key, notify), [store, key])
  return useSyncExternalStore(subscribe, () => store.get(key))
}

type Picker = { key:string; kind:'folder' | 'url' } | { key:string; kind:'internet'; session:ImageSession }

export function useComposer(animateGif=true) {
  const [picker,setPicker] = useState<Picker>()
  const [folderVisit,setFolderVisit] = useState({key:'',path:''})
  useEffect(()=>()=>{ if (picker?.kind==='internet') picker.session.close() },[picker])

  const drafts = useDraftStore()
  const [storedRules, storeRules] = useLocal('formatting', defaultRules)
  const rules = useMemo(() => currentRules(storedRules), [storedRules])
  function setRules(change: FormattingRule[] | ((items: FormattingRule[]) => FormattingRule[])) {
    storeRules(items => typeof change === 'function' ? change(currentRules(items)) : change)
  }
  const [settings, setSettings] = useLocal('composer-settings', defaults)
  const [attachSource, setAttachSource] = useLocal<AttachSource>('attach-source', 'native')
  const [libraryConfigured, setLibraryConfigured] = useState(false)
  const [libraryName, setLibraryName] = useState('')
  const [texts, setTexts] = useLocal<TextEntry[]>('saved-text', [])
  const [textHistory, setTextHistory] = useLocal<string[]>('text-history', [])
  const [storedLayout, setLayout] = useLocal<Layout>('composer-layout', {
    x: Math.max(8, window.innerWidth - defaultWidth - 24), y: 68, width: defaultWidth, height: defaultHeight,
  })
  const layout = storedLayout.width === 355 && storedLayout.height === 325 && !storedLayout.manualHeight
    ? { ...storedLayout, width: defaultWidth, height: defaultHeight } : storedLayout
  const [inlineVisibility, setInlineVisibility] = useLocal<Record<string, boolean>>('composer-inline-visibility', {})
  const [floatingRequests, setFloatingRequests] = useState<Record<string, boolean>>({})
  const [openRequests, setOpenRequests] = useState<Record<string, boolean>>({})
  const [auxFloatingTarget, setAuxFloatingTarget] = useState<Target>()
  const [posts, setPosts] = useState<Record<string, PostingEvent>>({})
  const [options, setOptions] = useState<Record<string, FormOptions>>({})
  const [optionErrors, setOptionErrors] = useState<Record<string, string>>({})
  const boardSubmissions = useRef(new Set<string>())
  const [passwords, setPasswords] = useState<Record<string, string>>({})
  const [passwordSettings, setPasswordSettings] = useState<DeletionPasswordSettings>()
  const cursor = useRef<Record<string, Cursor>>({})
  const focus = useRef<Record<string, boolean>>({})
  const pendingOptions = useRef(new Set<string>())
  const checkedOptions = useRef(new Set<string>())
  const loadedOptions = useRef(options)
  loadedOptions.current = options

  useEffect(() => {
    void request(() => window.chan.deletionPasswordSettings()).then(result => {
      if (result.ok) setPasswordSettings(result.value)
    })
    void request(() => window.chan.libraryStatus?.() ?? Promise.resolve({ ok: true as const, value: { configured: false } })).then(result => {
      if (result.ok) {
        setLibraryConfigured(result.value.configured)
        setLibraryName(result.value.name ?? '')
      }
    })
  }, [])

  function update(key: string, change: (draft: Draft) => Draft) {
    drafts.save(key, change(drafts.get(key)))
  }

  function append(target: Target, files: DraftFile[]) {
    const key = tabKey(target)
    update(key, draft => ({ ...draft, mediaMode: 'file', files: [...draft.files, ...files.map((file, index) => {
      if (!settings.auto || settings.rename.mode === 'manual') return file
      try { return renameFile(file, settings.rename, draft.files.length + index) } catch { return file }
    })].slice(0, 24) }))
  }

  function dismissFloating(key: string) {
    setOpenRequests(previous => previous[key] ? { ...previous, [key]: false } : previous)
    setFloatingRequests(previous => previous[key] ? { ...previous, [key]: false } : previous)
    setAuxFloatingTarget(current => current && tabKey(current) === key ? undefined : current)
  }

  function showFloating(key: string) {
    setFloatingRequests(previous => ({ ...previous, [key]: true }))
  }

  function activate(target: Target, open = true, floatingOnly = false) {
    const key = tabKey(target)
    if (!open) {
      delete focus.current[key]
      setPicker(current => current?.key === key ? undefined : current)
      dismissFloating(key)
      return
    }
    if (floatingOnly) showFloating(key)
    else setOpenRequests(previous => ({ ...previous, [key]: true }))
    setAuxFloatingTarget(floatingOnly ? target : undefined)
    if (floatingOnly && target.threadId !== undefined) dismissFloating(tabKey({ board: target.board }))
    focus.current[key] = true
  }

  function quote(target: Target, id: number, selection?: string, floatingOnly = false) {
    const key = tabKey(target)
    activate(target, true, floatingOnly)
    update(key, draft => {
      // Um clique no número preserva o foco. O evento select pode ainda não
      // ter chegado ou o cursor pode ter mudado sem selecionar caracteres.
      const active = document.activeElement
      const position = !selection && active instanceof HTMLTextAreaElement && active.dataset.draft === key
        ? active.selectionStart : cursor.current[key]?.start
      const start = Math.min(position ?? draft.body.length, draft.body.length)
      const separator = start && draft.body[start - 1] !== '\n' ? '\n' : ''
      const result = insertText(draft.body, start, start, separator + quoteText(id, selection))
      cursor.current[key] = { start: result.start, end: result.end }
      return { ...draft, body: result.body }
    })
  }

  async function loadOptions(target: Target, force = false) {
    const key = tabKey(target)
    if (pendingOptions.current.has(key) || (!force && checkedOptions.current.has(key))) return
    pendingOptions.current.add(key)
    checkedOptions.current.add(key)
    try {
      const result = await request(() => window.chan.formOptions(target, force))
      if (result.ok) {
        setOptions(value => ({ ...value, [key]: result.value }))
        const draft = drafts.get(key)
        const noCountry = result.value.noCountry ? draft.noCountry : true
        const flag = result.value.flags.some(option => option.value === draft.flag) ? draft.flag : ''
        if ((draft.noCountry === false && noCountry) || flag !== draft.flag) {
          drafts.save(key, { ...draft, noCountry, flag })
        }
      }
      setOptionErrors(value => {
        const error = result.ok ? '' : result.error
        return (value[key] ?? '') === error ? value : { ...value, [key]: error }
      })
      return result
    } finally { pendingOptions.current.delete(key) }
  }

  function postingEvent(event: PostingEvent) {
    const key = tabKey(event.target)
    const fromBoard = boardSubmissions.current.has(key)
    if (event.state !== 'progress' && event.state !== 'review') boardSubmissions.current.delete(key)
    setPosts(value => ({ ...value, [key]: event }))
    if (event.state === 'confirmed') {
      setPicker(current=>current?.key===key ? undefined : current)
      const clearSubmitted = () => {
        const current = drafts.get(key)
        const submitted = draftWithFormOptions(current, loadedOptions.current[key])
        const fields = ['body', 'subject', 'email', 'flag', 'embed', 'spoiler', 'mediaMode', 'noCountry'] as const
        if (fields.some(field => submitted[field] !== event.draft[field])
            || JSON.stringify(current.files) !== JSON.stringify(event.draft.files)) {
          // Preservar edições feitas durante o envio, sem repetir a autorização.
          if (current.noCountry === false || current.flag) {
            drafts.save(key, { ...current, noCountry: true, flag: '' })
            drafts.flush()
          }
          return
        }
        const mode = draftMediaMode(current)
        if (mode === 'embed' && current.files.length) drafts.save(key, { ...emptyDraft, mediaMode: 'file', files: current.files, spoiler: current.spoiler })
        else if (mode === 'file' && current.embed.trim()) drafts.save(key, { ...emptyDraft, mediaMode: 'embed', embed: current.embed })
        else drafts.save(key)
        drafts.flush()
        delete cursor.current[key]
      }
      clearSubmitted()
      setPasswords(value => ({ ...value, [key]: '' }))
      dismissFloating(key)
    }
    return fromBoard
  }

  function rememberText(value: string) {
    if (value.trim()) setTextHistory(items => [value, ...items.filter(item => item !== value)].slice(0, 40))
  }

  function resetUnloadedOptions() {
    for (const key of [...checkedOptions.current]) {
      if (!loadedOptions.current[key]) checkedOptions.current.delete(key)
    }
  }

  return {
    picker, setPicker, folderVisit, setFolderVisit, animateGif, drafts, update, append, rules, setRules, settings, setSettings,
    attachSource, setAttachSource, libraryConfigured, setLibraryConfigured, libraryName, setLibraryName,
    texts, setTexts, textHistory, rememberText,
    floatingRequests, openRequests, showFloating, dismissFloating, auxFloatingTarget, setAuxFloatingTarget, inlineVisibility, setInlineVisibility,
    activate, quote, layout, setLayout, options, optionErrors, loadOptions, resetUnloadedOptions, posts, postingEvent, boardSubmissions,
    passwords, setPasswords, passwordSettings, setPasswordSettings, cursor, focus,
  }
}

type ComposerState = ReturnType<typeof useComposer>
export const ComposerContext = createContext<ComposerState | null>(null)
const useDrafts = () => useContext(ComposerContext)!

function renameFile(file: DraftFile, rule: RenameRule, index: number): DraftFile {
  return { ...file, rename: rule, outgoing: renamed(file, rule, index) }
}

const methods: [RenameMode, string][] = [
  ['original', 'Original'], ['manual', 'Manual'], ['numeric', 'Aleatório numérico'],
  ['alphanumeric', 'Aleatório alfanumérico'], ['timestamp', 'Data e hora'], ['sequence', 'Sequencial'],
]

function RenameControls({ rule, onChange, manual = true }: {
  rule: RenameRule; onChange: (rule: RenameRule) => void; manual?: boolean
}) {
  return <div className="compact-controls">
    <label>Método <select value={rule.mode} onChange={event => onChange({ ...rule, mode: event.target.value as RenameMode })}>
      {methods.filter(([mode]) => manual || mode !== 'manual').map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
    </select></label>
    {rule.mode === 'manual' && <label>Nome <input value={rule.name ?? ''} onChange={event => onChange({ ...rule, name: event.target.value })} /></label>}
    {rule.mode !== 'original' && <>
      {['numeric', 'alphanumeric'].includes(rule.mode) && <label>Dígitos <input type="number" min={1} max={48} value={rule.length ?? 10}
        onChange={event => onChange({ ...rule, length: Number(event.target.value) })} /></label>}
      <label>Prefixo <input value={rule.prefix ?? ''} onChange={event => onChange({ ...rule, prefix: event.target.value })} /></label>
      <label>Sufixo <input value={rule.suffix ?? ''} onChange={event => onChange({ ...rule, suffix: event.target.value })} /></label>
    </>}
  </div>
}

function Preview({ body, source }: { body: string; source: boolean }) {
  function render(pieces: ReturnType<typeof previewPieces>): React.ReactNode {
    return pieces.map((piece, index) => {
      if (!piece.kind) return piece.text
      return <span key={index} className={(source ? 'token-' : 'fmt-') + piece.kind}>
        {source && piece.prefix}{piece.parts ? render(piece.parts) : piece.text}{source && piece.suffix}
      </span>
    })
  }
  return <div className="compose-preview" aria-label={source ? 'Sintaxe do post' : 'Prévia aproximada do post'}>{render(previewPieces(body))}</div>
}

function FileList({ target, draft, options, change }: { target: Target; draft: Draft; options?: FormOptions; change: (files: DraftFile[]) => void }) {
  const [batch, setBatch] = useState<RenameRule>({ mode: 'original' })
  const [selection, setPicked] = useState<string[]>([])
  const picked = selection.filter(id=>draft.files.some(file=>file.id===id))
  const [invalid, setInvalid] = useState('')
  const [renaming, setRenaming] = useState<string>()
  const [expanded, setExpanded] = useState<string[]>([])
  const [inspecting, setInspecting] = useState<string>()
  const [inlineName,rename] = useState<string>()
  const dragged = useRef<number | null>(null)
  const [over,setOver] = useState<number>()
  const reorder = draft.files.length>1 && !!options && options.files>1
  const hidden = useContext(HideImagesContext)
  const {animateGif} = useDrafts()
  const current = draft.files.find(file => file.id === inspecting)
  function apply(index: number, rule: RenameRule) {
    const file = draft.files[index]
    try {
      const next = renameFile(file, rule, index)
      setInvalid('')
      change(draft.files.map((entry, position) => position === index ? next : entry))
    } catch (error) {
      setInvalid((error as Error).message)
      change(draft.files.map((entry, position) => position === index ? { ...entry, rename: rule, outgoing: '' } : entry))
    }
  }
  function rotate(index: number, actual: number) {
    const next = [...draft.files]
    ;[next[index], next[actual]] = [next[actual], next[index]]
    change(next)
  }
  if (!draft.files.length) return null
  return <>
    {draft.files.length > 1 && <details><summary>Renomear em lote</summary>
      <RenameControls rule={batch} onChange={setBatch} manual={false} />
      <button onClick={() => {
        try {
          change(draft.files.map((file, index) => !picked.length || picked.includes(file.id) ? renameFile(file, batch, index) : file))
          setInvalid('')
        } catch (error) { setInvalid((error as Error).message) }
      }}>Aplicar a {picked.length ? 'selecionados' : 'todos'}</button>
    </details>}
    {invalid && <p role="alert" className="feedback">{invalid}</p>}
    {draft.files.map((file, index) => {
      const url = 'chan-file://draft/' + file.id
      const ext = file.format ?? extension(file.original)
      const unsupported = !!options?.formats.length && !options.formats.includes(ext)
      const oversized = !!options?.maxBytes && file.size > options.maxBytes
      const dimensions = !!(file.width && file.height && ((options?.maxWidth && file.width > options.maxWidth) ||
        (options?.maxHeight && file.height > options.maxHeight)))
      const name = file.outgoing || file.original
      const item = file.id + ':' + index
      return <div className={'draft-file'+(over===index?' drag-over':'')} key={item}
        onDragOver={e=>{
          if (!reorder || dragged.current===null) return
          e.preventDefault(); e.stopPropagation()
          e.dataTransfer.dropEffect='move'
          setOver(index)
        }}
        onDrop={e=>{
          const from=dragged.current
          if (!reorder || from===null || !draft.files[from] || e.dataTransfer.getData('application/x-sapo-draft')!==draft.files[from].id) return
          e.preventDefault(); e.stopPropagation()
          setOver(undefined); dragged.current=null
          const next=[...draft.files]
          next.splice(index,0,next.splice(from,1)[0])
          change(next)
        }}>
        <div className="draft-file-row" draggable={reorder && !inlineName} onDragStart={e=>{
          dragged.current=index
          e.dataTransfer.effectAllowed='move'
          e.dataTransfer.setData('application/x-sapo-draft',file.id)
        }} onDragEnd={()=>{dragged.current=null;setOver(undefined)}}>
          <input type="checkbox" aria-label={'Selecionar ' + file.original} checked={picked.includes(file.id)}
            onChange={event => setPicked(list => event.target.checked ? [...list, file.id] : list.filter(id => id !== file.id))} />
          {file.mime.startsWith('image/') && file.mime !== 'image/svg+xml' && <button className="draft-thumbnail"
            aria-label={'Inspecionar ' + file.original} aria-expanded={expanded.includes(file.id)}
            onClick={() => setExpanded(items => items.includes(file.id) ? items.filter(id => id !== file.id) : [...items, file.id])}>
            {hidden ? <Icon name="hidden"/> : !animateGif && ['gif','webp'].includes(ext)
              ? <Still src={url} failure={()=>{}}/> : <img draggable={false} src={url} alt="" loading="lazy" />}
          </button>}
          {/^(video|audio)\//.test(file.mime) && <button className="draft-thumbnail" aria-label={'Inspecionar ' + file.original}
            onClick={() => setInspecting(file.id)}><Icon name="media" /></button>}
          <div className="draft-info"><div className="draft-name">
          {inlineName===item ? <input autoFocus defaultValue={name} aria-label="Nome de saída"
            onFocus={e=>e.target.setSelectionRange(0,name.lastIndexOf('.')>0?name.lastIndexOf('.'):name.length)}
            onKeyDown={e=>{
              if (e.key==='Enter') e.currentTarget.blur()
              if (e.key==='Escape') { e.currentTarget.value=name; e.currentTarget.blur() }
            }}
            onBlur={e=>{
              if (e.target.value!==name || file.outgoing==='') apply(index,{mode:'manual',name:e.target.value})
              rename(undefined)
            }}/> : <strong title={name+(name!==file.original?' · '+file.original:'')+' · Clique duas vezes para renomear'}
              onDoubleClick={()=>{setRenaming(undefined);rename(item)}}>{name}</strong>}
          <Menu label={'Ações de ' + file.original}>{close => <>
            {editable(file.mime) && <MenuAction icon="cut" onClick={() => {
              close()
              editMedia({ target, input: { kind: 'draft', id: file.id }, replace: file.id })
            }}>Editar</MenuAction>}
            {editable(file.mime) && file.mime.startsWith('video/') && <MenuAction icon="cut" onClick={() => {
              close()
              editMedia({gif:true, target, input:{kind:'draft',id:file.id}, replace:file.id})
            }}>Converter em GIF</MenuAction>}
            <MenuAction icon="media" onClick={() => { close(); setInspecting(file.id) }}>Inspecionar em tamanho completo</MenuAction>
            {/^image\/(?!svg)/.test(file.mime) && <MenuAction icon="folder" onClick={async () => {
              close()
              const result = await request(() => window.chan.saveDraftImage(file.id))
              if (!result.ok) setInvalid(result.error)
            }}>Salvar na /b/ folder</MenuAction>}
            <MenuAction icon="edit" onClick={() => { close(); setRenaming(file.id) }}>Nome de saída</MenuAction>
            {index > 0 && <MenuAction icon="arrow" onClick={() => { close(); rotate(index, index - 1) }}>Mover para cima</MenuAction>}
            {index < draft.files.length - 1 && <MenuAction icon="down" onClick={() => { close(); rotate(index, index + 1) }}>Mover para baixo</MenuAction>}
            <MenuAction icon="close" danger onClick={() => { close(); change(draft.files.filter((_, position) => position !== index)) }}>Remover do rascunho</MenuAction>
          </>}</Menu>
          </div>
          <small>{formatBytes(file.size)} · {ext.toUpperCase() || 'Formato desconhecido'}{file.width && file.height ? ' · ' + file.width + '×' + file.height : ''}</small>
          </div>
        </div>
        {expanded.includes(file.id) && <button className="draft-expanded" aria-label={'Recolher ' + file.original}
          onClick={() => setExpanded(items => items.filter(id => id !== file.id))}
          onKeyDown={event => { if (event.key === 'Escape') setExpanded(items => items.filter(id => id !== file.id)) }}>
          <img src={url} alt={file.original} />
        </button>}
        {(unsupported || oversized || dimensions || file.outgoing === '') && <small className="feedback" role="alert">
          {unsupported ? 'Formato fora da lista da board. ' : ''}{oversized ? 'Excede o limite por arquivo. ' : ''}
          {dimensions ? 'Excede as dimensões da board. ' : ''}{file.outgoing === '' ? 'Corrija o nome antes de revisar.' : ''}
        </small>}
        {renaming === file.id && <div className="rename-fields">
          <RenameControls rule={file.rename ?? { mode: 'original', name: file.original }} onChange={rule => apply(index, rule)} />
          {file.rename && ['numeric', 'alphanumeric'].includes(file.rename.mode) && <button onClick={() => apply(index, file.rename!)}>Gerar outro nome</button>}
          <button onClick={() => apply(index, { mode: 'original' })}>Restaurar original</button>
          <button className="ghost" onClick={() => setRenaming(undefined)}>Concluir</button>
        </div>}
      </div>
    })}
    {current && <MediaViewer file={{ ...current, name: current.outgoing || current.original, url: 'chan-file://draft/' + current.id }}
      close={() => setInspecting(undefined)} />}
  </>
}

function TextLibrary({ insert }: { insert: (text: string) => void }) {
  const state = useDrafts()
  const [search, setSearch] = useState('')
  const [entry, setEntry] = useState<TextEntry>({ id: '', title: '', text: '' })
  const match = search.toLocaleLowerCase('pt-BR')
  return <details><summary>Textos salvos e histórico</summary>
    <div className="compact-controls">
      <input aria-label="Buscar textos salvos" placeholder="Buscar texto" value={search} onChange={event => setSearch(event.target.value)} />
      <input aria-label="Título do texto salvo" placeholder="Título" value={entry.title} onChange={event => setEntry({ ...entry, title: event.target.value })} />
      <input aria-label="Abreviação" placeholder="Abreviação + Tab" value={entry.abbreviation ?? ''} onChange={event => setEntry({ ...entry, abbreviation: event.target.value.trim() })} />
    </div>
    <textarea aria-label="Conteúdo do texto salvo" value={entry.text} onChange={event => setEntry({ ...entry, text: event.target.value })} />
    <button disabled={!entry.title.trim() || !entry.text.trim()} onClick={() => {
      const next = { ...entry, id: entry.id || crypto.randomUUID() }
      state.setTexts(items => [...items.filter(item => item.id !== next.id), next])
      setEntry({ id: '', title: '', text: '' })
    }}>Salvar texto</button>
    {state.texts.filter(item => [item.title, item.text, item.abbreviation].join(' ').toLocaleLowerCase('pt-BR').includes(match)).map(item =>
      <div className="compact-controls" key={item.id}><button onClick={() => insert(item.text)}>{item.title}</button>
        <button onClick={() => setEntry(item)}>Editar</button>
        <button onClick={() => state.setTexts(list => list.filter(value => value.id !== item.id))}>Excluir</button></div>)}
    {!!state.textHistory.length && <details><summary>Histórico pessoal de texto</summary>
      {state.textHistory.filter(value => value.toLocaleLowerCase('pt-BR').includes(match)).slice(0, 20)
        .map(value => <button key={value} onClick={() => insert(value)}>{value.slice(0, 70)}</button>)}
    </details>}
  </details>
}

function onToolbar(rule: FormattingRule, index: number) {
  return rule.toolbar ?? index < 5
}

function Rules() {
  const state = useDrafts()
  const [json, setJson] = useState('')
  const [message, setMessage] = useState('')
  return <details><summary>Atalhos e regras de formatação</summary>
    {state.rules.map((rule, index) => {
      const change = (next: Partial<FormattingRule>) => state.setRules(items => items.map((item, i) => i === index ? { ...item, ...next } : item))
      return <div className="compact-controls" key={index}>
        <input aria-label="Nome da regra" value={rule.label} onChange={event => change({ label: event.target.value })} />
        <input aria-label="Prefixo" placeholder="Prefixo" value={rule.prefix} onChange={event => change({ prefix: event.target.value })} />
        <input aria-label="Sufixo" placeholder="Sufixo" value={rule.suffix} onChange={event => change({ suffix: event.target.value })} />
        <input aria-label="Tecla Ctrl ou Cmd" placeholder="Tecla" maxLength={1} value={rule.key} onChange={event => change({ key: event.target.value })} />
        <label><input type="checkbox" aria-label={'Exibir ' + rule.label + ' na barra'} checked={onToolbar(rule, index)}
          onChange={event => change({ toolbar: event.target.checked })} /> Na barra</label>
        <label><input type="checkbox" checked={rule.multiline} onChange={event => change({ multiline: event.target.checked })} /> Bloco</label>
        <label><input type="checkbox" checked={rule.line} onChange={event => change({ line: event.target.checked })} /> Linha inteira</label>
        <button onClick={() => state.setRules(items => items.filter((_, i) => i !== index))}>Remover</button>
      </div>
    })}
    <button onClick={() => state.setRules(items => [...items, { label: 'Nova regra', prefix: '', suffix: '', key: '', multiline: false, line: false }])}>Adicionar regra</button>
    <button onClick={() => state.setRules(defaultRules)}>Restaurar padrões</button>
    <details><summary>Importar regras personalizadas do site</summary>
      <label>JSON de formatText_rules <textarea value={json} maxLength={30000} onChange={event => setJson(event.target.value)} /></label>
      <button className="secondary" disabled={!json.trim()} onClick={() => {
        try {
          const imported = importVanillaRules(json)
          state.setRules(current => [...current, ...imported.filter(rule => !current.some(existing =>
            existing.prefix === rule.prefix && existing.suffix === rule.suffix && existing.label === rule.label))])
          setMessage('Regras importadas. Os atalhos já existentes têm prioridade.')
          setJson('')
        } catch (error) { setMessage(error instanceof SyntaxError ? 'JSON inválido.' : (error as Error).message) }
      }}>Importar regras</button>
      {message && <p role="status">{message}</p>}
    </details>
  </details>
}

export function ComposerSettings() {
  const [engine,setEngine] = useImageEngine()
  const state = useDrafts()
  const [notice, setNotice] = useState('')
  const [defaultPassword, setDefaultPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)
  const passwordSettings = state.passwordSettings
  async function changeDefaultPassword(value: string) {
    setSavingPassword(true)
    const result = await request(() => window.chan.setDefaultDeletionPassword(value))
    setSavingPassword(false)
    if (!result.ok) {
      setNotice(result.error)
      return
    }
    state.setPasswordSettings(result.value)
    setDefaultPassword('')
    setNotice(!value ? 'Senha padrão removida.' : result.value.defaultPassword === 'session'
      ? 'Senha padrão definida para esta sessão.' : 'Senha padrão guardada.')
  }
  function setSettingsWidth(value: string) {
    const number = Number(value)
    if (value && Number.isFinite(number)) state.setSettings({ ...state.settings, width: number })
  }
  return <>
    <section className="settings-group"><h2>Publicação</h2>
      <label className="setting-row">Pesquisa de imagens <EngineSelector engine={engine} select={setEngine}/></label>
      <label className="setting-row">Largura do compositor
        <input type="number" min={540} max={1100} step={20} value={state.settings.width ?? 800}
          onChange={event => setSettingsWidth(event.target.value)} />
      </label>
      <label className="setting-row">Correção ortográfica em português <input type="checkbox" checked={state.settings.spell}
        onChange={event => state.setSettings({ ...state.settings, spell: event.target.checked })} /></label>
      <label className="setting-row">Senha padrão de exclusão
        <input type="password" autoComplete="new-password" maxLength={18} value={defaultPassword}
          placeholder={passwordSettings?.defaultPassword === 'saved' ? 'Senha configurada' : undefined}
          disabled={savingPassword} onChange={event => setDefaultPassword(event.target.value)} />
      </label>
      <p className="muted">Usada nas novas publicações deste perfil. Em Opções do post, você pode informar outra senha.</p>
      {passwordSettings?.secure === false && <p className="muted">Chaveiro indisponível. As senhas desta sessão serão perdidas ao reiniciar o aplicativo. Use uma senha que você conheça se quiser excluir depois.</p>}
      {passwordSettings?.defaultPassword === 'session' && <p className="muted">A senha padrão atual vale até reiniciar o aplicativo ou trocar de perfil.</p>}
      <button type="button" className="secondary" disabled={savingPassword || !defaultPassword}
        onClick={() => void changeDefaultPassword(defaultPassword)}>Salvar senha padrão</button>
      <button type="button" className="secondary" disabled={savingPassword || passwordSettings?.defaultPassword === 'none' && passwordSettings.secure}
        onClick={() => void changeDefaultPassword('')}>Remover senha padrão</button>
      {notice && <p role="status">{notice}</p>}
    </section>
    <section className="settings-group"><h2>Nomes de anexos</h2>
      <label className="setting-row">Renomear novos anexos automaticamente <input type="checkbox" checked={state.settings.auto}
        onChange={event => state.setSettings({ ...state.settings, auto: event.target.checked })} /></label>
      <RenameControls rule={state.settings.rename} manual={false}
        onChange={rename => state.setSettings({ ...state.settings, rename })} />
    </section>
    <section className="settings-group"><h2>Formatação</h2>
      <label className="setting-row">Preferir prévia ao mudar a visualização <input type="checkbox" checked={state.settings.preview}
        onChange={event => state.setSettings({ ...state.settings, preview: event.target.checked })} /></label>
      <label className="setting-row">Preferir visualização de sintaxe <input type="checkbox" checked={state.settings.source}
        onChange={event => state.setSettings({ ...state.settings, source: event.target.checked })} /></label>
      <Rules />
    </section>
  </>
}

type EditorProps = {
  target: Target
  openLibrary: () => void
  boardReply?: boolean
  blocked?: string
}

function Editor({ target, openLibrary, visible, boardReply, blocked }: EditorProps & { visible: boolean }) {
  const state = useDrafts()
  const key = tabKey(target)
  const draft = useDraft(state.drafts, key)
  const [notice, setNotice] = useState('')
  const [working, setWorking] = useState(false)
  const [url, setUrl] = useState('')
  const [view, setView] = useState<'write' | 'preview' | 'syntax'>('write')
  const [extra, setExtra] = useState<'options' | 'texts' | 'limits'>()
  const area = useRef<HTMLTextAreaElement>(null)
  const options = state.options[key]
  const status = state.posts[key]
  const update = (values: Partial<Draft>) => state.update(key, value => ({ ...value, ...values }))
  const email = options?.email ?? []
  const showCountry = draft.noCountry === false
  const preferredFlag = state.settings.flagChoices?.[target.board]
  const prefersIntegratedLibrary = state.attachSource === 'library' && state.libraryConfigured

  const picker = state.picker?.key===key ? state.picker : undefined
  function closePicker() { state.setPicker(current=>current===picker ? undefined : current) }
  async function pick(kind:Picker['kind']) {
    if (picker?.kind===kind) return closePicker()
    setExtra(undefined)
    setNotice('')
    reject(undefined)
    if (kind==='folder' && !state.libraryConfigured) {
      const result = await request(()=>window.chan.chooseLibrary())
      if (!result.ok) return setNotice(result.error)
      if (!result.value) return
      state.setLibraryConfigured(true)
      state.setLibraryName(result.value)
    }
    if (kind==='folder') state.setFolderVisit(visit=>visit.key===key ? visit : {key,path:''})
    state.setPicker(kind==='internet' ? {key,kind,session:new ImageSession()} : {key,kind})
  }

  function chooseFlag(flag: string) {
    update({ flag })
    if (flag) state.setSettings({ ...state.settings, flagChoices: { ...state.settings.flagChoices, [target.board]: flag } })
  }
  const mediaMode = draftMediaMode(draft)
  const fileMode = mediaMode === 'file'
  const activeEmbed = !fileMode && draft.embed.trim()
  const invalidEmbed = !!activeEmbed && (!options?.embed || !parseEmbed(draft.embed))
  const hasFiles = fileMode && draft.files.length > 0
  const missingContent = !draft.body.trim() && !hasFiles && !activeEmbed
  const invalidFileName = fileMode && draft.files.some(file => file.outgoing === '')
  const overLimit = fileMode && draft.files.some((file, index) => !!attachmentLimit(file, draft.files.slice(0, index), options))
  useEffect(() => {
    if (visible && state.focus.current[key] && view !== 'write') {
      setView('write')
      return
    }
    if (visible && state.focus.current[key] && area.current) {
      const selection = state.cursor.current[key] ?? { start: draft.body.length, end: draft.body.length }
      state.focus.current[key] = false
      area.current.focus({ preventScroll: true })
      area.current.setSelectionRange(selection.start, selection.end)
      state.cursor.current[key] = selection
    }
  })
  function rememberCursor(input: HTMLTextAreaElement) {
    // Selecionar uma passagem no post pode zerar a seleção do textarea no Chromium.
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.anchorNode?.parentElement?.closest('.post')) return
    state.cursor.current[key] = { start: input.selectionStart, end: input.selectionEnd }
  }
  const position = () => area.current && area.current === document.activeElement
    ? { start: area.current.selectionStart, end: area.current.selectionEnd }
    : state.cursor.current[key] ?? { start: draft.body.length, end: draft.body.length }
  function apply(result: { body: string; start: number; end: number }) {
    state.cursor.current[key] = { start: result.start, end: result.end }
    state.focus.current[key] = true
    update({ body: result.body })
  }
  const insert = (value: string) => apply(insertText(draft.body, position().start, position().end, value))
  const format = (rule: FormattingRule) => apply(wrapText(draft.body, position().start, position().end, rule))

  const [rejected, reject] = useState<DraftFile>()
  function accept(files: DraftFile[]) {
    const current = [...state.drafts.get(key).files]
    const accepted: DraftFile[] = []
    for (const file of files) {
      const reason = attachmentLimit(file, current, state.options[key])
      if (reason) { setNotice(file.original + ' · ' + reason); reject(file); continue }
      accepted.push(file)
      current.push(file)
    }
    if (accepted.length) state.append(target, accepted)
  }
  async function internet(sources: Source[]) {
    setNotice('')
    reject(undefined)
    const result = await request(() => window.chan.importImages({ target }, sources))
    if (!result.ok) setNotice(result.error)
  }
  function transfer(data: DataTransfer, drop: boolean) {
    const files = [...data.files]
    const urls = transferredLinks(data.getData('text/html'), data.getData('text/uri-list') || data.getData('text/plain'), drop)
    if (urls.length && !files.some(file => file.type === 'image/gif')) void importLinks(urls)
    else if (files.length) void addFiles(files)
    else return false
    return true
  }
  async function importLinks(urls: string[]) {
    if (urls.length > 24) { setNotice('Selecione até 24 arquivos.'); return }
    const external: string[] = []
    for (const link of urls) {
      if (!/^https:\/\/(?:www\.)?1500chan\.org\//i.test(link)) { external.push(link); continue }
      const result = await request(() => window.chan.importAttachment(link))
      if (result.ok) accept([result.value])
      else setNotice(result.error)
    }
    if (external.length) await internet(external)
  }
  async function chooseNativeAttachments() {
    setNotice('')
    reject(undefined)
    const result = await request(() => window.chan.chooseAttachments())
    if (result.ok) accept(result.value)
    else setNotice(result.error)
  }

  async function addFiles(files: File[]) {
    setNotice('')
    if (files.length > 24) { setNotice('Selecione até 24 arquivos.'); return }
    for (const file of files) {
      if (file.size > 64 * 1024 * 1024) { setNotice('Um anexo excede 64 MiB.'); continue }
      const name = file.name || 'imagem-colada.png'
      const bytes = await file.arrayBuffer()
      if (/^image\/(png|jpeg|gif|bmp|webp|avif)$/.test(file.type)) {
        await internet([{ name, bytes }])
        continue
      }
      const result = await request(() => window.chan.addAttachment(name, bytes))
      if (result.ok) accept([result.value])
      else setNotice(result.error)
    }
  }

  const formError = boardReply && state.optionErrors[key]
  const disabled = (options?.subject && draft.subject.length > (options.subjectLimit ?? 100)) || !!blocked || (boardReply && (!options || !!formError)) || working || status?.state === 'progress'
    || overLimit || invalidFileName || invalidEmbed || missingContent
  async function review(direct = true) {
    if (disabled) return
    if (state.boardSubmissions.current.has(key)) {
      setNotice('Já há uma publicação em andamento para este fio.')
      return
    }
    if (boardReply) state.boardSubmissions.current.add(key)
    setWorking(true)
    setNotice('')
    state.rememberText(draft.body)
    const submitted = draftWithFormOptions(draft, options)
    const result = await request(() => direct
      ? window.chan.publishPost(target, submitted, state.passwords[key] ?? '')
      : window.chan.reviewPost(target, submitted, state.passwords[key] ?? ''))
    setWorking(false)
    if (!result.ok) {
      state.boardSubmissions.current.delete(key)
      setNotice(result.error)
    }
  }

  const needsVerification = /verifica|captcha/i.test((formError || '') + notice + (status && 'message' in status ? status.message : ''))
  const otherFormats = state.rules.filter((rule, index) => !onToolbar(rule, index))
  const marks: Record<string, string> = { Negrito: 'B', Itálico: 'I', Sublinhado: 'U', Riscado: 'S', Spoiler: '◐' }

  return <div className="composer-body"
    onDragOver={event => { if (fileMode && event.dataTransfer.types.some(t => ['Files', 'text/uri-list', 'text/html', 'text/plain'].includes(t))) event.preventDefault() }}
    onDrop={event => { if (fileMode && transfer(event.dataTransfer, true)) event.preventDefault() }}>
    <div className="editor-scroll">
      {options?.subject !== false && <label className="subject-field">
        <input placeholder="Título (opcional)" aria-label="Título (opcional)" maxLength={options?.subjectLimit ?? 100} value={draft.subject}
          onChange={event => update({ subject: event.target.value })} />
        {draft.subject.length > (options?.subjectLimit ?? 100) && <small role="alert">Máximo de {options?.subjectLimit} caracteres.</small>}
      </label>}
      <div className="editor">
        <div className="editor-toolbar">
          <div className="format-buttons">{state.rules.filter(onToolbar).map((rule, index) => <button key={index} className="icon-button format-mark"
            aria-label={rule.label} title={rule.label + (rule.key && !textEditingKeys.has(rule.key.toLowerCase()) ? ' · Ctrl ou Cmd + ' + rule.key.toUpperCase() : '')}
            onMouseDown={event => event.preventDefault()} onClick={() => format(rule)}>{marks[rule.label] ?? (rule.label || '?').slice(0, 2)}</button>)}
            {otherFormats.length > 0 && <Menu label="Outros formatos">{close => otherFormats.map((rule, index) =>
              <MenuAction key={index} onClick={() => { close(); format(rule) }}>{rule.label}</MenuAction>)}</Menu>}
          </div>
          <div className="editor-views">
            <button className="ghost" aria-pressed={view === 'write'} onClick={() => setView('write')}>Escrever</button>
            <button className="ghost" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Prévia</button>
            <Menu label="Visualização do texto" icon="text">{close => <>
              <MenuAction onClick={() => { close(); setView('preview') }}>Ver prévia</MenuAction>
              <MenuAction onClick={() => { close(); setView('syntax') }}>Ver sintaxe</MenuAction>
              <MenuAction onClick={() => {
                close()
                setView(state.settings.source ? 'syntax' : state.settings.preview ? 'preview' : 'write')
              }}>Usar visualização preferida</MenuAction>
            </>}</Menu>
          </div>
        </div>
        <textarea aria-label="Comentário" className="compose-text" data-draft={key} hidden={view !== 'write'} placeholder="Escreva seu post…" ref={area} lang="pt-BR" spellCheck={state.settings.spell} value={draft.body}
          onChange={event => update({ body: event.target.value })}
          onSelect={event => rememberCursor(event.currentTarget)} onBlur={event => rememberCursor(event.currentTarget)}
          onPaste={event => {
            if (fileMode && transfer(event.clipboardData, false)) event.preventDefault() }}
          onKeyDown={event => {
            const shortcut = event.key.toLowerCase()
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !textEditingKeys.has(shortcut)) {
              const rule = state.rules.find(value => value.key && value.key.toLowerCase() === shortcut)
              if (rule) { event.preventDefault(); format(rule) }
            }
            if (event.key === 'Tab' && !event.shiftKey) {
              const { start } = position()
              const abbreviation = /([^\s]+)$/.exec(draft.body.slice(0, start))?.[1]
              const snippet = abbreviation && state.texts.find(item => item.abbreviation === abbreviation)
              if (snippet && abbreviation) {
                event.preventDefault()
                apply(insertText(draft.body, start - abbreviation.length, start, snippet.text))
              }
            }
          }} />
        {view !== 'write' && (draft.body ? <Preview body={draft.body} source={view === 'syntax'} />
          : <p className="compose-preview muted">Escreva algo para visualizar.</p>)}
      </div>

      <div className="composer-tools">
        {fileMode && (!options || options.files > 0) && <>
          <button className="secondary action attach-trigger" title={prefersIntegratedLibrary ? 'Anexar da /b/ folder' : 'Selecionar arquivos do computador'}
            onClick={()=>prefersIntegratedLibrary ? void pick('folder') : void chooseNativeAttachments()}>
            <Icon name={prefersIntegratedLibrary?'rail-media':'clip'}/>Anexar{draft.files.length > 0 && <small>{draft.files.length}</small>}
          </button>
          <button className="ghost action picker-trigger" title={prefersIntegratedLibrary?'Arquivos do computador':'/b/ folder'}
            aria-label={prefersIntegratedLibrary?'Arquivos do computador':'/b/ folder'} aria-pressed={!prefersIntegratedLibrary && picker?.kind==='folder'}
            onClick={()=>prefersIntegratedLibrary ? void chooseNativeAttachments() : void pick('folder')}>
            <Icon name={prefersIntegratedLibrary?'clip':'rail-media'}/><span>{prefersIntegratedLibrary?'Computador':'/b/ folder'}</span>
          </button>
          <button className="ghost action picker-trigger search-trigger" title="Buscar na internet"
            aria-label="Buscar na internet" aria-pressed={picker?.kind==='internet'} onClick={()=>void pick('internet')}>
            <Icon name="internet"/><span>Internet</span>
          </button>
          <button className="ghost action picker-trigger" title="URL direta" aria-label="URL direta"
            aria-pressed={picker?.kind==='url'} onClick={()=>void pick('url')}><Icon name="link"/><span>URL</span></button>
        </>}
        {(options?.embed || !fileMode) && <button className="post-toggle" aria-pressed={!fileMode}
          onClick={()=>{ closePicker(); update({mediaMode:fileMode?'embed':'file'}) }}>{fileMode?'Embutir':'Arquivo'}</button>}
        {fileMode && (!options || options.files > 0) && (draft.files.length > 1
          ? <Menu label="Editar mídia" icon="cut">{close => <>
            {draft.files.filter(file => editable(file.mime)).map(file => <MenuAction key={file.id} onClick={() => {
              close()
              editMedia({ target, input: { kind: 'draft', id: file.id }, replace: file.id })
            }}>{file.mime.startsWith('image/') && <img width="32" height="28" style={{ objectFit: 'contain' }} src={'chan-file://draft/' + file.id} alt="" />}
              {file.outgoing ?? file.original} · {file.width && file.height ? file.width + '×' + file.height + ' · ' : ''}{formatBytes(file.size)}</MenuAction>)}
            <MenuAction icon="plus" onClick={() => { close(); editMedia({target}) }}>Editar nova mídia</MenuAction>
          </>}</Menu>
          : <button className="icon-button" title="Editar mídia" aria-label="Editar mídia" onClick={() => {
            const file = draft.files[0]
            editMedia(file && editable(file.mime) ? {target, input: {kind:'draft', id:file.id}, replace:file.id} : {target})
          }}><Icon name="cut" /></button>)}
        <Menu label="Opções do compositor" icon="rail-settings">{close => <>
          <MenuAction icon="text" onClick={() => { close(); closePicker(); setExtra('texts') }}>Textos salvos e histórico</MenuAction>
          <MenuAction icon="settings" onClick={() => { close(); closePicker(); setExtra('options') }}>Opções do post</MenuAction>
          <MenuAction icon="external" onClick={() => { close(); void review(false) }}>Revisar no site oficial</MenuAction>
          <MenuAction icon="filter" onClick={() => { close(); closePicker(); setExtra('limits'); void state.loadOptions(target, true).then(result => {
            if (result && !result.ok) setNotice(result.error)
          }) }}>Formatos e limites</MenuAction>
        </>}</Menu>
        {email.includes('sage') && <button className="post-toggle" aria-pressed={draft.email === 'sage'}
          title="Sage: responder sem subir o fio" onClick={() => update({ email: draft.email === 'sage' ? '' : 'sage' })}>
          {draft.email === 'sage' ? '✓ ' : ''}Sage
        </button>}
        {fileMode && options?.spoiler && <button className="post-toggle" aria-pressed={draft.spoiler}
          title="Usar o spoiler nativo do site nos anexos" onClick={() => update({ spoiler: !draft.spoiler })}>
          {draft.spoiler ? '✓ ' : ''}Spoiler
        </button>}
        {options?.noCountry && <button className="post-toggle" aria-pressed={showCountry}
          title="Exibir a bandeira automática do site"
          onClick={() => update({ noCountry: showCountry })}>
          {showCountry ? '✓ ' : ''}{options.flags.length ? 'Bandeira automática' : 'Estadobolas'}
        </button>}
        {!!options?.flags.length && <div className="flag-picker">
          <button className="post-toggle" aria-pressed={!!draft.flag}
            title={draft.flag ? 'Desativar Estadobolas' : 'Ativar a última opção de Estadobolas'}
            onClick={event => {
              const choice = options.flags.find(flag => flag.value === preferredFlag) ?? (options.flags.length === 1 ? options.flags[0] : undefined)
              if (draft.flag || choice) chooseFlag(draft.flag ? '' : choice!.value)
              else event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click()
            }}>{draft.flag ? '✓ ' + (options.flags.find(option => option.value === draft.flag)?.label || 'Estadobolas') : 'Estadobolas'}</button>
          <Menu label="Selecionar Estadobolas" icon="down">{close => <>
            <MenuAction onClick={() => { close(); chooseFlag('') }}>Sem Estadobolas</MenuAction>
            {options.flags.map(flag => <MenuAction key={flag.value} onClick={() => { close(); chooseFlag(draft.flag === flag.value ? '' : flag.value) }}>
              {draft.flag === flag.value ? '✓ ' : ''}{flag.label}
            </MenuAction>)}
          </>}</Menu>
        </div>}
        <small className="character-count">{Array.from(draft.body).length} caracteres</small>
      </div>

      <Suspense fallback={<small role="status">Abrindo…</small>}>
        {fileMode && visible && picker?.kind==='internet' && <ImagePicker target={target} session={picker.session}
        animate={state.animateGif} close={closePicker}/>}
        {fileMode && visible && picker?.kind==='folder' && <FolderPicker key={key} target={target} accept={accept}
        path={state.folderVisit.key===key ? state.folderVisit.path : ''}
        navigate={path=>state.setFolderVisit({key,path})}
        available={Math.min(24,options?.files??24)-draft.files.length} manager={openLibrary} close={closePicker} animate={state.animateGif}/>}
      </Suspense>
      {fileMode && visible && picker?.kind==='url' && <form className="media-picker picker-bar" onSubmit={e=>{
        e.preventDefault()
        if (url.trim()) { void importLinks([url.trim()]); setUrl(''); closePicker() }
      }}>
        <button type="button" className="icon-button" title="Voltar aos anexos" aria-label="Voltar aos anexos" onClick={closePicker}><Icon name="back"/></button>
        <input autoFocus type="url" autoComplete="off" aria-label="URL do anexo" placeholder="URL direta da imagem ou do anexo" value={url}
          onKeyDown={e=>{ if (e.key==='Escape') closePicker() }} onChange={e=>setUrl(e.target.value)}/>
        <button className="secondary" disabled={!url.trim()}>Importar anexo</button>
      </form>}
      {fileMode ? <FileList target={target} draft={draft} options={options} change={files => update({ files })} />
        : <label className="embed-field">Link da mídia
          <input type="url" value={draft.embed} maxLength={120} placeholder="YouTube ou Vocaroo"
            onChange={event => update({ embed: event.target.value })} />
        </label>}
      {extra && <section className="composer-extra">
        <header><strong>{extra === 'texts' ? 'Textos' : extra === 'limits' ? 'Formatos e limites' : 'Opções do post'}</strong>
          <button className="icon-button" aria-label="Fechar opções do compositor" onClick={() => setExtra(undefined)}><Icon name="close" /></button></header>
        {extra === 'texts' && <><TextLibrary insert={insert} /><button className="text-link" disabled={!draft.body.trim()}
          onClick={() => { state.rememberText(draft.body); setNotice('Texto guardado no histórico.') }}>Guardar rascunho no histórico</button></>}
        {extra === 'options' && <div className="compose-fields">
          {email.some(mode => mode !== 'sage') && <label>Modo do site
            <select value={email.includes(draft.email) ? draft.email : ''} onChange={event => update({ email: event.target.value })}>
              <option value="">Normal</option>{email.map(value => <option key={value} value={value}>{value === 'nonoko' ? 'Nonoko · voltar à board' : value === 'noko' ? 'Noko · permanecer no fio' : 'Sage'}</option>)}
            </select>
          </label>}
          {(options?.password ?? true) && <label>Senha de exclusão <input type="password" autoComplete="off" maxLength={18}
            placeholder={state.passwordSettings && state.passwordSettings.defaultPassword !== 'none' ? 'Usar senha padrão' : 'Gerar senha'}
            value={state.passwords[key] ?? ''} onChange={event => state.setPasswords(value => ({ ...value, [key]: event.target.value }))} /></label>}
          {state.passwordSettings?.secure === false && options?.password && <small>Sem chaveiro, a senha fica em memória até fechar o aplicativo ou trocar de perfil. Para excluir depois, informe uma senha que você possa recuperar.</small>}
        </div>}
        {extra === 'limits' && (options ? <p className="muted">{options.files} anexos
          {options.maxBytes ? ' · ' + (options.maxBytes / 1024 ** 2).toFixed(2) + ' MiB por arquivo' : ''}
          {options.maxWidth && options.maxHeight ? ' · ' + options.maxWidth + ' × ' + options.maxHeight + ' px' : ''}
          {options.formats.length ? ' · ' + options.formats.join(', ') : ''}</p> : <p className="muted">Limites indisponíveis.</p>)}
      </section>}
      {invalidEmbed && <p className="inline-warning" role="alert">{options?.embed
        ? 'Informe um link válido do YouTube ou Vocaroo.'
        : options ? 'A board não oferece incorporação de mídia. Selecione Arquivo para continuar.' : 'Aguardando os recursos do formulário oficial.'}</p>}
      {overLimit && <p className="inline-warning" role="alert">Há anexos fora dos limites da board.</p>}
      {status?.state === 'progress' && <p role="status"><progress value={status.percent} max={100} /> {status.percent}% no site oficial</p>}
      {status && 'message' in status && <p className="inline-warning" role="status">{status.message}</p>}
      {notice && <p className="inline-warning" role="status">{notice}
        {rejected && editable(rejected.mime) && ([undefined,'board','convert'] as const).map(adjustment=>
          <button key={adjustment??'edit'} className="text-link" onClick={()=>{
            editMedia({target, input:{kind:'draft', id:rejected.id}, adjustment})
            setNotice(''); reject(undefined)
          }}>{adjustment==='board'?'Ajustar ao limite da board':adjustment==='convert'?'Converter para formato compatível':'Abrir no editor'}</button>)}
        {rejected?.mime.startsWith('image/') && <button className="text-link" onClick={async () => {
          const saved = await request(() => window.chan.saveDraftImage(rejected.id))
          setNotice(saved.ok ? saved.value ? 'Salvo como ' + saved.value : '' : saved.error)
          reject(undefined)
        }}>Salvar na /b/ folder</button>}
        {rejected && <button className="text-link" onClick={()=>{ setNotice('');reject(undefined) }}>Cancelar</button>}
      </p>}
    </div>
    <footer className="composer-footer">
      {blocked ? <span className="reply-blocked" role="alert">{blocked} Rascunho mantido.</span>
        : formError && <span className="reply-blocked" role="alert">{formError}{' '}
          <button className="text-link" onClick={() => void state.loadOptions(target, true)}>Tentar novamente</button>
        </span>}
      {needsVerification && <span>O site solicitou verificação.</span>}
      {needsVerification && <button className="text-link" onClick={() => void request(() => window.chan.verification()).then(result => { if (!result.ok) setNotice(result.error) })}>Abrir verificação</button>}
      <button className="primary action" disabled={disabled} onClick={() => void review()}>
        {working ? 'Preparando…' : status?.state === 'progress' ? 'Publicando…' : 'Publicar'}
      </button>
    </footer>
  </div>
}

export function AuxiliaryComposer(props: EditorProps) {
  const state = useDrafts()
  const key = tabKey(props.target)
  if (!state.floatingRequests[key]) return null
  return <FloatingComposer {...props} />
}

function FloatingComposer({ target, openLibrary, boardReply, blocked }: EditorProps) {
  const state = useDrafts()
  const floatingElement = useRef<HTMLDivElement>(null)
  const frame = useRef<Layout>(state.layout)
  frame.current = state.layout
  const isReply = target.threadId !== undefined
  const autoHeight = isReply && !state.layout.manualHeight && state.layout.height === defaultHeight
  const height = autoHeight ? `var(--reply-height, ${defaultHeight}px)` : `${state.layout.height}px`

  const mediaRevision = useContext(MediaRecoveryContext)
  useEffect(() => {
    if (!blocked) void state.loadOptions(target)
  }, [target.board, target.threadId, mediaRevision, blocked])

  useEffect(() => {
    const node = floatingElement.current
    if (!node) return
    const observer = new ResizeObserver(() => {
      // O redimensionador nativo escreve px no estilo inline. A altura automática
      // e os limites do painel estreito afetam somente o tamanho calculado.
      const width = parseFloat(node.style.width)
      const height = parseFloat(node.style.height) || frame.current.height
      if (width && (width !== frame.current.width || height !== frame.current.height)) {
        const updated = { ...frame.current, width, height, manualHeight: frame.current.manualHeight || height !== frame.current.height }
        frame.current = updated
        state.setLayout(updated)
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [state.setLayout])

  return <div className={'composer-float' + (isReply ? ' quick-reply' : '')} ref={floatingElement} role="region" aria-label={isReply ? 'Resposta rápida' : 'Novo fio flutuante'}
    style={{
      left: `clamp(8px, ${state.layout.x}px, calc(100vw - min(${state.layout.width}px, 100vw - 16px) - 8px))`,
      top: `clamp(8px, ${state.layout.y}px, calc(100vh - min(max(${height}, var(--picker-min, 0px)), 88vh) - ${isReply ? 46 : 8}px))`,
      width: state.layout.width, height,
    }}>
    <header className="float-handle" onPointerDown={event => {
      if ((event.target as HTMLElement).closest('button')) return
      const handle = event.currentTarget
      const node = floatingElement.current
      if (!node || getComputedStyle(node).resize === 'none') return
      const start = { x: event.clientX, y: event.clientY }
      const rect = node.getBoundingClientRect()
      handle.setPointerCapture(event.pointerId)
      const drag = (move: PointerEvent) => {
        const updated = {
          ...frame.current,
          x: Math.max(8, Math.min(window.innerWidth - 220, Math.round(rect.left + move.clientX - start.x))),
          y: Math.max(8, Math.min(window.innerHeight - 64, Math.round(rect.top + move.clientY - start.y))),
        }
        frame.current = updated
        state.setLayout(updated)
      }
      handle.addEventListener('pointermove', drag)
      handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', drag), { once: true })
    }}>
      <strong>{boardReply ? `Respondendo ao fio #${target.threadId} em /${target.board}/`
        : isReply ? 'Resposta rápida · /' + target.board + '/ #' + target.threadId : 'Novo fio · /' + target.board + '/'}</strong>
      <button className="icon-button" title="Minimizar rascunho" aria-label="Minimizar rascunho" onClick={() => state.activate(target, false)}><Icon name="minimize" /></button>
      <button className="icon-button" title="Fechar e manter rascunho" aria-label="Fechar e manter rascunho" onClick={() => state.activate(target, false)}><Icon name="close" /></button>
    </header>
    <Editor target={target} visible openLibrary={openLibrary} boardReply={boardReply} blocked={blocked} />
  </div>
}

export function ComposerPair({ target, active, viewport, openLibrary, defaultOpen, blocked }: EditorProps & {
  active: boolean; viewport: RefObject<HTMLDivElement | null>; defaultOpen?: boolean
}) {
  const state = useDrafts()
  const mediaRevision = useContext(MediaRecoveryContext)
  const key = tabKey(target)
  const isReply = target.threadId !== undefined
  const draft = useDraft(state.drafts, key)
  const hasContent = hasDraftContent(draft)
  const embedded = state.inlineVisibility[key] ?? defaultOpen ?? isReply
  const setEmbedded = (visible: boolean) => state.setInlineVisibility(previous => ({ ...previous, [key]: visible }))
  const [inView, setInView] = useState(true)
  const sentinel = useRef<HTMLDivElement>(null)
  const requested = !!state.openRequests[key]
  const { board, threadId } = target

  const auxiliary = state.auxFloatingTarget
  const otherFloating = auxiliary && (auxiliary.threadId === undefined
    ? tabKey(auxiliary) !== key : !isReply && auxiliary.board === board)
  const showFloating = active && !otherFloating && !!state.floatingRequests[key]

  useLayoutEffect(() => {
    if (!active || !requested) return
    const panel = viewport.current?.getBoundingClientRect()
    const form = sentinel.current?.getBoundingClientRect()
    const visible = panel && form && form.top < panel.bottom && form.bottom > panel.top
    state.dismissFloating(key)
    if (shouldShowFloatingComposer({ active, requested, embeddedVisible: !!visible && !showFloating })) state.showFloating(key)
    else setEmbedded(true)
  }, [active, key, requested, showFloating, viewport])

  useEffect(() => {
    const root = viewport.current
    if (!active || !root || !sentinel.current) return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { root })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [active, viewport])

  useEffect(() => {
    if (active && !blocked && (embedded || showFloating)) void state.loadOptions({ board, threadId })
  }, [active, blocked, board, embedded, mediaRevision, showFloating, threadId])

  return <section className="composer-inline" ref={sentinel} style={{ maxWidth: Math.min(1100, Math.max(540, state.settings.width ?? 800)) }}>
    <header className="composer-heading">
      <strong>{isReply ? 'Responder ao fio' : 'Criar fio em /' + board + '/'}</strong>
      <div className="composer-heading-actions">
        {hasContent && !embedded && <small className="draft-indicator">Rascunho</small>}
        <button className="ghost action" aria-expanded={embedded} onClick={() => {
          if (!embedded) state.setAuxFloatingTarget(undefined)
          state.dismissFloating(key)
          setEmbedded(!embedded)
        }}>
          <Icon name={embedded ? 'minimize' : 'plus'} />{embedded ? 'Recolher' : 'Abrir formulário'}
        </button>
      </div>
    </header>
    {embedded && <Editor target={target} blocked={blocked} visible={active && inView && !showFloating} openLibrary={openLibrary} />}
    {showFloating && <FloatingComposer target={target} openLibrary={openLibrary} blocked={blocked} />}
  </section>
}
