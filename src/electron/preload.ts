import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ChanClient, Result } from '../shared/domain'
import type { Progress } from '../shared/editor'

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

// Só o gesto real sobre o editor pode fornecer caminhos ao processo principal.
// Um vídeo grande é copiado em fluxo, sem transitar pelo heap do renderer.
let editorDrop:string[] = []
window.addEventListener('drop', event=>{
  editorDrop = []
  if (!event.isTrusted || !(event.target instanceof Element) || !event.target.closest('.media-editor:not([hidden])')) return
  const paths = Array.from(event.dataTransfer?.files ?? [], file=>webUtils.getPathForFile(file))
  if (!paths.length || !paths.every(Boolean)) return
  editorDrop = paths
  setTimeout(()=>{ if (editorDrop===paths) editorDrop=[] },0)
},true)

const editorListeners = new Map<string, Progress>()
ipcRenderer.on('chan:editor-progress', (_event, tab: string, fraction: number, message: string) => {
  editorListeners.get(tab)?.(fraction, message)
})

// O PNG é obtido no Chromium isolado. A página não ganha acesso aos bytes
// do download nem a uma operação genérica de escrita na área de transferência.
let copying = false
async function copyImage(url: string, internet = false): Promise<Result<void>> {
  if (copying) return { ok:false, error:'Aguarde a cópia atual.' }
  copying = true
  let bitmap: ImageBitmap | undefined
  let canvas: OffscreenCanvas | undefined
  try {
    const original: Result<{bytes:Uint8Array<ArrayBuffer>; mime:string} | undefined> = await ipcRenderer.invoke(internet ? 'chan:image-copy' : 'chan:editor-copy-image', url)
    if (!original.ok) return original
    if (!original.value) return {ok:true, value:undefined} // GIF ou WebP copiado com os bytes originais.
    bitmap = await createImageBitmap(new Blob([original.value.bytes], {type:original.value.mime}))
    if (bitmap.width * bitmap.height > 32_000_000 || Math.max(bitmap.width, bitmap.height) > 8192) {
      return { ok:false, error:'Copie uma imagem de até 32 MP e 8192 px por lado.' }
    }
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
    const png = await canvas.convertToBlob({type:'image/png'})
    if (png.size > 64 * 1024 ** 2) return { ok:false, error:'A imagem em PNG excede 64 MiB.' }
    return await ipcRenderer.invoke('chan:editor-copy-png', await png.arrayBuffer())
  } catch {
    return { ok:false, error:'Não foi possível copiar esta imagem.' }
  } finally {
    bitmap?.close()
    if (canvas) canvas.width = 0
    copying = false
  }
}

const api: ChanClient = {
  profiles: () => ipcRenderer.invoke('chan:profiles'),
  createProfile: name => ipcRenderer.invoke('chan:profile-create', name),
  renameProfile: (id, name) => ipcRenderer.invoke('chan:profile-rename', id, name),
  restoreProfile: id => ipcRenderer.invoke('chan:profile-restore', id),
  removeProfile: id => ipcRenderer.invoke('chan:profile-remove', id),
  switchProfile: id => ipcRenderer.invoke('chan:profile-switch', id),
  resetBrowsingData: () => ipcRenderer.invoke('chan:reset-browsing-data'),
  editorCopyImage: url => copyImage(url),
  hasEditorDrop: () => editorDrop.length>0,
  editorOpenDrop: (tab,gif) => {
    const paths = editorDrop
    editorDrop = []
    return ipcRenderer.invoke('chan:editor-open-drop',tab,paths,gif)
  },
  editorOpen: (tab,input) => ipcRenderer.invoke('chan:editor-open', tab, input),
  editorFrameImage: id => ipcRenderer.invoke('chan:editor-frame-image', id),
  editorAddFrames: (id,inputs) => ipcRenderer.invoke('chan:editor-add-frames', id, inputs),
  editorStep: (id,time,direction) => ipcRenderer.invoke('chan:editor-step', id, time, direction),
  editorThumb: (id,time) => ipcRenderer.invoke('chan:editor-thumb', id, time),
  editorChooseSave: (id,name) => ipcRenderer.invoke('chan:editor-choose-save', id, name),
  editorRender: (id,input) => ipcRenderer.invoke('chan:editor-render', id, input),
  editorPublish: (id,to,name) => ipcRenderer.invoke('chan:editor-publish', id, to, name),
  editorCancel: tab => ipcRenderer.invoke('chan:editor-cancel', tab),
  editorRelease: (id,rejected) => ipcRenderer.invoke('chan:editor-release', id, rejected),
  editorClose: tab => ipcRenderer.invoke('chan:editor-close', tab),
  editorProgress: (tab,handler) => {
    editorListeners.set(tab, handler)
    return () => { if (editorListeners.get(tab) === handler) editorListeners.delete(tab) }
  },
  editorRequest: handler => {
    const listener = (_event: Electron.IpcRendererEvent, entry: Parameters<typeof handler>[0]) => handler(entry)
    ipcRenderer.on('chan:editor-request', listener)
    return () => { ipcRenderer.removeListener('chan:editor-request', listener) }
  },
  hasLocalDrop: () => drop.length > 0,
  searchImages: (input, initial) => ipcRenderer.invoke('chan:image-search', input, initial),
  imagePanel: (id, command) => ipcRenderer.invoke('chan:image-panel', id, command),
  browserStatus: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:browser-status', listener)
    return () => { ipcRenderer.removeListener('chan:browser-status', listener) }
  },
  copyResult: (url, address) => address ? ipcRenderer.invoke('chan:image-copy', url, true) : copyImage(url, true),
  importImages: (input, sources, action) => ipcRenderer.invoke('chan:image-import', input, sources, action),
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
  catalog: (board, fresh) => ipcRenderer.invoke('chan:catalog', board, fresh),
  thread: (board, id, fresh) => ipcRenderer.invoke('chan:thread', board, id, fresh),
  boardFlags: (board, page, ids) => ipcRenderer.invoke('chan:board-flags', board, page, ids),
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
  formOptions: (target, force) => ipcRenderer.invoke('chan:form-options', target, force),
  publishPost: (target, draft, password) => ipcRenderer.invoke('chan:publish', target, draft, password),
  reviewPost: (target, draft, password) => ipcRenderer.invoke('chan:review', target, draft, password),
  postingEvents: handler => {
    const listener = (_event: Electron.IpcRendererEvent, value: Parameters<typeof handler>[0]) => handler(value)
    ipcRenderer.on('chan:posting-event', listener)
    return () => { ipcRenderer.removeListener('chan:posting-event', listener) }
  },
  deleteOwn: (target, password) => ipcRenderer.invoke('chan:delete-own', target, password),
  personalPosts: process.argv.includes('--sapodesk-acervo') ? () => ipcRenderer.invoke('chan:personal-posts') : undefined,
  deletionPasswordSettings: () => ipcRenderer.invoke('chan:deletion-password-settings'),
  setDefaultDeletionPassword: password => ipcRenderer.invoke('chan:set-default-deletion-password', password),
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
