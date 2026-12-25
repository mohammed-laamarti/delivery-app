import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { saveAuth } from '../src/auth'
import { AccountPage } from '../src/components/AccountPage'
import { Topbar } from '../src/components/Topbar'
import { Sidebar } from '../src/components/Sidebar'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ApiError } from '../src/api/http'
import * as api from '../src/api/client'

vi.mock('../src/api/client', async importOriginal => ({
  ...await importOriginal<typeof api>(),
  fetchMyAccount: vi.fn(),
  updateMyAccount: vi.fn(),
  fetchDashboardData: vi.fn(),
  subscribeToRealtimeChanges: vi.fn(() => vi.fn()),
}))

const profile: api.AccountProfile = { id: 1, name: 'Administrateur', phone: '0600000000', role: 'ADMIN', active: true }

beforeEach(() => {
  sessionStorage.clear()
  vi.mocked(api.fetchMyAccount).mockReset().mockResolvedValue(profile)
  vi.mocked(api.updateMyAccount).mockReset()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

it('prefills the form with the connected account', async () => {
  render(<AccountPage onSaved={vi.fn()} />)

  expect(await screen.findByDisplayValue('0600000000')).toBeTruthy()
  expect(screen.getByDisplayValue('Administrateur')).toBeTruthy()
})

it('sends the new phone, the new password and the current password', async () => {
  const saved = { ...profile, phone: '0611223344' }
  vi.mocked(api.updateMyAccount).mockResolvedValue(saved)
  const onSaved = vi.fn()
  render(<AccountPage onSaved={onSaved} />)
  await screen.findByDisplayValue('0600000000')

  fill('Téléphone', '0611223344')
  fill('Nouveau mot de passe', 'nouveau1')
  fill('Confirmer le nouveau mot de passe', 'nouveau1')
  fill('Mot de passe actuel', 'admin123')
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(await screen.findByText('Vos informations ont été enregistrées.')).toBeTruthy()
  expect(api.updateMyAccount).toHaveBeenCalledWith({ name: 'Administrateur', phone: '0611223344', currentPassword: 'admin123', newPassword: 'nouveau1' })
  expect(onSaved).toHaveBeenCalledWith(saved)
  expect((screen.getByLabelText('Nouveau mot de passe') as HTMLInputElement).value).toBe('')
  expect((screen.getByLabelText('Confirmer le nouveau mot de passe') as HTMLInputElement).value).toBe('')
  expect((screen.getByLabelText('Mot de passe actuel') as HTMLInputElement).value).toBe('')
})

it('refuses to send a new password that does not match its confirmation', async () => {
  render(<AccountPage onSaved={vi.fn()} />)
  await screen.findByDisplayValue('0600000000')

  fill('Nouveau mot de passe', 'nouveau1')
  fill('Confirmer le nouveau mot de passe', 'nouveua1')
  fill('Mot de passe actuel', 'admin123')
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Les deux mots de passe ne correspondent pas.')
  expect(api.updateMyAccount).not.toHaveBeenCalled()
})

it('gives the mobile bottom bar one column per navigation entry', () => {
  // At small widths the sidebar becomes a one-row bar that clips any extra row.
  render(<Sidebar activePage="dashboard" onNavigate={vi.fn()} returnsCount={0} />)
  const entries = screen.getAllByRole('button').length
  const css = readFileSync(resolve(__dirname, '../src/App.css'), 'utf8')
  const columns = [...css.matchAll(/\.sidebar nav\{[^}]*grid-template-columns:repeat\((\d+)/g)].map((match) => Number(match[1]))

  expect(columns.length).toBeGreaterThan(0)
  for (const count of columns) expect(count).toBe(entries)
})

it('shows the server message and keeps the form when the current password is wrong', async () => {
  vi.mocked(api.updateMyAccount).mockRejectedValue(new ApiError('Mot de passe actuel incorrect.', 400))
  const onSaved = vi.fn()
  render(<AccountPage onSaved={onSaved} />)
  await screen.findByDisplayValue('0600000000')

  fill('Téléphone', '0611223344')
  fill('Mot de passe actuel', 'faux-mdp')
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Mot de passe actuel incorrect.')
  expect(onSaved).not.toHaveBeenCalled()
  expect((screen.getByLabelText('Téléphone') as HTMLInputElement).value).toBe('0611223344')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer' })).toHaveProperty('disabled', false))
})

it('opens the account page from the top bar', () => {
  const onOpenAccount = vi.fn()
  render(<Topbar title="Vue generale" selectedDate="2026-12-25" maxDate="2026-12-25" onDateChange={vi.fn()} onLogout={vi.fn()} adminName="Karim Admin" onOpenAccount={onOpenAccount} />)

  expect(screen.getByText('Karim Admin')).toBeTruthy()
  expect(screen.getByText('KA')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Mon compte' }))
  expect(onOpenAccount).toHaveBeenCalledTimes(1)
})

it('keeps the new admin name after a reload', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  vi.mocked(api.fetchDashboardData).mockResolvedValue({ packages: [], drivers: [], overview: { date: '2026-12-25', totalPackages: 0, confirmedPackages: 0, deliveredPackages: 0, postponedPackages: 0, inProgressPackages: 0, returnedPackages: 0, drivers: [] } })
  vi.mocked(api.updateMyAccount).mockResolvedValue({ ...profile, name: 'Karim' })
  saveAuth({ userId: 1, name: 'Administrateur', role: 'ADMIN', token: 't' })
  render(<App />)

  // The sidebar entry and the top bar block both open the page.
  fireEvent.click((await screen.findAllByRole('button', { name: 'Mon compte' }))[0])
  await screen.findByDisplayValue('0600000000')
  fill('Nom complet', 'Karim')
  fill('Mot de passe actuel', 'admin123')
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

  expect(await screen.findByText('Karim')).toBeTruthy()
  expect(JSON.parse(sessionStorage.getItem('delivery-auth')!).name).toBe('Karim')
})
