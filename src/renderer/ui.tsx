import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function Icon({ name }: { name: string }) {
  const glyphs: Record<string, string> = {
    bookmark: '☆', media: '▧', history: '◷', hidden: '⊘', settings: '⚙︎', external: '↗',
    panel: '◫', search: '⌕', refresh: '↻', close: '×', pin: '◆', 'pin-outline': '◇', more: '⋯',
    back: '‹', next: '›', down: '↓', plus: '+', grid: '▦', list: '≡', attach: '⌑',
    edit: '✎', folder: '▱', minimize: '−', filter: '☷', text: '¶', arrow: '↑',
  }
  return <span className={'glyph glyph-' + name} aria-hidden="true">{glyphs[name]}</span>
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
