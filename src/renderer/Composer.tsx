import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react'
import { emptyDraft, extension, renamed, type Draft, type DraftFile, type FormOptions, type PostingEvent, type RenameMode, type RenameRule } from '../shared/composer'
import { MediaViewer, formatBytes } from './MediaViewer'
import { Icon, Menu, MenuAction } from './ui'
import { request } from './Panel'
import { defaultRules, importVanillaRules, insertText, previewPieces, quoteText, wrapText, type FormattingRule } from './composer-tools'
import { MediaRecoveryContext, tabKey, useLocal, type Target } from './state'

type TextEntry = { id: string; title: string; text: string; abbreviation?: string }
type Cursor = { start: number; end: number }
type Layout = { x: number; y: number; width: number; height: number }
type Settings = { spell: boolean; preview: boolean; source: boolean; remember: boolean; auto: boolean; rename: RenameRule; width?: number; flagChoices?: Record<string, string> }

const defaults: Settings = { spell: false, preview: true, source: false, remember: true, auto: false,
  rename: { mode: 'original', length: 10 } }

export function useComposer() {
  const [drafts, setDrafts] = useLocal<Record<string, Draft>>('drafts', {})
  const [rules, setRules] = useLocal('formatting', defaultRules)
  const [settings, setSettings] = useLocal('composer-settings', defaults)
  const [texts, setTexts] = useLocal<TextEntry[]>('saved-text', [])
  const [textHistory, setTextHistory] = useLocal<string[]>('text-history', [])
  const [layout, setLayout] = useLocal<Layout>('composer-layout', { x: Math.max(8, window.innerWidth - 450), y: 75, width: 425, height: 340 })
  const [floating, setFloating] = useState<Record<string, boolean>>({})
  const [posts, setPosts] = useState<Record<string, PostingEvent>>({})
  const [options, setOptions] = useState<Record<string, FormOptions>>({})
  const [passwords, setPasswords] = useState<Record<string, string>>({})
  const [secure, setSecure] = useState(false)
  const cursor = useRef<Record<string, Cursor>>({})
  const focus = useRef<Record<string, boolean>>({})
  const pendingOptions = useRef(new Set<string>())
  const checkedOptions = useRef(new Set<string>())
  const loadedOptions = useRef(options)
  loadedOptions.current = options

  useEffect(() => { void request(() => window.chan.passwordAvailable()).then(result => setSecure(result.ok && result.value)) }, [])

  function update(key: string, change: (draft: Draft) => Draft) {
    setDrafts(value => ({ ...value, [key]: change(value[key] ?? emptyDraft) }))
  }

  function append(target: Target, files: DraftFile[]) {
    const key = tabKey(target)
    update(key, draft => ({ ...draft, files: [...draft.files, ...files.map((file, index) => {
      if (!settings.auto || settings.rename.mode === 'manual') return file
      try { return renameFile(file, settings.rename, draft.files.length + index) } catch { return file }
    })].slice(0, 24) }))
  }

  function activate(target: Target, open = true) {
    setFloating(previous => ({ ...previous, [tabKey(target)]: open }))
    if (open) focus.current[tabKey(target)] = true
  }

  function quote(target: Target, id: number, selection?: string) {
    const key = tabKey(target)
    activate(target)
    update(key, draft => {
      const { start, end } = cursor.current[key] ?? { start: draft.body.length, end: draft.body.length }
      const separator = start && draft.body[start - 1] !== '\n' ? '\n' : ''
      const result = insertText(draft.body, start, end, separator + quoteText(id, selection))
      cursor.current[key] = result
      return { ...draft, body: result.body }
    })
  }

  async function loadOptions(target: Target, force = false) {
    const key = tabKey(target)
    if (pendingOptions.current.has(key) || (!force && checkedOptions.current.has(key))) return
    pendingOptions.current.add(key)
    checkedOptions.current.add(key)
    try {
      const result = await request(() => window.chan.formOptions(target))
      if (result.ok) setOptions(value => ({ ...value, [key]: result.value }))
      return result
    } finally { pendingOptions.current.delete(key) }
  }

  function postingEvent(event: PostingEvent) {
    const key = tabKey(event.target)
    setPosts(value => ({ ...value, [key]: event }))
    if (event.state === 'confirmed') {
      setDrafts(value => {
        const current = value[key] ?? emptyDraft
        const fields = ['body', 'subject', 'email', 'flag', 'embed', 'spoiler'] as const
        if (fields.some(field => current[field] !== event.draft[field])
            || JSON.stringify(current.files) !== JSON.stringify(event.draft.files)) return value
        const next = { ...value }
        delete next[key]
        return next
      })
      setPasswords(value => ({ ...value, [key]: '' }))
      activate(event.target, false)
    }
  }
  function rememberText(value: string) {
    if (value.trim()) setTextHistory(items => [value, ...items.filter(item => item !== value)].slice(0, 40))
  }
  function resetUnloadedOptions() {
    for (const key of [...checkedOptions.current]) {
      if (!loadedOptions.current[key]) checkedOptions.current.delete(key)
    }
  }

  return { drafts, update, append, rules, setRules, settings, setSettings, texts, setTexts, textHistory, rememberText,
    floating, activate, quote, layout, setLayout, options, loadOptions, resetUnloadedOptions, posts, postingEvent, passwords, setPasswords,
    secure, cursor, focus }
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

function FileList({ draft, options, change }: { draft: Draft; options?: FormOptions; change: (files: DraftFile[]) => void }) {
  const [batch, setBatch] = useState<RenameRule>({ mode: 'original' })
  const [picked, setPicked] = useState<string[]>([])
  const [invalid, setInvalid] = useState('')
  const [renaming, setRenaming] = useState<string>()
  const [expanded, setExpanded] = useState<string[]>([])
  const [inspecting, setInspecting] = useState<string>()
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
      return <div className="draft-file" key={file.id + ':' + index}>
        <div className="draft-file-row">
          <input type="checkbox" aria-label={'Selecionar ' + file.original} checked={picked.includes(file.id)}
            onChange={event => setPicked(list => event.target.checked ? [...list, file.id] : list.filter(id => id !== file.id))} />
          {file.mime.startsWith('image/') && file.mime !== 'image/svg+xml' && <button className="draft-thumbnail"
            aria-label={'Inspecionar ' + file.original} aria-expanded={expanded.includes(file.id)}
            onClick={() => setExpanded(items => items.includes(file.id) ? items.filter(id => id !== file.id) : [...items, file.id])}>
            <img src={url} alt="" loading="lazy" />
          </button>}
          {/^(video|audio)\//.test(file.mime) && <button className="draft-thumbnail" aria-label={'Inspecionar ' + file.original}
            onClick={() => setInspecting(file.id)}><Icon name="media" /></button>}
          <span title={file.original}><strong>{file.outgoing ?? file.original}</strong>
            <small>{formatBytes(file.size)} · {ext.toUpperCase() || 'Formato desconhecido'}{file.width && file.height ? ' · ' + file.width + '×' + file.height : ''}</small></span>
          <Menu label={'Ações de ' + file.original}>{close => <>
            <MenuAction icon="media" onClick={() => { close(); setInspecting(file.id) }}>Inspecionar em tamanho completo</MenuAction>
            <MenuAction icon="edit" onClick={() => { close(); setRenaming(file.id) }}>Nome de saída</MenuAction>
            {index > 0 && <MenuAction icon="arrow" onClick={() => { close(); rotate(index, index - 1) }}>Mover para cima</MenuAction>}
            {index < draft.files.length - 1 && <MenuAction icon="down" onClick={() => { close(); rotate(index, index + 1) }}>Mover para baixo</MenuAction>}
            <MenuAction icon="close" danger onClick={() => { close(); change(draft.files.filter((_, position) => position !== index)) }}>Remover do rascunho</MenuAction>
          </>}</Menu>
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
  const state = useDrafts()
  const [notice, setNotice] = useState('')
  function setSettingsWidth(value: string) {
    const number = Number(value)
    if (value && Number.isFinite(number)) state.setSettings({ ...state.settings, width: number })
  }
  return <>
    <section className="settings-group"><h2>Publicação</h2>
      <label className="setting-row">Largura do compositor
        <input type="number" min={560} max={1100} step={20} value={state.settings.width ?? 820}
          onChange={event => setSettingsWidth(event.target.value)} />
      </label>
      <label className="setting-row">Correção ortográfica em português <input type="checkbox" checked={state.settings.spell}
        onChange={event => state.setSettings({ ...state.settings, spell: event.target.checked })} /></label>
      {state.secure && <>
        <label className="setting-row">Lembrar senha de exclusão <input type="checkbox" checked={state.settings.remember}
          onChange={event => state.setSettings({ ...state.settings, remember: event.target.checked })} /></label>
        <button className="secondary" onClick={async () => {
          const result = await request(() => window.chan.forgetPassword())
          if (result.ok) { state.setPasswords({}); state.setSettings({ ...state.settings, remember: false }); setNotice('Senha guardada removida.') }
          else setNotice(result.error)
        }}>Esquecer senha guardada</button>
      </>}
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

function Editor({ target, openLibrary, visible }: { target: Target; openLibrary: () => void; visible: boolean }) {
  const state = useDrafts()
  const key = tabKey(target)
  const draft = state.drafts[key] ?? emptyDraft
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
  const preferredFlag = state.settings.flagChoices?.[target.board]
  function chooseFlag(flag: string) {
    update({ flag })
    if (flag) state.setSettings({ ...state.settings, flagChoices: { ...state.settings.flagChoices, [target.board]: flag } })
  }
  const overLimit = !!options && (draft.files.length > options.files || draft.files.some(file => {
    const format = file.format ?? extension(file.original)
    return (options.formats.length && !options.formats.includes(format)) || (!!options.maxBytes && file.size > options.maxBytes)
      || (!!options.maxWidth && !!file.width && file.width > options.maxWidth)
      || (!!options.maxHeight && !!file.height && file.height > options.maxHeight)
  }))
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
    }
  })
  const position = () => state.cursor.current[key] ?? { start: draft.body.length, end: draft.body.length }
  function apply(result: { body: string; start: number; end: number }) {
    state.cursor.current[key] = result
    state.focus.current[key] = true
    update({ body: result.body })
  }
  const insert = (value: string) => apply(insertText(draft.body, position().start, position().end, value))
  const format = (rule: FormattingRule) => apply(wrapText(draft.body, position().start, position().end, rule))

  async function addFiles(files: File[]) {
    setNotice('')
    const added: DraftFile[] = []
    for (const file of files.slice(0, Math.max(0, 24 - draft.files.length))) {
      if (file.size > 64 * 1024 * 1024) { setNotice('Um anexo excede 64 MiB.'); continue }
      const name = file.name || 'imagem-colada.png'
      const bytes = await file.arrayBuffer()
      const result = await request(() => window.chan.addAttachment(name, bytes))
      if (result.ok) added.push(result.value)
      else setNotice(result.error)
    }
    if (added.length) state.append(target, added)
  }

  async function review(direct = true) {
    if (working || status?.state === 'progress' || overLimit || draft.files.some(file => file.outgoing === '')
        || (!draft.body.trim() && !draft.files.length && !draft.embed.trim())) return
    setWorking(true)
    setNotice('')
    state.rememberText(draft.body)
    const result = await request(() => direct
      ? window.chan.publishPost(target, draft, state.passwords[key] ?? '', state.settings.remember && state.secure)
      : window.chan.reviewPost(target, draft, state.passwords[key] ?? '', state.settings.remember && state.secure))
    setWorking(false)
    if (!result.ok) setNotice(result.error)
  }

  const needsVerification = /verifica|captcha/i.test(notice + (status && 'message' in status ? status.message : ''))
  const marks: Record<string, string> = { Negrito: 'B', Itálico: 'I', Sublinhado: 'U', Riscado: 'S', Spoiler: '◐' }

  return <div className="composer-body"
    onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
    onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); void addFiles([...event.dataTransfer.files]) } }}>
    <div className="editor-scroll">
      <label className="subject-field"><span>Assunto</span><input placeholder="Opcional" maxLength={100} value={draft.subject}
        onChange={event => update({ subject: event.target.value })} /></label>
      <div className="editor">
        <div className="editor-toolbar">
          <div className="format-buttons">{state.rules.slice(0, 5).map((rule, index) => <button key={index} className="icon-button format-mark"
            aria-label={rule.label} title={rule.label + (rule.key ? ' · Ctrl ou Cmd + ' + rule.key.toUpperCase() : '')}
            onMouseDown={event => event.preventDefault()} onClick={() => format(rule)}>{marks[rule.label] ?? (rule.label || '?').slice(0, 2)}</button>)}
            {state.rules.length > 5 && <Menu label="Outros formatos">{close => state.rules.slice(5).map((rule, index) =>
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
    <textarea aria-label="Comentário" className="compose-text" hidden={view !== 'write'} placeholder="Escreva seu post…" ref={area} lang="pt-BR" spellCheck={state.settings.spell} value={draft.body}
      onChange={event => update({ body: event.target.value })}
      onSelect={event => { state.cursor.current[key] = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd } }}
      onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void addFiles([...event.clipboardData.files]) } }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
          const rule = state.rules.find(value => value.key && value.key.toLowerCase() === event.key.toLowerCase())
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
        <button className="secondary action" onClick={async () => {
          const result = await request(() => window.chan.chooseAttachments())
          if (result.ok) state.append(target, result.value)
          else setNotice(result.error)
        }}><Icon name="attach" />Anexar{draft.files.length > 0 && <small>{draft.files.length}</small>}</button>
        <Menu label="Opções do compositor">{close => <>
          <MenuAction icon="media" onClick={() => { close(); openLibrary() }}>Pasta de mídia</MenuAction>
          <MenuAction icon="text" onClick={() => { close(); setExtra('texts') }}>Textos salvos e histórico</MenuAction>
          <MenuAction icon="settings" onClick={() => { close(); setExtra('options') }}>Opções do post</MenuAction>
          <MenuAction icon="external" onClick={() => { close(); void review(false) }}>Revisar no site oficial</MenuAction>
          <MenuAction icon="filter" onClick={() => { close(); setExtra('limits'); void state.loadOptions(target, true).then(result => {
            if (result && !result.ok) setNotice(result.error)
          }) }}>Formatos e limites</MenuAction>
        </>}</Menu>
        {email.includes('sage') && <button className="post-toggle" aria-pressed={draft.email === 'sage'}
          title="Sage: responder sem subir o fio" onClick={() => update({ email: draft.email === 'sage' ? '' : 'sage' })}>
          {draft.email === 'sage' ? '✓ ' : ''}Sage
        </button>}
        {(options?.spoiler || draft.spoiler) && <button className="post-toggle" aria-pressed={draft.spoiler}
          title="Usar o spoiler nativo do site nos anexos" onClick={() => update({ spoiler: !draft.spoiler })}>
          {draft.spoiler ? '✓ ' : ''}Spoiler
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

      <FileList draft={draft} options={options} change={files => update({ files })} />
      {extra && <section className="composer-extra">
        <header><strong>{extra === 'texts' ? 'Textos' : extra === 'limits' ? 'Formatos e limites' : 'Opções do post'}</strong>
          <button className="icon-button" aria-label="Fechar opções do compositor" onClick={() => setExtra(undefined)}><Icon name="close" /></button></header>
        {extra === 'texts' && <><TextLibrary insert={insert} /><button className="text-link" disabled={!draft.body.trim()}
          onClick={() => { state.rememberText(draft.body); setNotice('Texto guardado no histórico.') }}>Guardar rascunho no histórico</button></>}
        {extra === 'options' && <div className="compose-fields">
          {(email.some(mode => mode !== 'sage') || draft.email === 'nonoko' || draft.email === 'noko') && <label>Modo do site
            <select value={draft.email} onChange={event => update({ email: event.target.value })}>
              <option value="">Normal</option>{[...new Set([...email, ...(draft.email ? [draft.email] : [])])].map(value => <option key={value}>{value}</option>)}
            </select>
          </label>}
          {(options?.flags.length || draft.flag) ? <label>Estadobolas <select value={draft.flag} onChange={event => update({ flag: event.target.value })}>
            <option value="">Padrão</option>{options?.flags.map(flag => <option key={flag.value} value={flag.value}>{flag.label}</option>)}
          </select></label> : null}
          {(options?.embed ?? true) && <label>Mídia externa <input value={draft.embed} maxLength={120} onChange={event => update({ embed: event.target.value })} /></label>}
          {(options?.password ?? true) && <label>Senha de exclusão <input type="password" autoComplete="off" maxLength={18}
            placeholder={state.settings.remember && state.secure ? 'Usar senha guardada' : 'Opcional'}
            value={state.passwords[key] ?? ''} onChange={event => state.setPasswords(value => ({ ...value, [key]: event.target.value }))} /></label>}
          <div className="compact-controls">
            <input aria-label="URL do anexo" placeholder="URL do original no 1500chan" value={url} onChange={event => setUrl(event.target.value)} />
            <button className="secondary" disabled={!url.trim()} onClick={async () => {
              const result = await request(() => window.chan.importAttachment(url.trim()))
              if (result.ok) { state.append(target, [result.value]); setUrl('') } else setNotice(result.error)
            }}>Importar anexo</button>
          </div>
        </div>}
        {extra === 'limits' && (options ? <p className="muted">{options.files} anexos
          {options.maxBytes ? ' · ' + (options.maxBytes / 1024 ** 2).toFixed(2) + ' MiB por arquivo' : ''}
          {options.maxWidth && options.maxHeight ? ' · ' + options.maxWidth + ' × ' + options.maxHeight + ' px' : ''}
          {options.formats.length ? ' · ' + options.formats.join(', ') : ''}</p> : <p className="muted">Limites indisponíveis.</p>)}
      </section>}
      {overLimit && <p className="inline-warning" role="alert">Há anexos fora dos limites da board.</p>}
      {status?.state === 'progress' && <p role="status"><progress value={status.percent} max={100} /> {status.percent}% no site oficial</p>}
      {status && 'message' in status && <p className="inline-warning" role="status">{status.message}</p>}
      {notice && <p className="inline-warning" role="status">{notice}</p>}
    </div>
    <footer className="composer-footer">
      {needsVerification && <span>O site solicitou verificação.</span>}
      {needsVerification && <button className="text-link" onClick={() => void request(() => window.chan.verification()).then(result => { if (!result.ok) setNotice(result.error) })}>Abrir verificação</button>}
      <button className="primary action" disabled={working || status?.state === 'progress' || overLimit || draft.files.some(file => file.outgoing === '')
        || (!draft.body.trim() && !draft.files.length && !draft.embed.trim())} onClick={() => void review()}>
        {working ? 'Preparando…' : status?.state === 'progress' ? 'Publicando…' : 'Publicar'}
      </button>
    </footer>
  </div>
}

export function ComposerPair({ target, active, viewport, openLibrary }: {
  target: Target; active: boolean; viewport: RefObject<HTMLDivElement | null>; openLibrary: () => void
}) {
  const state = useDrafts()
  const mediaRevision = useContext(MediaRecoveryContext)
  const key = tabKey(target)
  const isReply = target.threadId !== undefined
  const [embedded, setEmbedded] = useState(isReply)
  const [inView, setInView] = useState(true)
  const sentinel = useRef<HTMLDivElement>(null)
  const floatingElement = useRef<HTMLDivElement>(null)
  const frame = useRef<Layout>(state.layout)
  const showFloating = active && state.floating[key] && (!inView || !embedded)
  const { board, threadId } = target

  useEffect(() => {
    const root = viewport.current
    if (!active || !root || !sentinel.current) return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { root })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [active, viewport])

  useEffect(() => {
    if (active && (embedded || showFloating)) void state.loadOptions({ board, threadId })
  }, [active, board, embedded, mediaRevision, showFloating, threadId])

  useEffect(() => {
    const node = floatingElement.current
    if (!showFloating || !node) return
    const observer = new ResizeObserver(() => {
      const width = node.offsetWidth, height = node.offsetHeight
      if (width && height && (Math.abs(width - frame.current.width) >= 2 || Math.abs(height - frame.current.height) >= 2)) {
        frame.current = { ...frame.current, width, height }
        state.setLayout(frame.current)
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [showFloating, state.setLayout])

  return <section className="composer-inline" ref={sentinel} style={{ maxWidth: Math.min(1100, Math.max(560, state.settings.width ?? 820)) }}>
    <header className="composer-heading">
      <strong>{isReply ? 'Responder ao fio' : 'Criar fio'}</strong>
      <button className="ghost action" aria-expanded={embedded} onClick={() => setEmbedded(value => !value)}><Icon name={embedded ? 'minimize' : 'plus'} />{embedded ? 'Recolher' : 'Abrir formulário'}</button>
    </header>
    {embedded && <Editor target={target} visible={active && inView && !showFloating} openLibrary={openLibrary}/>}
    {showFloating && <div className="composer-float" ref={floatingElement}
      style={{
        left: `clamp(0px, ${state.layout.x}px, calc(100vw - min(${state.layout.width}px, 100vw - 8px) - 8px))`,
        top: `clamp(0px, ${state.layout.y}px, calc(100vh - min(${state.layout.height}px, 90vh) - 8px))`,
        width: state.layout.width, height: state.layout.height,
      }}>
      <header className="float-handle" onPointerDown={event => {
        if ((event.target as HTMLElement).closest('button')) return
        const handle = event.currentTarget, node = floatingElement.current
        if (!node) return
        const start = { x: event.clientX, y: event.clientY }
        const rect = node.getBoundingClientRect()
        handle.setPointerCapture(event.pointerId)
        const drag = (move: PointerEvent) => {
          frame.current = { ...frame.current, x: Math.max(0, Math.min(window.innerWidth - 250, rect.left + move.clientX - start.x)),
            y: Math.max(0, Math.min(window.innerHeight - 70, rect.top + move.clientY - start.y)) }
          state.setLayout(frame.current)
        }
        handle.addEventListener('pointermove', drag)
        handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', drag), { once: true })
      }}>
        <strong>{isReply ? 'Resposta rápida' : 'Novo fio'} · /{board}/</strong>
        <button className="icon-button" title="Minimizar rascunho" aria-label="Minimizar rascunho" onClick={() => state.activate(target, false)}><Icon name="minimize" /></button>
        <button className="icon-button" title="Fechar e manter rascunho" aria-label="Fechar e manter rascunho" onClick={() => state.activate(target, false)}><Icon name="close" /></button>
      </header>
      <Editor target={target} visible openLibrary={openLibrary} />
    </div>}
  </section>
}
