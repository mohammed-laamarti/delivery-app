import { formatMoroccoDateTime } from '../time'

type TopbarProps = { title: string; selectedDate: string; maxDate: string; onDateChange: (date: string) => void; onLogout: () => void; adminName: string; onOpenAccount: () => void }

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('fr-FR')
}

export function Topbar({ title, selectedDate, maxDate, onDateChange, onLogout, adminName, onOpenAccount }: TopbarProps) {
  const date = formatMoroccoDateTime(new Date(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    .toLocaleUpperCase('fr-FR')

  return <header className="topbar">
    <div className="topbar-heading">
      <p className="eyebrow">{date}</p>
      <h1>{title}</h1>
    </div>
    <div className="topbar-right">
      <label className="global-date-filter">
        <span>Journée affichée</span>
        <input type="date" value={selectedDate} max={maxDate} onChange={(event) => onDateChange(event.target.value)} />
      </label>
      <div className="topbar-admin">
        <button className="topbar-account" type="button" onClick={onOpenAccount} aria-label="Mon compte" title="Mon compte">
          <div className="top-avatar">{initials(adminName)}</div>
          <div className="topbar-admin-info"><strong>{adminName}</strong><small>Administrateur</small></div>
        </button>
        <button className="topbar-link topbar-logout" type="button" onClick={onLogout} aria-label="Se déconnecter" title="Se déconnecter">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-6" /></svg>
          <span>Se déconnecter</span>
        </button>
      </div>
    </div>
  </header>
}
