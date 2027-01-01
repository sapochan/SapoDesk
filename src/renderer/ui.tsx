import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const railPaths: Record<string, string> = {
  'tab-left': 'm15 5-7 7 7 7',
  'tab-right': 'm9 5 7 7-7 7',
  reopen: 'M3 5v6h6M3 11l4-4a8 8 0 1 1 1 12',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  panel: 'M3 4h18v16H3zM8 4v16',
  sidebar: 'M3 4h18v16H3zM11 4v16',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 4 6 6',
  refresh: 'M20 9a8 8 0 0 0-14-3L3 9m0-6v6h6m-5 6a8 8 0 0 0 14 3l3-3m0 6v-6h-6',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z',
  link: 'm9 15 6-6m-4-2 2-2a4.25 4.25 0 0 1 6 6l-2 2m-4 4-2 2a4.25 4.25 0 0 1-6-6l2-2',
  clip: 'm19 11-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 1 1-3-3l8-8',
  cut: 'M8 8 21 21M8 16 21 3M9 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM9 18a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  internet: 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2.3 5.7L22 22',
  'rail-archive': 'M3 4h18v4H3zM5 8v12h14V8M9 12h6',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M9 12h6',
  'rail-overboard': 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  'rail-bookmark': 'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z',
  'rail-media': 'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  'rail-posts': 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-6 4V5a1 1 0 0 1 1-1ZM7 9h10M7 13h6',
  'rail-hidden': 'M3 3l18 18M9 5.5Q16 3 22 12l-3 3.5M6 7Q3 9 2 12q6 9 15 5M10 10a3 3 0 0 0 4 4',
  'rail-settings': 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7ZM13 10h4v4h-4ZM7 16h4v4H7Z',
}

export function Icon({ name }: { name: string }) {
  if (railPaths[name]) return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={railPaths[name]} /></svg>
  if (name === 'gear') return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 2h4l.5 2.4 1.4.6L18 3.7 20.3 6 19 8.1l.6 1.4L22 10v4l-2.4.5-.6 1.4 1.3 2.1-2.3 2.3-2.1-1.3-1.4.6L14 22h-4l-.5-2.4-1.4-.6L6 20.3 3.7 18 5 15.9l-.6-1.4L2 14v-4l2.4-.5L5 8.1 3.7 6 6 3.7 8.1 5l1.4-.6Z" />
    <circle cx="12" cy="12" r="3.5" />
  </svg>
  if (name === 'bell') return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.4 2.4 0 0 0 4 0M12 2v1" />
  </svg>
  const glyphs: Record<string, string> = {
    bookmark: '☆', media: '▧', history: '◷', hidden: '⊘', settings: '⚙︎', external: '↗',
    close: '×', pin: '◆', 'pin-outline': '◇', more: '⋯',
    back: '‹', next: '›', down: '↓', plus: '+', grid: '▦', list: '≡', attach: '⌑',
    edit: '✎', folder: '▱', minimize: '−', text: '¶', arrow: '↑', chevron: '⌄',
  }
  return <span className={'glyph glyph-' + name} aria-hidden="true">{glyphs[name] ?? '·'}</span>
}

export function Menu({ label, icon = 'more', text, className, badge, popupClass, children }: {
  badge?: number; popupClass?: string
  label: string; icon?: string; text?: string; className?: string; children: (close: () => void) => ReactNode
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  function close(focus = true) {
    setOpen(false)
    if (focus) trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const anchor = trigger.current
    const popup = menu.current
    if (!open || !anchor || !popup) return
    function position() {
      if (!anchor || !popup) return
      const rect = anchor.getBoundingClientRect()
      if (rect.width === 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) { setOpen(false); return }
      const above = window.innerHeight - rect.bottom < popup.offsetHeight + 8 && rect.top > window.innerHeight - rect.bottom
      popup.style.left = Math.max(8, Math.min(rect.right - popup.offsetWidth, window.innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = (above ? Math.max(8, rect.top - popup.offsetHeight - 5) : rect.bottom + 5) + 'px'
      popup.style.maxHeight = Math.max(40, (above ? rect.top : window.innerHeight - rect.bottom) - 13) + 'px'
    }
    position()
    popup.querySelector<HTMLElement>('button:not(:disabled), input, select, textarea')?.focus({ preventScroll: true })
    const observer = new ResizeObserver(position)
    observer.observe(popup)
    function outside(event: MouseEvent) {
      const target = event.target as Node
      if (!popup?.contains(target) && !anchor?.contains(target)) {
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('click', outside, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('click', outside, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])
  return <>
    <button type="button" ref={trigger} className={(text ? 'secondary action' : 'icon-button') + (className ? ' ' + className : '')}
      aria-description={badge ? badge + (badge === 1 ? ' não lida' : ' não lidas') : undefined}
      aria-label={label} title={label} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={event => { event.stopPropagation(); setOpen(value => !value) }}
      onAuxClick={event => event.stopPropagation()}><Icon name={icon} />{text}
      {!!badge && <small className="bell-count" aria-hidden="true">{badge > 99 ? '99+' : badge}</small>}
    </button>
    {open && createPortal(<div className={'action-menu' + (popupClass ? ' ' + popupClass : '')} ref={menu} id={id} role="group" aria-label={label}
      onClick={event => event.stopPropagation()} onAuxClick={event => event.stopPropagation()} onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') { event.preventDefault(); close() }
        if (event.key === 'Tab') {
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea')]
          const boundary = event.shiftKey ? controls[0] : controls.at(-1)
          if (document.activeElement === boundary) { event.preventDefault(); close() }
        }
      }}>
      {children(() => close())}
    </div>, document.body)}
  </>
}

export function MenuAction({ children, onClick, icon, danger, disabled }: {
  children: ReactNode; onClick: () => void; icon?: string; danger?: boolean; disabled?: boolean
}) {
  return <button type="button" className={'menu-action' + (danger ? ' danger' : '')} disabled={disabled} onClick={onClick}>
    {icon && <Icon name={icon} />}{children}
  </button>
}

export function ScrollButtons({ viewport, active }: { viewport: RefObject<HTMLElement | null>; active: boolean }) {
  const [bounds, setBounds] = useState({ atTop: true, atBottom: true })

  useEffect(() => {
    const node = viewport.current
    if (!active || !node) return
    const check = () => {
      const atTop = node.scrollTop <= 2
      const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 2
      setBounds(previous => previous.atTop === atTop && previous.atBottom === atBottom ? previous : { atTop, atBottom })
    }
    check()
    node.addEventListener('scroll', check, { passive: true })
    const observer = new ResizeObserver(check)
    observer.observe(node)
    for (const child of node.children) observer.observe(child)
    const onKey = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || (event.key !== 'Home' && event.key !== 'End')) return
      const focused = document.activeElement as HTMLElement | null
      if (focused && (['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName) || focused.isContentEditable)) return
      event.preventDefault()
      node.scrollTo({ top: event.key === 'Home' ? 0 : node.scrollHeight })
    }
    window.addEventListener('keydown', onKey)
    return () => {
      node.removeEventListener('scroll', check)
      observer.disconnect()
      window.removeEventListener('keydown', onKey)
    }
  }, [active, viewport])

  if (!active) return null
  return <div className="scroll-jump-group" role="group" aria-label="Rolagem rápida">
    <button type="button" className="scroll-jump" disabled={bounds.atTop} title="Ir ao topo (Ctrl+Home)" aria-label="Ir ao topo"
      onClick={() => viewport.current?.scrollTo({ top: 0 })}><Icon name="arrow" /></button>
    <button type="button" className="scroll-jump" disabled={bounds.atBottom} title="Ir ao final (Ctrl+End)" aria-label="Ir ao final"
      onClick={() => { if (viewport.current) viewport.current.scrollTo({ top: viewport.current.scrollHeight }) }}><Icon name="down" /></button>
  </div>
}
