import { ImageSearch } from './ImageSearch'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './appearance.css'
import './assets/themes/graphics.css'

const root = document.documentElement
let navigatingByKeyboard = false

window.addEventListener('pointerdown', () => {
  navigatingByKeyboard = false
  root.removeAttribute('data-keyboard-focus')
}, true)
window.addEventListener('keydown', event => {
  navigatingByKeyboard = !event.metaKey && !event.ctrlKey &&
    /^(Tab|Escape|Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Enter| )$/.test(event.key)
  // Listboxes e menus podem mover a seleção sem transferir o foco DOM.
  if (navigatingByKeyboard && document.activeElement?.hasAttribute('aria-activedescendant')) {
    root.setAttribute('data-keyboard-focus', '')
  }
}, true)
window.addEventListener('focusin', () => {
  if (navigatingByKeyboard) root.setAttribute('data-keyboard-focus', '')
  navigatingByKeyboard = false
}, true)

createRoot(document.getElementById('root')!).render(window.searchBar ? <ImageSearch bar={window.searchBar} /> : <App />)
