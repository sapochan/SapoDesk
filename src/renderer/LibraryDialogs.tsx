import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { validFilename } from '../shared/composer'
import { type FileOperation } from '../shared/files'
import { request } from './Panel'
import { Icon } from './ui'
import { type Pane } from './LibraryPane'
import { category, child, display, parentOf, summarize, type Entry } from '../shared/library-model'

export function FolderTree({ root, pins, path, expanded, setExpanded, open, pin, hidden, revision }: {
  root: string; pins: string[]; path: string; expanded: string[]; setExpanded: (paths: string[]) => void
  open: (path: string) => void; pin: (path: string) => void; hidden: boolean; revision: number
}) {
  const [children, store] = useState(new Map<string, Entry[]>())
  useEffect(() => { store(new Map()) }, [revision])
  useEffect(() => {
    let alive = true
    async function scan() {
      for (const dir of expanded) {
        if (children.has(dir)) continue
        const result = await request(() => window.chan.scanLibrary(dir, false, 'tree'))
        if (!alive) return
        if (result.ok) {
          const sort = new Intl.Collator('pt-BR', { numeric: true })
          const entries = result.value.entries.filter(row => row.directory).sort((a, b) => sort.compare(a.name, b.name))
          store(old => new Map(old).set(dir, entries))
        }
      }
    }
    void scan()
    return () => { alive = false; void window.chan.cancelScan('tree') }
  }, [expanded, children, revision])
  function branch(label: string, dir: string, level: number, version?: string) {
    const active = expanded.includes(dir)
    return <div key={dir}>
      <div className="fm-branch" data-drop={dir} data-version={version} style={{ paddingLeft: Math.min(level * 12, 84) }}>
        <button aria-label={'Expandir ' + label} aria-expanded={active}
          onClick={() => setExpanded(active ? expanded.filter(p => p !== dir) : [...expanded, dir])}>{active ? '⌄' : '›'}</button>
        <button aria-current={path === dir} title={dir || root} onClick={() => open(dir)}>
          <Icon name="rail-media" />{label}
        </button>
      </div>
      {active && children.get(dir)?.filter(row => hidden || !row.name.startsWith('.')).map(row => branch(row.name, row.relative, level + 1, row.version))}
    </div>
  }
  return <aside className="fm-tree" aria-label="Árvore de pastas">
    {!!pins.length && <><h2>Fixadas</h2>{pins.map(target => <div className="fm-branch" key={target} data-drop={target}>
      <button aria-label={'Desafixar ' + target} onClick={() => pin(target)}>◆</button>
      <button title={target} onClick={() => open(target)}>{target.split('/').at(-1)}</button>
    </div>)}</>}
    <h2>Pastas</h2>
    {branch(root, '', 0)}
  </aside>
}

export function ActionsMenu({ x, y, actions, close }: {
  x: number; y: number; actions: [string, () => void, string?][]; close: () => void
}) {
  const popup = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = popup.current!
    const bounds = menu.getBoundingClientRect()
    menu.style.left = Math.max(6, Math.min(x, innerWidth - bounds.width - 8)) + 'px'
    menu.style.top = Math.max(6, Math.min(y, innerHeight - bounds.height - 8)) + 'px'
    menu.querySelector('button')?.focus({ preventScroll: true })
    const outside = (e: PointerEvent) => { if (!menu.contains(e.target as Node)) close() }
    window.addEventListener('pointerdown', outside)
    return () => window.removeEventListener('pointerdown', outside)
  }, [])
  return <div className="action-menu fm-context" role="menu" ref={popup} onKeyDown={e => {
    const nodes = [...e.currentTarget.querySelectorAll('button')]
    const index = nodes.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape' || e.key === 'Tab') close()
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') nodes[(index + (e.key === 'ArrowUp' ? -1 : 1) + nodes.length) % nodes.length].focus()
    else return
    e.preventDefault()
  }}>{actions.map(([label, act, shortcut]) => <button key={label} role="menuitem" className="menu-action"
    onClick={() => { close(); act() }}>{label}<small>{shortcut}</small></button>)}</div>
}

const titles = { mkdir: 'Criar subpasta', trash: 'Mover para a lixeira', move: 'Mover para', copy: 'Copiar para',
  rename: 'Renomear', properties: 'Propriedades', tags: 'Etiquetas', duplicates: 'Verificar duplicados' }
export type Dialog = keyof typeof titles
const stem = (row: Entry) => row.directory || row.name.lastIndexOf('.') <= 0 ? row.name : row.name.slice(0, row.name.lastIndexOf('.'))

export function FileDialog({ kind, pane, close, operate, tags }: {
  kind: Dialog; pane: Pane; close: () => void; operate: (op: FileOperation) => void; tags: (names: string[]) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const { paths, picked, listing, prefix, meta, view: { path } } = pane
  const versions = picked.map(row => [row.relative, row.version])
  const snapshot = useRef(JSON.stringify([listing?.token, versions]))
  const changed = kind !== 'duplicates' && snapshot.current !== JSON.stringify([listing?.token, versions])
  const [folder, setFolder] = useState(path)
  const [dirs, folders] = useState<Entry[]>([])
  const [version, stamp] = useState<string>()
  const [matches, groups] = useState<string[][]>()
  const [failure, fail] = useState('')
  const [name, setName] = useState(kind === 'rename' ? picked[0]?.name ?? ''
    : kind === 'tags' ? meta.tags[prefix + paths[0]]?.join(', ') ?? '' : '')
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const [find, search] = useState('')
  const [replace, substitute] = useState('')
  const [number, sequence] = useState(false)
  const [custom, override] = useState<Record<string, string>>({})
  const to = kind === 'copy' || kind === 'move'
  const multiple = picked.length > 1
  const names = kind === 'rename' ? picked.map((row, i) => {
    if (!multiple) return name
    if (Object.hasOwn(custom, row.relative)) return custom[row.relative]
    const base = stem(row)
    return before + (find ? base.replaceAll(find, () => replace) : base) + after
      + (number ? String(i + 1).padStart(3, '0') : '') + row.name.slice(base.length)
  }) : []
  const targets = names.map((value, i) => child(parentOf(paths[i]), value))
  const unique = new Set(targets)
  const sources = new Set(paths)
  const existing = new Set(listing?.entries.map(row => row.relative))
  const duplicates = new Set<string>()
  const known = new Set<string>()
  for (const target of targets) { if (known.has(target)) duplicates.add(target); known.add(target) }
  const conflicts = targets.map((target, i) => {
    try { validFilename(names[i]) } catch { return 'Nome inválido' }
    if (duplicates.has(target)) return 'Colisão no lote'
    if (existing.has(target) && !sources.has(target)) return 'Já existe'
    return ''
  })
  const staticDialog = kind === 'properties' || kind === 'duplicates'
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    const input = dialog.querySelector('input')
    input?.focus()
    if (kind === 'rename' && !multiple && picked[0]) input?.setSelectionRange(0, stem(picked[0]).length)
    return () => dialog.close()
  }, [])
  useEffect(() => {
    let active = true
    if (to) stamp(undefined)
    if (to) void request(() => window.chan.scanLibrary(folder, false, 'destination')).then(result => {
      if (!active) return
      if (result.ok) { folders(result.value.entries.filter(row => row.directory)); stamp(result.value.version); fail('') }
      else fail(result.error)
    })
    if (kind === 'duplicates') void request(() => window.chan.libraryDuplicates(path)).then(result => {
      if (!active) return
      if (result.ok) groups(result.value)
      else fail(result.error)
    })
    return () => {
      active = false
      if (to) void window.chan.cancelScan('destination')
      if (kind === 'duplicates') void window.chan.cancelDuplicates()
    }
  }, [folder])
  return <dialog className="fm-modal" aria-label={titles[kind]} ref={modal} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      if (changed) return
      if (kind === 'tags') tags(name.split(',').map(t => t.trim()).filter(Boolean))
      if (kind === 'mkdir') operate({ kind, names: [name], paths: [], destination: path })
      if (kind === 'rename') operate({ kind, paths, names })
      if (kind === 'trash') operate({ kind, paths })
      if (to && version) operate({ kind, paths, destination: folder, destinationVersion: version })
      close()
    }}>
      <h1>{titles[kind]}</h1>
      {kind !== 'mkdir' && kind !== 'duplicates' && <p className="muted">{picked.length} itens · {summarize(picked, pane.sizes)}</p>}
      {kind === 'trash' && <p>Restaurar pela lixeira do sistema. Esta ação não entra no histórico de desfazer.</p>}
      {kind === 'tags' && multiple && <p>Substituir as etiquetas dos itens selecionados.</p>}
      {kind === 'duplicates' && (!matches ? <p>Comparando conteúdo…</p> : !matches.length ? <p>Nenhum duplicado nesta pasta.</p>
        : <div className="fm-preview">{matches.map((list, i) => <fieldset key={i}><legend>Conteúdo idêntico</legend>
          {list.map(name => <label key={name}><input type="checkbox" checked={pane.selected.has(child(path, name))}
            onChange={e => {
              const item = child(path, name)
              pane.update({ selection: e.target.checked ? [...paths, item] : paths.filter(p => p !== item) })
            }} /> /{child(path, name)}</label>)}
        </fieldset>)}</div>)}
      {(kind === 'tags' || kind === 'mkdir' || kind === 'rename' && !multiple) &&
        <input required={kind !== 'tags'} placeholder={kind === 'tags' ? 'Separar por vírgula' : 'Nome'}
          aria-label={kind === 'tags' ? 'Etiquetas' : kind === 'mkdir' ? 'Nome da nova subpasta' : 'Novo nome'}
          value={name} onChange={e => setName(e.target.value)} />}
      {kind === 'rename' && multiple && <div className="fm-pattern">
        <input placeholder="Prefixo" aria-label="Prefixo" value={before} onChange={e => setBefore(e.target.value)} />
        <input placeholder="Sufixo" aria-label="Sufixo" value={after} onChange={e => setAfter(e.target.value)} />
        <input placeholder="Localizar" aria-label="Localizar" value={find} onChange={e => search(e.target.value)} />
        <input placeholder="Substituir" aria-label="Substituir" value={replace} onChange={e => substitute(e.target.value)} />
        <label><input type="checkbox" checked={number} onChange={e => sequence(e.target.checked)} /> Numerar 001…</label>
      </div>}
      {to && <>
        <label>Destino dentro de {listing?.root}<input aria-label="Destino" value={folder} onChange={e => setFolder(e.target.value)} /></label>
        <div className="fm-preview">
          {folder && <button type="button" onClick={() => setFolder(parentOf(folder))}>↑ Pasta superior</button>}
          {dirs.map(dir => <button type="button" key={dir.relative} onClick={() => setFolder(dir.relative)}>▱ {dir.name}</button>)}
        </div>
      </>}
      {['rename', 'properties', 'trash'].includes(kind) && <div className="fm-preview">
        {picked.map((row, i) => <div key={row.relative}><strong>/{row.relative}</strong>
          {kind === 'rename' && <>{multiple && <input aria-label={'Renomear ' + row.name} value={names[i]}
            onChange={e => override({ ...custom, [row.relative]: e.target.value })} />}
            {conflicts[i] ? <span className="danger">{conflicts[i]}</span>
              : targets[i] === row.relative ? 'Sem mudança' : sources.has(targets[i]) ? 'Troca de nomes'
                : row.relative.toLowerCase() === targets[i].toLowerCase() ? 'Mudança de caixa' : '→ ' + targets[i]}</>}
          {kind === 'properties' && <p>{category(row)} · {summarize([row], pane.sizes)} · modificação {display(row.modified, 'date')}
            {row.created && ' · criação ' + display(row.created, 'created')} · {meta.usage[prefix + row.relative]?.count ?? 0} uso(s)
            {' · ' + (meta.tags[prefix + row.relative]?.join(', ') || 'Sem etiquetas')}</p>}
        </div>)}
      </div>}
      {changed && <p role="alert" className="danger">A seleção mudou. Confira os itens e tente novamente.</p>}
      {failure && <p role="alert" className="danger">{failure}</p>}
      <footer>
        <button className="ghost" type="button" onClick={close}>{staticDialog ? 'Fechar' : 'Cancelar'}</button>
        {kind === 'properties' && picked.some(row => row.directory) &&
          <button type="button" onClick={() => { operate({ kind: 'size', paths }); close() }}>Calcular tamanho</button>}
        {!staticDialog && <button className="primary" type="submit"
          disabled={changed || to && !version || !!failure || conflicts.some(Boolean) || unique.size < names.length || kind !== 'mkdir' && !picked.length}>
          {kind === 'rename' ? 'Confirmar no disco' : kind === 'tags' ? 'Salvar etiquetas' : titles[kind]}
        </button>}
      </footer>
    </form>
  </dialog>
}
