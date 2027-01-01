import { WebContentsView, session } from 'electron'
import { cp, lstat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { legacyHistoryKey } from './personal-history'

export async function readLegacyHistory(data: string, origins: string[]) {
  const storage = join(data, 'Local Storage')
  const info = await lstat(storage).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!info) return []
  if (!info.isDirectory()) throw new Error('LocalStorage antigo inválido.')

  const scratch = await mkdtemp(join(tmpdir(), 'sapodesk-history-'))
  try {
    // O Chromium só abre uma cópia do LocalStorage do renderer. A partição do site
    // e suas credenciais não participam da leitura.
    await cp(storage, join(scratch, 'Local Storage'), {
      recursive: true,
      async filter(path) {
        const info = await lstat(path)
        if (!info.isDirectory() && !info.isFile()) throw new Error('Arquivo inesperado no LocalStorage antigo.')
        return true
      },
    })
    const reader = session.fromPath(scratch, { cache: false })
    const respond = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
    reader.protocol.handle('file', respond)
    reader.protocol.handle('http', respond)
    const view = new WebContentsView({ webPreferences: { session: reader, sandbox: true } })
    try {
      const records: (string | null)[] = []
      for (const origin of new Set(origins)) {
        await view.webContents.loadURL(origin)
        records.push(await view.webContents.executeJavaScript('localStorage.getItem(' + JSON.stringify(legacyHistoryKey) + ')'))
      }
      return records
    } finally {
      view.webContents.close()
      reader.protocol.unhandle('file')
      reader.protocol.unhandle('http')
    }
  } finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }) }
}
