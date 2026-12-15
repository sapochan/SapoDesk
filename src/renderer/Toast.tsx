import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './ui'

export function Toast({ children, dismiss, transient = false, actions, label = 'Aviso' }: {
  children: ReactNode; dismiss?: () => void; transient?: boolean; actions?: ReactNode; label?: string
}) {
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const remaining = useRef(5000)
  const callback = useRef(dismiss)
  callback.current = dismiss
  useEffect(() => {
    if (!transient || hover || focus) return
    const start = performance.now()
    const timer = window.setTimeout(() => callback.current?.(), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
    }
  }, [transient, hover, focus])
  return <section className="app-toast" role="status" aria-label={label}
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocusCapture={() => setFocus(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocus(false) }}>
    <div className="toast-line"><span>{children}</span>{dismiss && <button type="button" className="icon-button" aria-label="Fechar aviso" title="Fechar aviso" onClick={dismiss}><Icon name="close" /></button>}</div>
    {actions && <div className="toast-actions">{actions}</div>}
  </section>
}
