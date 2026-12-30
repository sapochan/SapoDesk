import type { LocalEntry, LocalListing } from './composer'
import type { Result } from './domain'

export interface FileOperation {
  kind: 'mkdir' | 'rename' | 'duplicate' | 'copy' | 'move' | 'trash' | 'import' | 'size' | 'undo' | 'redo'
  paths: string[]
  versions?: Record<string, string>
  destinationVersion?: string
  directories?: boolean
  destination?: string // pasta relativa, '' = raiz
  names?: string[] // mkdir e rename, na ordem dos caminhos
}
export interface FileConflict {
  source: string
  target: string
  kind: 'file' | 'directory' | 'mixed' | 'published'
}
export interface ConflictAnswer {
  action: 'both' | 'skip' | 'replace' | 'merge' | 'cancel'
  remaining?: boolean
}
export interface FileProgress {
  completed: number
  total: number
  path: string
  totalBytes?: number
  bytes?: number
  failures?: number
}
export interface FileChange {
  historyId?: string // remoção reversível e recriação dentro da mesma sessão
  from?: string
  to?: string // sem from para criações e cópias, sem to para remoções
}
export interface FileRecovery {
  batches: { ids: string[]; changes: FileChange[] }[]
  notices: string[]
}
export interface FileReport {
  journalIds?: string[]
  changes: FileChange[]
  failures: {path: string; error: string}[]
  cancelled: boolean
  skipped: string[]
  sizes?: Record<string, number>
  message?: string
}
export interface ScanResult extends LocalListing {
  version: string
  entries: (LocalEntry & {created?: number; version: string})[]
  token: string
  free?: number
}
export interface FileClient {
  recoverLibrary(token: string): Promise<Result<FileRecovery>>
  acknowledgeLibrary(token: string, ids: string[]): Promise<Result<string[]>>
  scanLibrary(path: string, recursive: boolean, panel: string, fresh?: boolean): Promise<Result<ScanResult>>
  releaseLibrary(): Promise<Result<void>>
  cancelDuplicates(): Promise<Result<void>>
  cancelScan(panel: string): Promise<Result<void>>
  operate(token: string, op: FileOperation): Promise<Result<FileReport>>
  dropFiles(token: string, destination: string, destinationVersion?: string): Promise<Result<FileReport>>
  cancelOperation(): Promise<Result<void>>
  onProgress(handler: (event: FileProgress) => void): () => void
  onFilesChanged(handler: () => void): () => void
  revealFile(token: string, path: string): Promise<Result<void>>
  copyPaths(token: string, paths: string[]): Promise<Result<void>>
}

export function formatBytes(bytes: number | undefined) {
  if (bytes === undefined) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' KiB'
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' GiB'
  return (bytes / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MiB'
}
