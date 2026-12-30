import { useId, useLayoutEffect, useRef, useState } from 'react'
import { firstVisiblePost, useLocal } from './state'
import { themes, palette, type Theme } from './themes'
import { Icon, Menu } from './ui'
import type { Preference } from './Updates'

// A prévia modifica só o CSS, inclusive nos portais, sem passar pelas abas.
function apply(theme: Theme, size: number, compact: boolean, entire: boolean) {
  const root = document.documentElement
  const panel = document.querySelector<HTMLElement>('.panel:not([hidden])')
  const posts = panel?.getElementsByClassName('post')
  const edge = panel?.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0
  const anchor = panel?.scrollTop && posts ? posts[firstVisiblePost(posts, edge)] : undefined
  const top = anchor?.getBoundingClientRect().top
  root.dataset.theme = theme.id
  root.toggleAttribute('data-entire', entire)
  root.toggleAttribute('data-compact', compact)
  root.style.setProperty('--reading-size', size + 'px')
  for (const [key, value] of Object.entries(palette(theme))) root.style.setProperty('--skin-' + key, value)
  if (anchor && panel && top !== undefined) panel.scrollTop += anchor.getBoundingClientRect().top - top
}

// A janela de pesquisa avançada acompanha só o tema confirmado da interface.
// A página externa é isolada e não recebe qualquer CSS do aplicativo.
export function useToolAppearance() {
  useLayoutEffect(() => {
    function sync() {
      try {
        const entire = localStorage.getItem('chan.v2.theme-entire') === 'true'
        const id = JSON.parse(localStorage.getItem('chan.v2.theme') ?? 'null')
        apply(themes.find(t => t.id === id) ?? themes[0], 14, false, entire)
      } catch { apply(themes[0], 14, false, false) }
    }
    function changed(event: StorageEvent) {
      if (!event.key || event.key === 'chan.v2.theme-entire' || event.key === 'chan.v2.theme') sync()
    }
    sync()
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
}

export function useAppearance() {
  const [id, setId] = useLocal('theme', themes[0].id)
  const [stored, setSize] = useLocal('reading-size', 16, 14)
  const [compact, setCompact] = useLocal('compact', false)
  const [entire, setEntire] = useLocal('theme-entire', false)
  const theme = themes.find(item => item.id === id) ?? themes[0]
  const size = Number.isInteger(stored) && stored >= 12 && stored <= 22 ? stored : 14
  useLayoutEffect(() => apply(theme, size, compact, entire), [theme, size, compact, entire])
  return { theme, setId, size, setSize, compact, setCompact, entire, setEntire }
}

type Appearance = ReturnType<typeof useAppearance>

function Sample({ theme }: { theme: Theme }) {
  return <span className="theme-sample" aria-hidden="true">
    {[theme.page, theme.reply, theme.author, theme.link].map((color, i) => <i key={i} style={{ background: color }} />)}
  </span>
}

function ThemePicker({ appearance }: { appearance: Appearance }) {
  const { theme, setId, size, compact, entire } = appearance
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  function dismiss(focus = true) {
    setOpen(false)
    if (focus) button.current?.focus({ preventScroll: true })
  }
  function confirm(index: number) {
    setId(themes[index].id)
    dismiss()
  }
  useLayoutEffect(() => {
    const popup = list.current
    const trigger = button.current
    if (!popup || !trigger || !open) return
    const root = document.documentElement
    root.toggleAttribute('data-theme-preview', true)
    document.dispatchEvent(new Event('theme-preview'))
    popup.showPopover()
    const place = () => {
      const rect = trigger.getBoundingClientRect()
      popup.style.left = Math.max(8, rect.right - popup.offsetWidth) + 'px'
      popup.style.top = Math.max(8, Math.min(rect.bottom + 4, innerHeight - popup.offsetHeight - 8)) + 'px'
    }
    place()
    popup.focus({ preventScroll: true })
    popup.children[themes.indexOf(theme)].scrollIntoView({ block: 'center' })
    const outside = (event: Event) => {
      const node = event.target as Node
      if (!popup.contains(node) && !trigger.contains(node)) dismiss(false)
    }
    const cancel = () => dismiss(false)
    window.addEventListener('blur', cancel)
    window.addEventListener('click', outside, true)
    window.addEventListener('resize', place)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('click', outside, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside)
      apply(theme, size, compact, entire)
      root.removeAttribute('data-theme-preview')
      document.dispatchEvent(new Event('theme-preview'))
    }
  }, [open, theme, size, compact, entire])
  function preview(index: number, keyboard = false) {
    setCursor(index)
    apply(themes[index], size, compact, entire)
    if (keyboard) list.current?.children[index].scrollIntoView({ block: 'nearest' })
  }
  return <div className="setting-row">Tema
    <button className="theme-trigger secondary" ref={button} aria-label={'Tema · ' + theme.name}
      aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? id : undefined}
      onClick={() => { setCursor(themes.indexOf(theme)); setOpen(!open) }}>
      <Sample theme={theme} />{theme.name}<Icon name="chevron" />
    </button>
    {open && <div className="theme-list" id={id} ref={list} popover="manual" tabIndex={-1} role="listbox"
      aria-label="Tema" aria-activedescendant={id + cursor} onKeyDown={event => {
        event.stopPropagation()
        const moves: Record<string, number> = { ArrowDown: cursor + 1, ArrowUp: cursor - 1, Home: 0,
          End: themes.length - 1, PageUp: cursor - 8, PageDown: cursor + 8 }
        if (event.key === 'Escape' || event.key === 'Tab') dismiss()
        else if (event.key === 'Enter' || event.key === ' ') confirm(cursor)
        else if (Object.hasOwn(moves, event.key)) preview(Math.max(0, Math.min(themes.length - 1, moves[event.key])), true)
        else return
        event.preventDefault()
      }}>
      {themes.map((item, i) => <div role="option" key={item.id} id={id + i} aria-selected={item === theme}
        data-theme-id={item.id} className={cursor === i ? 'current' : ''}
        onPointerMove={() => { if (cursor !== i) preview(i) }} onClick={() => confirm(i)}>
        <Sample theme={item} />{item.name}{item === theme && <b aria-hidden="true">✓</b>}
      </div>)}
    </div>}
  </div>
}

function ReadingSize({ size, setSize }: Appearance) {
  return <div className="setting-row">Fonte da leitura
    <div className="reading-size segmented">
      <button aria-label="Diminuir fonte" aria-disabled={size <= 12} onClick={() => setSize(Math.max(12, size - 1))}>−</button>
      <button aria-label="Restaurar fonte de 14 px" title="Restaurar 14 px" onClick={() => setSize(14)}>{size} px</button>
      <button aria-label="Aumentar fonte" aria-disabled={size >= 22} onClick={() => setSize(Math.min(22, size + 1))}>+</button>
    </div>
  </div>
}

function Compact({ compact, setCompact }: Appearance) {
  return <label className="setting-row">Modo compacto
    <input type="checkbox" checked={compact} onChange={event => setCompact(event.target.checked)} />
  </label>
}

export function AppearanceSettings({ appearance }: { appearance: Appearance }) {
  return <section className="settings-group"><h2>Aparência</h2>
    <ThemePicker appearance={appearance} />
    <label className="setting-row">Aplicar tema a
      <select value={appearance.entire ? 'all' : 'reading'} onChange={e => appearance.setEntire(e.target.value === 'all')}>
        <option value="reading">Somente conteúdo e leitura</option>
        <option value="all">Interface inteira</option>
      </select>
    </label>
    <ReadingSize {...appearance} />
    <Compact {...appearance} />
  </section>
}

type MediaSettings = {
  animateGif: boolean; setAnimateGif: (value: boolean) => void
  hideImages: boolean; setHideImages: (value: boolean) => void
  hideSpoilers: boolean; setHideSpoilers: (value: boolean) => void
  youtubeCovers: boolean; setYoutubeCovers: (value: boolean) => void
}

export function MediaOptions({ settings: s, quick }: { settings: MediaSettings; quick?: boolean }) {
  const privacy = 'O YouTube recebe seu IP e o ID do vídeo. A consulta não envia cookies do chan.'
  return <>
    <label className="setting-row">Animar GIFs nas miniaturas
      <input type="checkbox" checked={s.animateGif} onChange={e => s.setAnimateGif(e.target.checked)} /></label>
    <label className="setting-row">Ocultar imagens
      <input type="checkbox" checked={s.hideImages} onChange={e => s.setHideImages(e.target.checked)} /></label>
    <label className="setting-row">Ocultar spoilers
      <input type="checkbox" checked={s.hideSpoilers} onChange={e => s.setHideSpoilers(e.target.checked)} /></label>
    <label className="setting-row" title={privacy}>{quick ? 'Capas do YouTube' : 'Carregar capas do YouTube automaticamente'}
      <input type="checkbox" aria-description={privacy} checked={s.youtubeCovers} onChange={e => s.setYoutubeCovers(e.target.checked)} /></label>
    {!quick && <p className="muted setting-note">{privacy}</p>}
  </>
}

export function QuickSettings({ appearance, media, threadAuto, catalogAuto, settings }: {
  appearance: Appearance; media: MediaSettings; threadAuto: Preference; catalogAuto: Preference; settings: () => void
}) {
  return <Menu label="Ajustes rápidos" icon="gear" className="quick-settings" popupClass="quick-popover">
    {close => <>
      <ThemePicker appearance={appearance} />
      <ReadingSize {...appearance} />
      <MediaOptions settings={media} quick />
      <div className="setting-row quick-auto" role="group" aria-label="Atualização automática">Atualização automática
        <div>
          <label>Fios<input type="checkbox" checked={!!threadAuto.seconds} onChange={threadAuto.toggle} /></label>
          <label>Catálogos<input type="checkbox" checked={!!catalogAuto.seconds} onChange={catalogAuto.toggle} /></label>
        </div>
      </div>
      <Compact {...appearance} />
      <footer><button className="text-link" onClick={() => { close(); settings() }}>Todas as configurações</button></footer>
    </>}
  </Menu>
}
