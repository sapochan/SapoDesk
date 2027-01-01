import { useEffect, useState } from 'react'
import { principalProfile, profileNameLimit, type LocalProfile, type ProfileList } from '../shared/profiles'
import type { Result } from '../shared/domain'
import { request } from './Panel'
import { Menu, MenuAction } from './ui'

function label(profile: LocalProfile) {
  return profile.id === principalProfile && profile.name !== 'Principal' ? profile.name + ' (Principal)' : profile.name
}

export function useProfiles(flush: () => boolean, notify: (message: string) => void) {
  const [list, setList] = useState<ProfileList>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    // As demonstrações podem fornecer uma API parcial.
    if (!window.chan.profiles) return
    void request(() => window.chan.profiles()).then(result => {
      if (result.ok) setList(result.value)
      else setError(result.error)
    })
  }, [])

  async function update(operation: () => Promise<Result<ProfileList>>) {
    setBusy(true)
    setError('')
    const result = await request(operation)
    setBusy(false)
    if (result.ok) setList(result.value)
    else setError(result.error)
    return result.ok
  }

  async function select(id: string) {
    if (!flush()) {
      notify('Não foi possível salvar as alterações do perfil atual.')
      return
    }
    setBusy(true)
    const result = await request(() => window.chan.switchProfile(id))
    setBusy(false)
    if (!result.ok) notify(result.error)
  }

  async function resetBrowsingData() {
    const reset = window.chan.resetBrowsingData
    if (!reset) return
    if (!flush()) {
      setError('Não foi possível salvar as alterações do perfil atual.')
      return
    }
    setBusy(true)
    setError('')
    const result = await request(reset)
    setBusy(false)
    if (!result.ok) setError(result.error)
  }

  return { list, error, busy, update, select, resetBrowsingData }
}

type Profiles = ReturnType<typeof useProfiles>

export function QuickProfiles({ state, settings }: { state: Profiles; settings: () => void }) {
  const { list, busy, select } = state
  if (!list || list.profiles.length < 2) return null
  const active = list.profiles.find(profile => profile.id === list.active)!
  return <Menu label={'Perfis · ' + label(active)} icon="profile" popupClass="profile-menu">
    {close => <>
      <div className="menu-fields">{label(active)} · Ativo</div>
      {list.profiles.filter(profile => profile.id !== active.id).map(profile =>
        <MenuAction key={profile.id} disabled={busy} onClick={() => { close(); void select(profile.id) }}>{label(profile)}</MenuAction>)}
      <footer><MenuAction onClick={() => { close(); settings() }}>Gerenciar perfis</MenuAction></footer>
    </>}
  </Menu>
}

export function ProfileSettings({ state }: { state: Profiles }) {
  const { list, error, busy, update, select, resetBrowsingData } = state
  const [editing, setEditing] = useState<LocalProfile>()
  const [name, setName] = useState('')
  const active = list?.profiles.find(profile => profile.id === list.active)
  if (!list && !error && !window.chan.resetBrowsingData) return null
  return <section className="settings-group profile-settings" aria-label="Perfis">
    <h2>Perfis</h2>
    {window.chan.resetBrowsingData && <div className="setting-row">
      <button type="button" className="secondary" disabled={busy} onClick={() => void resetBrowsingData()}>
        Redefinir dados de navegação
      </button>
    </div>}
    {list && <details className="profile-management">
      <summary>Gerenciar perfis{active && ' · ' + label(active)}</summary>
      {list.profiles.map(profile => <div className="setting-row" key={profile.id}>
        <span className="profile-name">{label(profile)} {profile.id === list.active && <small>· Ativo</small>}</span>
        <div className="profile-actions">
          {profile.id !== list.active && <button type="button" className="secondary" disabled={busy}
            onClick={() => void select(profile.id)}>Alternar</button>}
          <button type="button" className="ghost" disabled={busy} onClick={() => { setEditing(profile); setName(profile.name) }}>Renomear</button>
          {profile.id !== principalProfile && <button type="button" className="ghost danger" disabled={busy || profile.id === list.active}
            title={profile.id === list.active ? 'Alterne para outro perfil antes de excluir' : undefined}
            onClick={() => void update(() => window.chan.removeProfile(profile.id))}>Excluir</button>}
        </div>
      </div>)}
      {!!list.archived?.length && <h3>Dados pessoais preservados</h3>}
      {list.archived?.map(profile => <div className="setting-row" key={profile.id}>
        <span className="profile-name">{label(profile)}</span>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => void update(() => window.chan.restoreProfile(profile.id))}>Restaurar perfil</button>
      </div>)}
      <form className="setting-row profile-form" onSubmit={async event => {
        event.preventDefault()
        if (!name.trim() || busy) return
        if (await update(() => editing ? window.chan.renameProfile(editing.id, name) : window.chan.createProfile(name))) {
          setEditing(undefined)
          setName('')
        }
      }}>
        <label>{editing ? 'Renomear ' + label(editing) : 'Novo perfil'}
          <input value={name} onChange={event => setName(event.target.value)} maxLength={profileNameLimit} required disabled={busy} />
        </label>
        <div className="profile-actions">
          {editing && <button type="button" className="ghost" disabled={busy}
            onClick={() => { setEditing(undefined); setName('') }}>Cancelar</button>}
          <button className="secondary" disabled={busy || !name.trim()}>{editing ? 'Salvar nome' : 'Criar perfil'}</button>
        </div>
      </form>
    </details>}
    {(error || list?.warning) && <p role="alert">{error || list?.warning}</p>}
  </section>
}
