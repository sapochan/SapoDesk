import { useEffect, useRef, useState } from 'react'
import type { DeletionTarget } from '../shared/composer'
import { request } from './Panel'

export function DeleteDialog({ target, dismiss, confirmed }: {
  target: DeletionTarget; dismiss: () => void; confirmed: (target: DeletionTarget) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  const title = target.kind === 'thread' ? 'Excluir fio' : target.kind === 'post' ? 'Excluir post' : 'Excluir somente anexos'

  return <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-title" onCancel={event => {
    event.preventDefault()
    if (!busy) dismiss()
  }}>
    <h2 id="delete-title">{title} #{target.postId}</h2>
    <p>{target.kind === 'thread' ? 'O fio inteiro será removido do servidor.'
      : target.kind === 'attachments' ? 'Os arquivos serão removidos do servidor. O texto do post será mantido.'
      : 'O post será removido do servidor.'}</p>
    <form onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      setBusy(true)
      setError('')
      const result = await request(() => window.chan.deleteOwn(target, password))
      setBusy(false)
      if (result.ok) confirmed(result.value)
      else setError(result.error)
    }}>
      <label>Senha de exclusão <input type="password" autoComplete="off" maxLength={18} value={password}
        onChange={event => setPassword(event.target.value)} placeholder="Em branco para usar a senha guardada" /></label>
      {error && <p className="feedback" role="alert">{error}</p>}
      {/verifica|site oficial/i.test(error) && <button type="button" className="text-link" onClick={() => void request(() => window.chan.verification())}>Abrir verificação</button>}
      <footer>
        <button type="button" className="secondary" disabled={busy} onClick={dismiss}>Cancelar</button>
        <button type="submit" className="destructive" disabled={busy}>{busy ? 'Verificando exclusão…' : title}</button>
      </footer>
    </form>
  </dialog>
}
