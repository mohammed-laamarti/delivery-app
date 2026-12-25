import { type FormEvent, useEffect, useState } from 'react'
import { fetchMyAccount, updateMyAccount, type AccountProfile } from '../api/client'
import { errorMessage } from '../api/http'

type AccountPageProps = { onSaved: (profile: AccountProfile) => void }

/** Lets the connected admin change their name, login phone and password. */
export function AccountPage({ onSaved }: AccountPageProps) {
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let mounted = true
    void fetchMyAccount()
      .then((profile) => { if (mounted) { setName(profile.name); setPhone(profile.phone) } })
      .catch((loadError) => { if (mounted) setError(errorMessage(loadError)) })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')
    // A mistyped new password would lock out the only admin.
    if (newPassword !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.')
      return
    }
    setSaving(true)
    try {
      const profile = await updateMyAccount({ name, phone, currentPassword, newPassword })
      setName(profile.name)
      setPhone(profile.phone)
      setNewPassword('')
      setConfirmPassword('')
      setCurrentPassword('')
      setSuccess('Vos informations ont été enregistrées.')
      onSaved(profile)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const passwordType = showPasswords ? 'text' : 'password'
  return <>
    <div className="page-intro"><div><h2>Mon compte</h2><p>Modifiez votre numéro de connexion et votre mot de passe.</p></div></div>
    {error && <p className="driver-message error" role="alert">{error}</p>}
    {success && <p className="driver-message success" role="status">{success}</p>}
    {loading ? <div className="panel empty-state">Chargement du compte...</div> : <form className="panel driver-form account-form" onSubmit={handleSubmit}>
      <h3>Informations de connexion</h3>
      <div className="form-grid">
        <label><span>Nom complet</span><input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label><span>Téléphone</span><input required type="tel" autoComplete="username" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <label><span>Nouveau mot de passe</span><div className="password-field"><input type={passwordType} minLength={6} autoComplete="new-password" placeholder="Laisser vide pour conserver" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><button type="button" className="password-visibility" onClick={() => setShowPasswords((visible) => !visible)}>{showPasswords ? 'Masquer' : 'Afficher'}</button></div></label>
        <label><span>Confirmer le nouveau mot de passe</span><input type={passwordType} minLength={6} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        <label><span>Mot de passe actuel</span><input required type={passwordType} autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
        <div className="form-actions"><button className="primary-button" disabled={saving}>{saving ? 'Enregistrement...' : 'Enregistrer'}</button></div>
      </div>
    </form>}
  </>
}
