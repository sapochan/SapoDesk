import { contextBridge, ipcRenderer } from 'electron'
import type { ChanClient } from '../shared/domain'

const api: ChanClient = {
  validateBoard: code => ipcRenderer.invoke('chan:validate-board', code),
  discover: () => ipcRenderer.invoke('chan:discover'),
  catalog: board => ipcRenderer.invoke('chan:catalog', board),
  thread: (board, id) => ipcRenderer.invoke('chan:thread', board, id),
  boardPage: (board, page) => ipcRenderer.invoke('chan:board-page', board, page),
  openSite: (board, threadId, view) => ipcRenderer.invoke('chan:open-site', board, threadId, view),
  verification: () => ipcRenderer.invoke('chan:verify'),
  sessionState: () => ipcRenderer.invoke('chan:session-state'),
  sessionEvents: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:session-event', listener)
    return () => { ipcRenderer.removeListener('chan:session-event', listener) }
  },
  copyMediaText: text => ipcRenderer.invoke('chan:copy-media-text', text),
  openEmbed: url => ipcRenderer.invoke('chan:open-embed', url),
  openMedia: (url, reverse) => ipcRenderer.invoke('chan:open-media', url, reverse),
  downloadMedia: (url, name, quick) => ipcRenderer.invoke('chan:download-media', url, name, quick),
  downloadFolder: action => ipcRenderer.invoke('chan:download-folder', action),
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
  libraryStatus: () => ipcRenderer.invoke('chan:library-status'),
  clearLibrary: () => ipcRenderer.invoke('chan:clear-library'),
  listLibrary: (path, offset, query, sort, prioritized, tagged) => ipcRenderer.invoke('chan:list-library', path, offset, query, sort, prioritized, tagged),
  libraryDuplicates: path => ipcRenderer.invoke('chan:library-duplicates', path),
  attachLibrary: paths => ipcRenderer.invoke('chan:attach-library', paths),
  saveLibrary: (path, url, name) => ipcRenderer.invoke('chan:save-library', path, url, name),
  createFolder: (path, name) => ipcRenderer.invoke('chan:mkdir-library', path, name),
  renameLibrary: (path, name) => ipcRenderer.invoke('chan:rename-library', path, name),
  openLibrary: path => ipcRenderer.invoke('chan:open-library', path),
}

contextBridge.exposeInMainWorld('chan', api)

// Não expor uma função de abertura ao renderer. O contexto isolado aceita
// somente uma ação do usuário sobre o rótulo de uma âncora de comentário.
function activateLink(event: MouseEvent | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return
  const element = event.target
  if (!(element instanceof HTMLElement) || !element.dataset.commentLink || !element.matches('.comment .fmt-link[role=link]')) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.isTrusted) return
  if (event instanceof KeyboardEvent) {
    if (event.repeat || event.isComposing) return
  } else {
    const selection = window.getSelection()
    if (event.button !== 0 || (selection && !selection.isCollapsed && selection.containsNode(element, true))) return
  }
  void ipcRenderer.invoke('chan:open-comment-link', element.title, element.dataset.commentLink)
    .catch(() => { /* A janela pode ter sido fechada. */ })
}
document.addEventListener('click', activateLink, true)
document.addEventListener('auxclick', activateLink, true)
document.addEventListener('keydown', activateLink, true)
