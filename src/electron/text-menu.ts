import { Menu, type BrowserWindow } from 'electron'

export function installTextMenu(window: BrowserWindow) {
  window.webContents.on('context-menu', (_, { isEditable, editFlags, selectionText, mediaType }) => {
    if (!isEditable) {
      if (mediaType === 'none' && selectionText && editFlags.canCopy) {
        Menu.buildFromTemplate([{ role: 'copy', label: 'Copiar' }]).popup({ window })
      }
      return
    }
    Menu.buildFromTemplate([
      { role: 'undo', label: 'Desfazer', enabled: editFlags.canUndo },
      { role: 'redo', label: 'Refazer', enabled: editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', label: 'Recortar', enabled: editFlags.canCut },
      { role: 'copy', label: 'Copiar', enabled: editFlags.canCopy },
      { role: 'paste', label: 'Colar' },
      { type: 'separator' },
      { role: 'selectAll', label: 'Selecionar tudo', enabled: editFlags.canSelectAll },
    ]).popup({ window })
  })
}
