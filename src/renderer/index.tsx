import { ImageSearch } from './ImageSearch'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './appearance.css'
import './assets/themes/graphics.css'

const root = document.documentElement
let keyboardFocusFrame = 0

window.addEventListener('pointerdown', () => {
  cancelAnimationFrame(keyboardFocusFrame)
  root.dataset.pointerFocus = ''
}, true)
window.addEventListener('keydown', event => {
  if (!root.hasAttribute('data-pointer-focus') || event.metaKey || event.ctrlKey ||
      !/^(Tab|Escape|Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Enter| )$/.test(event.key)) return
  const previous = document.activeElement
  cancelAnimationFrame(keyboardFocusFrame)
  keyboardFocusFrame = requestAnimationFrame(() => {
    // Fechar um seletor nativo ou mover o cursor pode manter o foco do clique.
    if (document.activeElement !== previous) delete root.dataset.pointerFocus
  })
}, true)

createRoot(document.getElementById('root')!).render(window.searchBar ? <ImageSearch bar={window.searchBar} /> : <App />)
