import { contextBridge, ipcRenderer } from 'electron'

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('sapoPostingConfirmation', (token: string, result: unknown, password: unknown) => {
    ipcRenderer.send('chan:official-post-confirmation', token, result, password)
  })
}
