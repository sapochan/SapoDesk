import { contextBridge, ipcRenderer } from 'electron'

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('sapoPostingConfirmation', (token: string, result: unknown, password: unknown) => {
    ipcRenderer.send('chan:official-post-confirmation', token, result, password)
  })
  contextBridge.exposeInMainWorld('sapoPostingFlags', (token: string, stage: string, automatic: boolean, manual: boolean, counts: number[]) => {
    ipcRenderer.send('chan:official-post-flags', token, stage, automatic, manual, counts)
  })
}
