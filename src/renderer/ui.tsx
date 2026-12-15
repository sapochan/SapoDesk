import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export function Icon({ name }: { name: string }) {
  const glyphs: Record<string, string> = {
    bookmark: '☆', media: '▧', history: '◷', hidden: '⊘', settings: '⚙︎', external: '↗',
    panel: '◫', sidebar: '◧', search: '⌕', refresh: '↻', close: '×', pin: '◆', 'pin-outline': '◇', more: '⋯',
    back: '‹', next: '›', down: '↓', plus: '+', grid: '▦', list: '≡', attach: '⌑',
    edit: '✎', folder: '▱', minimize: '−', filter: '☷', text: '¶', arrow: '↑', chevron: '⌄',
  }
  return <span className={'glyph glyph-' + name} aria-hidden="true">{glyphs[name] ?? '·'}</span>
}

export function Menu({ label, icon = 'more', text, className, children }: {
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
    function outside(event: PointerEvent) {
      const target = event.target as Node
      if (!popup?.contains(target) && !anchor?.contains(target)) setOpen(false)
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])
  return <>
    <button type="button" ref={trigger} className={(text ? 'secondary action' : 'icon-button') + (className ? ' ' + className : '')}
      aria-label={label} title={label} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={event => { event.stopPropagation(); setOpen(value => !value) }}
      onAuxClick={event => event.stopPropagation()}><Icon name={icon} />{text}</button>
    {open && createPortal(<div className="action-menu" ref={menu} id={id} role="group" aria-label={label}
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

export function MenuAction({ children, onClick, icon, danger }: {
  children: ReactNode; onClick: () => void; icon?: string; danger?: boolean
}) {
  return <button type="button" className={'menu-action' + (danger ? ' danger' : '')} onClick={onClick}>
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
    if (node.firstElementChild) observer.observe(node.firstElementChild)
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
