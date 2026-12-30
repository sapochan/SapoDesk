import { contextBridge, ipcRenderer } from 'electron'
import type { SearchBar, SearchState } from '../shared/internet'

const bar: SearchBar = {
  send: action => ipcRenderer.send('search:control', action),
  listen(handler) {
    const listener = (_event: Electron.IpcRendererEvent, state: SearchState) => handler(state)
    ipcRenderer.on('search:state', listener)
    return () => { ipcRenderer.removeListener('search:state', listener) }
  },
}
contextBridge.exposeInMainWorld('searchBar', bar)
