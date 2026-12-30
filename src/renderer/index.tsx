import { ImageSearch } from './ImageSearch'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './appearance.css'
import './assets/themes/graphics.css'

createRoot(document.getElementById('root')!).render(window.searchBar ? <ImageSearch bar={window.searchBar} /> : <App />)
