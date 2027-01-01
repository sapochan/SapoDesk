import { useEffect, useRef } from 'react'
import image from './assets/nao_faca_flood.png'
import { Icon } from './ui'

export function FloodDialog({ detail, dismiss }: { detail: string; dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.setAttribute('closedby', 'any')
    node.showModal()
  }, [])
  const message = detail.replace(/^não floode[!:.]?(?:\n|$)/i, '').trim()

  return <dialog ref={dialog} className="flood-dialog" aria-labelledby="flood-title" onClose={dismiss}>
    <header>
      <h2 id="flood-title">Não Floode</h2>
      <button className="icon-button" type="button" autoFocus aria-label="Fechar aviso"
        onClick={() => dialog.current?.close()}><Icon name="close" /></button>
    </header>
    <img src={image} alt="" width={220} />
    {message && <p>{message}</p>}
    <p>O site recusou a publicação. Seu rascunho foi mantido.</p>
  </dialog>
}
