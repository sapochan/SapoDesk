import { ImageSearch } from './ImageSearch'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './appearance.css'
import './assets/themes/graphics.css'

const root = document.documentElement
// Chromium também aplica :focus-visible a campos clicados e a focos herdados em menus.
window.addEventListener('pointerdown', () => { root.dataset.pointerFocus = '' }, true)
window.addEventListener('keydown', event => {
  const editing = event.target instanceof HTMLElement && event.target.closest('textarea, input, [contenteditable=true]')
  if (event.key === 'Tab' || event.key === 'Escape' ||
      !editing && /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Enter| )$/.test(event.key)) {
    delete root.dataset.pointerFocus
  }
}, true)

createRoot(document.getElementById('root')!).render(window.searchBar ? <ImageSearch bar={window.searchBar} /> : <App />)
