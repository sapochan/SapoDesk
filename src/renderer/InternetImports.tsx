import { useContext, useEffect, useState } from 'react'
import { attachmentLimit, type Transfer } from '../shared/internet'
import { formatBytes } from '../shared/files'
import type { DraftFile, PostingTarget } from '../shared/composer'
import { ComposerContext } from './Composer'
import { useEventCallback, tabKey } from './state'
import { Toast } from './Toast'

export function InternetImports() {
  const composer = useContext(ComposerContext)!
  const [progress, set] = useState<Transfer>()
  const receive = useEventCallback((target: PostingTarget, file: DraftFile) => {
    const key = tabKey(target)
    const issue = attachmentLimit(file, composer.drafts.get(key).files, composer.options[key])
    if (issue) return issue
    composer.append(target, [file])
    composer.drafts.flush()
  })
  const configured = useEventCallback((name: string) => {
    composer.setLibraryConfigured(true)
    composer.setLibraryName(name)
  })
  useEffect(() => window.chan.imageProgress?.(set), [])
  useEffect(() => window.chan.imageLibrary?.(configured), [configured])
  useEffect(() => window.chan.imageAttachment?.(receive), [receive])
  if (!progress?.message) return null
  const { active, message, error, received, total } = progress
  return <Toast key={active ? 'active' : message} transient={!active && !error} label="Importação de imagens"
    dismiss={active ? undefined : () => set(undefined)}
    actions={active && <><progress value={total ? received : undefined} max={total} />
      {formatBytes(received)}<button className="secondary" onClick={() => void window.chan.cancelImages()}>Cancelar</button></>}>
    {message}
  </Toast>
}
