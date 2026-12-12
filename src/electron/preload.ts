import { contextBridge, ipcRenderer } from 'electron'
import type { ChanClient } from '../shared/domain'

const api: ChanClient = {
  discover: () => ipcRenderer.invoke('chan:discover'),
  catalog: board => ipcRenderer.invoke('chan:catalog', board),
  thread: (board, id) => ipcRenderer.invoke('chan:thread', board, id),
  openSite: (board, threadId) => ipcRenderer.invoke('chan:open-site', board, threadId),
  verification: () => ipcRenderer.invoke('chan:verify'),
  sessionState: () => ipcRenderer.invoke('chan:session-state'),
  sessionEvents: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:session-event', listener)
    return () => { ipcRenderer.removeListener('chan:session-event', listener) }
  },
  copyMediaText: text => ipcRenderer.invoke('chan:copy-media-text', text),
  openMedia: (url, reverse) => ipcRenderer.invoke('chan:open-media', url, reverse),
  downloadMedia: (url, name) => ipcRenderer.invoke('chan:download-media', url, name),
  retryMedia: () => ipcRenderer.invoke('chan:retry-media'),
  mediaStatus: url => ipcRenderer.invoke('chan:media-status', url),
  formOptions: target => ipcRenderer.invoke('chan:form-options', target),
  publishPost: (target, draft, password, remember) => ipcRenderer.invoke('chan:publish', target, draft, password, remember),
  reviewPost: (target, draft, password, remember) => ipcRenderer.invoke('chan:review', target, draft, password, remember),
  postingEvents: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:posting-event', listener)
    return () => { ipcRenderer.removeListener('chan:posting-event', listener) }
  },
  deleteOwn: (target, password) => ipcRenderer.invoke('chan:delete-own', target, password),
  forgetPassword: () => ipcRenderer.invoke('chan:forget-password'),
  passwordAvailable: () => ipcRenderer.invoke('chan:password-available'),
  chooseAttachments: () => ipcRenderer.invoke('chan:choose-attachments'),
  addAttachment: (name, bytes) => ipcRenderer.invoke('chan:add-attachment', name, bytes),
  importAttachment: (url, name) => ipcRenderer.invoke('chan:import-attachment', url, name),
  chooseLibrary: () => ipcRenderer.invoke('chan:choose-library'),
  listLibrary: (path, offset, query, sort, prioritized, tagged) => ipcRenderer.invoke('chan:list-library', path, offset, query, sort, prioritized, tagged),
  libraryDuplicates: path => ipcRenderer.invoke('chan:library-duplicates', path),
  attachLibrary: paths => ipcRenderer.invoke('chan:attach-library', paths),
  saveLibrary: (path, url, name) => ipcRenderer.invoke('chan:save-library', path, url, name),
  createFolder: (path, name) => ipcRenderer.invoke('chan:mkdir-library', path, name),
  renameLibrary: (path, name) => ipcRenderer.invoke('chan:rename-library', path, name),
  openLibrary: path => ipcRenderer.invoke('chan:open-library', path),
}

contextBridge.exposeInMainWorld('chan', api)
