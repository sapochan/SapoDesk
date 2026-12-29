import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ChanClient } from '../shared/domain'

// O renderer não recebe nem fornece caminhos nativos. Consumir o gesto uma única vez.
let drop: string[] = []
window.addEventListener('drop', event => {
  drop = []
  if (!event.isTrusted || !(event.target instanceof Element) || !event.target.closest('.library')) return
  if (!event.dataTransfer || !['copy', 'all', 'copyMove', 'copyLink', 'uninitialized'].includes(event.dataTransfer.effectAllowed)) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    return
  }
  event.dataTransfer.dropEffect = 'copy'
  const paths = Array.from(event.dataTransfer?.files ?? [], file => webUtils.getPathForFile(file)).filter(Boolean)
  drop = paths
  setTimeout(() => { if (drop === paths) drop = [] }, 0)
}, true)

const api: ChanClient = {
  hasLocalDrop: () => drop.length > 0,
  searchImages: input => ipcRenderer.invoke('chan:image-search', input),
  importImages: (input, sources) => ipcRenderer.invoke('chan:image-import', input, sources),
  cancelImages: () => ipcRenderer.invoke('chan:image-cancel'),
  saveDraftImage: id => ipcRenderer.invoke('chan:image-save', id),
  imageProgress: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:image-progress', listener)
    return () => { ipcRenderer.removeListener('chan:image-progress', listener) }
  },
  imageLibrary: handler => {
    const listener = (_event: Electron.IpcRendererEvent, name: string) => handler(name)
    ipcRenderer.on('chan:image-library', listener)
    return () => { ipcRenderer.removeListener('chan:image-library', listener) }
  },
  imageAttachment: handler => {
    const listener = (_event: Electron.IpcRendererEvent, ...args: Parameters<typeof handler>) => {
      void ipcRenderer.invoke('chan:image-confirm', args[1].id, handler(...args))
    }
    ipcRenderer.on('chan:image-attachment', listener)
    return () => { ipcRenderer.removeListener('chan:image-attachment', listener) }
  },
  archiveList: query => ipcRenderer.invoke('chan:archive-list', query),
  archiveRead: key => ipcRenderer.invoke('chan:archive-read', key),
  archiveSave: input => ipcRenderer.invoke('chan:archive-save', input),
  archiveExtract: (key, postId) => ipcRenderer.invoke('chan:archive-extract', key, postId),
  archiveObserve: (board, id, ids) => ipcRenderer.invoke('chan:archive-observe', board, id, ids),
  archiveAuto: (key, enabled) => ipcRenderer.invoke('chan:archive-auto', key, enabled),
  archiveCancel: key => ipcRenderer.invoke('chan:archive-cancel', key),
  archiveRetry: (key, youtube) => ipcRenderer.invoke('chan:archive-retry', key, youtube),
  archiveCovers: enabled => ipcRenderer.invoke('chan:archive-covers', enabled),
  archiveRemove: keys => ipcRenderer.invoke('chan:archive-remove', keys),
  archiveEvents: handler => {
    const listener = () => handler()
    ipcRenderer.on('chan:archive-event', listener)
    return () => { ipcRenderer.removeListener('chan:archive-event', listener) }
  },
  recoverLibrary: token => ipcRenderer.invoke('chan:recover-library', token),
  acknowledgeLibrary: (token, ids) => ipcRenderer.invoke('chan:acknowledge-library', token, ids),
  scanLibrary: (...args) => ipcRenderer.invoke('chan:scan', ...args),
  releaseLibrary: () => ipcRenderer.invoke('chan:release-library'),
  cancelDuplicates: () => ipcRenderer.invoke('chan:cancel-duplicates'),
  cancelScan: panel => ipcRenderer.invoke('chan:cancel-scan', panel),
  operate: (token, op) => ipcRenderer.invoke('chan:operate', token, op),
  dropFiles: (token, destination, version) => {
    const paths = drop
    drop = []
    if (!paths.length) return Promise.resolve({ ok: false, error: 'Solte arquivos locais do sistema.' })
    return ipcRenderer.invoke('chan:drop-files', token, destination, paths, version)
  },
  revealFile: (token, path) => ipcRenderer.invoke('chan:reveal', token, path),
  copyPaths: (token, paths) => ipcRenderer.invoke('chan:copy-paths', token, paths),
  cancelOperation: () => ipcRenderer.invoke('chan:cancel-operation'),
  onProgress: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:file-progress', listener)
    return () => { ipcRenderer.removeListener('chan:file-progress', listener) }
  },
  onFilesChanged: handler => {
    const listener = () => handler()
    ipcRenderer.on('chan:files-changed', listener)
    return () => { ipcRenderer.removeListener('chan:files-changed', listener) }
  },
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
  libraryDuplicates: path => ipcRenderer.invoke('chan:library-duplicates', path),
  attachLibrary: (paths, token, versions) => ipcRenderer.invoke('chan:attach-library', paths, token, versions),
  saveLibrary: (...args) => ipcRenderer.invoke('chan:save-library', ...args),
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
