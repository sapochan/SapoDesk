import { useEffect, useRef, type PointerEvent as Start } from 'react'
import { beneath, type Entry } from '../shared/library-model'
import type { Pane } from './LibraryPane'
import { useEventCallback } from './state'

export function useGestures(panels: Pane[], visible: boolean, attach: (rows: Entry[]) => void, compatible: (rows: Entry[]) => Entry[],
  transfer: (paths: string[], target: string, copy: boolean, versions: Record<string, string>, destinationVersion?: string) => void, expand: (path: string) => void) {
  const stop = useRef<() => void>(undefined)
  const enter = useEventCallback((index: number, path: string) => {
    if (panels[index]?.view.path !== path) panels[index]?.navigate(path)
  })
  useEffect(() => () => stop.current?.(), [visible])
  return function start(pane: Pane, event: Start, row?: Entry) {
    if (event.button !== 0 || !pane.element.current) return
    stop.current?.()
    event.preventDefault()
    const viewport = pane.element.current
    viewport.focus({ preventScroll: true })
    const { clientX: x, clientY: y, ctrlKey, shiftKey } = event
    const originScroll = viewport.scrollTop
    const hits = new Map<string, { top: number; left: number; bottom: number; right: number }>()
    let previousBox = ''
    const postponed = !!row && !shiftKey && pane.selected.has(row.relative)
    if (row && !postponed) pane.choose(row, ctrlKey, shiftKey)
    if (!row && !ctrlKey) pane.update({ selection: [] })
    const source = row && !pane.selected.has(row.relative) ? [row] : pane.picked
    const attachments = compatible(source).length
    const paths = source.map(item => item.relative)
    const before = panels.map(p => ({ view: p.view, scroll: p.scroll.current }))
    const bubble = document.createElement('div')
    bubble.className = row ? 'fm-drag' : 'fm-box'
    let target: HTMLElement | null = null
    let hoveredPath: string | undefined
    let targetVersion: string | undefined
    let hover = 0, frame = 0, dragging = false, valid = false
    let px = x, py = y, copy = ctrlKey
    const controller = new AbortController()
    const { signal } = controller
    function label() {
      if (!row || !dragging) return
      const composer = target?.classList.contains('library-destination')
      const action = valid ? composer ? 'Anexar' : copy ? 'Copiar' : 'Mover' : 'Destino inválido'
      const name = !composer && source.length === 1 ? ' · ' + row.name : ''
      const destination = hoveredPath === undefined ? '' : ' → /' + hoveredPath
      const text = action + ' (' + (composer ? attachments : paths.length) + ')' + name + destination
      if (bubble.textContent !== text) bubble.textContent = text
      bubble.style.left = Math.min(innerWidth - bubble.offsetWidth - 8, px + 12) + 'px'
      bubble.style.top = Math.min(innerHeight - 40, py + 12) + 'px'
    }
    function update() {
      const node = document.elementFromPoint(px, py)
      const viewport = node?.closest('.fm-scroll, .fm-tree')
      if (viewport) {
        const rect = viewport.getBoundingClientRect()
        viewport.scrollTop += py < rect.top + 26 ? -10 : py > rect.bottom - 26 ? 10 : 0
      }
      if (!row) {
        const area = pane.element.current
        if (!area) return
        const marker = [area.scrollTop, px, py].join('/')
        if (marker === previousBox) return
        previousBox = marker
        const translation = area.scrollTop - originScroll
        const left = Math.min(x, px), right = Math.max(x, px)
        const top = Math.min(y, py + translation), bottom = Math.max(y, py + translation)
        const bounds = area.getBoundingClientRect()
        const visualTop = Math.max(bounds.top, top - translation)
        Object.assign(bubble.style, { left: left + 'px', top: visualTop + 'px', width: right - left + 'px',
          height: Math.max(0, Math.min(bounds.bottom, bottom - translation) - visualTop) + 'px' })
        // Reter a geometria das linhas atravessadas mesmo após a virtualização desmontá-las.
        for (const item of area.querySelectorAll<HTMLElement>('[data-path]')) {
          const rect = item.getBoundingClientRect()
          hits.set(item.dataset.path!, { left: rect.left, right: rect.right, top: rect.top + translation, bottom: rect.bottom + translation })
        }
        const selection = new Set(ctrlKey ? pane.paths : [])
        for (const [path, rect] of hits) {
          if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) selection.add(path)
        }
        pane.update({ selection: [...selection] })
        return
      }
      const hit = node?.closest<HTMLElement>('[data-drop], .library-destination') ?? null
      const destination = hit?.dataset.drop
      const composer = hit?.classList.contains('library-destination')
      valid = composer ? attachments > 0 : destination !== undefined && !paths.some(path => beneath(destination, path))
      if (hit !== target || destination !== hoveredPath) {
        if (destination !== hoveredPath) targetVersion = hit?.dataset.version
        hoveredPath = destination
        target?.removeAttribute('data-over')
        target = hit
        clearTimeout(hover)
        if (hit && destination !== undefined && valid && !hit.matches('.fm-panel')) {
          hover = window.setTimeout(() => {
            if (hit.closest('.fm-tree')) expand(destination)
            const index = panels.findIndex(p => p.id === hit.closest('[data-panel]')?.getAttribute('data-panel'))
            enter(index < 0 ? panels.indexOf(pane) : index, destination)
          }, 780)
        }
      }
      if (hit && hit.dataset.over !== String(valid)) hit.dataset.over = String(valid)
      label()
    }
    const loop = () => { update(); frame = requestAnimationFrame(loop) }
    function finish(cancel: boolean) {
      controller.abort()
      cancelAnimationFrame(frame)
      clearTimeout(hover)
      bubble.remove()
      target?.removeAttribute('data-over')
      stop.current = undefined
      if (cancel) panels.forEach((p, i) => {
        p.scroll.current = p.restore.current = before[i].scroll
        if (p.element.current) p.element.current.scrollTop = before[i].scroll
        p.set(before[i].view)
      })
    }
    stop.current = () => finish(true)
    window.addEventListener('pointermove', e => {
      px = e.clientX; py = e.clientY; copy = e.ctrlKey
      if (!dragging && Math.hypot(px - x, py - y) > 4) {
        dragging = true
        document.body.append(bubble)
        loop()
      }
    }, { signal })
    window.addEventListener('pointerup', e => {
      if (dragging) { px = e.clientX; py = e.clientY; copy = e.ctrlKey; update() }
      finish(false)
      if (!dragging) {
        if (row && postponed) pane.choose(row, ctrlKey, false)
      } else if (valid && target && row) {
        if (target.classList.contains('library-destination')) attach(source)
        else transfer(paths, target.dataset.drop!, copy, pane.capture(paths), targetVersion)
      }
    }, { signal })
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); finish(true) }
      if (e.key === 'Control') { copy = true; label() }
    }, { signal, capture: true })
    window.addEventListener('keyup', e => {
      if (e.key === 'Control') { copy = e.ctrlKey; label() }
    }, { signal, capture: true })
    window.addEventListener('blur', stop.current, { signal })
    window.addEventListener('pointercancel', stop.current, { signal })
  }
}
