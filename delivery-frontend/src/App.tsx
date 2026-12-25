import { lazy, Suspense, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { errorMessage } from './api/http'
import { assignPackage, confirmDriverDeparture, createDriver, createPackage, decideDepotStatus, deleteDriver, deletePackage, deletePackages, downloadDriverManifestPdf, downloadPackagesExcel, fetchAdminPackage, fetchAdminPackagesPage, fetchDashboardData, fetchDepartureScanner, fetchDriver, fetchDriverDailyActivities, fetchDriverInProgressPackages, fetchInProgressCountsByDriver, fetchReturnScanner, registerAgencyArrival, registerDepotArrival, shipReturns, subscribeToRealtimeChanges, updateDriver, updatePackage, type DashboardOverview } from './api/client'
import { fetchReturnPackagesPage } from './api/client'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { StatCard } from './components/StatCard'
import { PackageTable } from './components/PackageTable'
import { ExcelImportButton } from './components/ExcelImportButton'
import { LoginPage } from './components/LoginPage'
import { AccountPage } from './components/AccountPage'
import { playValidatedScanSound } from './scanFeedback'
import type { ScannedTicket } from './components/TicketOcrScanner'
import { Pagination } from './components/Pagination'
import { clearAuth, getAuth, saveAuth, type AuthUser } from './auth'
import { moroccoTodayIso } from './time'
import type { DeliveryPackage, Driver, Page } from './types'

const DriverPage = lazy(() => import('./components/DriverPage').then((module) => ({ default: module.DriverPage })))
const BarcodeScanner = lazy(() => import('./components/BarcodeScanner').then((module) => ({ default: module.BarcodeScanner })))
const TicketOcrScanner = lazy(() => import('./components/TicketOcrScanner').then((module) => ({ default: module.TicketOcrScanner })))

const pageTitles: Record<Page, string> = { dashboard: 'Vue generale', packages: 'Colis', reception: 'Réception agence', scanner: 'Confirmation de départ', drivers: 'Livreurs', 'driver-details': 'Colis du livreur', returns: 'Retours', account: 'Mon compte' }
type Refresh = () => Promise<void>
const TABLE_PAGE_SIZE = 25
/** Driver page filter listing every parcel still in delivery, whatever the selected day. */
const ALL_DAYS_IN_PROGRESS = 'EN COURS TOUS LES JOURS'
type DriverPackagesFilter = 'TOUS' | DeliveryPackage['status'] | typeof ALL_DAYS_IN_PROGRESS
const DRIVER_PAGE_SIZE = 6

function todayIsoDate() {
  return moroccoTodayIso()
}

function pageItems<T>(items: T[], page: number, pageSize: number) {
  const start = (Math.min(page, Math.max(1, Math.ceil(items.length / pageSize))) - 1) * pageSize
  return items.slice(start, start + pageSize)
}

function matchesPackageSearch(item: DeliveryPackage, query: string) {
  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery) return true
  const textMatches = [item.trackingCode, item.recipient, item.city, item.phone ?? '']
    .some((value) => value.toLowerCase().includes(normalizedQuery))
  const phoneQuery = normalizedQuery.replace(/\D/g, '')
  const isPhoneSearch = /^[\d\s()+.-]+$/.test(query.trim())
  return textMatches || (isPhoneSearch && phoneQuery.length > 0 && (item.phone ?? '').replace(/\D/g, '').includes(phoneQuery))
}

function ScannerPackageSearch({ query, results, disabled, onQueryChange, onSelect }: {
  query: string
  results: DeliveryPackage[]
  disabled?: boolean
  onQueryChange: (value: string) => void
  onSelect: (item: DeliveryPackage) => void
}) {
  const visibleResults = results.slice(0, 6)
  return <div className="scanner-package-search">
    <label className="manual-scan-label"><span>Recherche rapide</span><div className="scanner-search-input"><span aria-hidden="true">⌕</span><input disabled={disabled} value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Code, nom ou téléphone" />{query && <button type="button" aria-label="Effacer la recherche" onClick={() => onQueryChange('')}>×</button>}</div></label>
    {query.trim() && <div className="scanner-search-results" role="listbox" aria-label="Résultats de la recherche"><div className="scanner-search-results-header"><strong>{results.length} résultat{results.length > 1 ? 's' : ''}</strong><span>Sélectionnez un colis</span></div>{visibleResults.map((item) => <button type="button" role="option" key={item.id} disabled={disabled} onClick={() => onSelect(item)}><strong>{item.trackingCode}</strong><span>{item.recipient}</span><small>{item.phone || 'Téléphone non renseigné'}</small><em>{item.price} DH</em></button>)}{results.length > visibleResults.length && <p>Affinez la recherche pour voir les autres colis.</p>}{results.length === 0 && <p>Aucun colis trouvé. Vérifiez le code, le nom ou le téléphone.</p>}</div>}
  </div>
}

function ScannerQrMark({ variant = 'outgoing' }: { variant?: 'outgoing' | 'return' }) {
  return <div className={`scanner-qr scanner-qr-${variant}`} aria-hidden="true"><svg viewBox="0 0 112 112" focusable="false">
    <rect className="scanner-qr-surface" x="2" y="2" width="108" height="108" rx="18" />
    <g className="scanner-qr-ink">
      <rect x="11" y="11" width="30" height="30" rx="3" /><rect className="scanner-qr-cutout" x="16" y="16" width="20" height="20" rx="1" /><rect x="21" y="21" width="10" height="10" rx="1" />
      <rect x="71" y="11" width="30" height="30" rx="3" /><rect className="scanner-qr-cutout" x="76" y="16" width="20" height="20" rx="1" /><rect x="81" y="21" width="10" height="10" rx="1" />
      <rect x="11" y="71" width="30" height="30" rx="3" /><rect className="scanner-qr-cutout" x="16" y="76" width="20" height="20" rx="1" /><rect x="21" y="81" width="10" height="10" rx="1" />
      <path d="M48 11h5v5h5v-5h5v10h5v5h-5v5h-5v-5h-5v10h-5v-5h-5v-5h5ZM48 43h5v5h10v5h-5v5h-5v-5h-5ZM68 43h5v5h5v5h-5v5h-5v5h-5v-10h5ZM43 58h5v5h5v-5h5v10h-5v5h-5v-5h-5ZM63 63h5v5h5v5h-5v5h-5v-5h-5v-5h5ZM43 73h5v5h10v5h5v5h-5v5h-5v-5h-5v5h-5v-5h-5v-5h5ZM73 78h5v5h5v-5h5v10h5v5h-5v5h-5v-5h-5v5h-5v-5h-5Z" />
      <path d="M48 33h5v5h-5zM58 38h5v5h-5zM43 48h5v5h-5zM78 48h5v5h-5zM83 58h5v5h-5zM48 68h5v5h-5zM58 73h5v5h-5zM68 83h5v5h-5zM93 68h5v5h-5zM93 93h5v5h-5z" />
    </g>
  </svg></div>
}

function Dashboard({ packages, drivers, overview, selectedDate, onNavigate, onImported }: { packages: DeliveryPackage[]; drivers: Driver[]; overview: DashboardOverview | null; selectedDate: string; onNavigate: (page: Page) => void; onImported: Refresh }) {
  const packagesForSelectedDateDisplay = packages.map((item) => {
    const reportWasCreatedToday = item.reportedAt?.slice(0, 10) === selectedDate
    const reportIsScheduledLater = Boolean(item.reportScheduledFor && item.reportScheduledFor > selectedDate)
    return reportWasCreatedToday && reportIsScheduledLater ? { ...item, status: 'REPORTE' as DeliveryPackage['status'] } : item
  })
  const driverStatsById = new Map(overview?.drivers.map((stat) => [stat.driverId, stat]) ?? [])
  const driversForSelectedDate = drivers.map((driver) => {
    const dailyDriver = driverStatsById.get(driver.id)
    return { ...driver, assigned: dailyDriver?.assigned ?? 0, confirmed: dailyDriver?.confirmed ?? 0, inProgress: dailyDriver?.inProgress ?? 0, delivered: dailyDriver?.delivered ?? 0, returns: dailyDriver?.returns ?? 0, earned: Number(dailyDriver?.deliveredAmount ?? 0) }
  })
  const totalPackagesForDate = overview?.totalPackages ?? 0
  const confirmedPackagesForDate = overview?.confirmedPackages ?? 0
  const deliveredPackagesForDate = overview?.deliveredPackages ?? 0
  const activityTotal = totalPackagesForDate
  return <>
    <div className="page-intro"><div><h2>Bonjour, Admin</h2><p>Consultez l activite de livraison pour la journée choisie dans l’en-tête.</p></div><div className="dashboard-actions"><ExcelImportButton onImported={onImported} /></div></div>
    <section className="stats-grid dashboard-summary"><StatCard label="Colis du jour" value={String(totalPackagesForDate)} detail="Importés, créés, reportés ou modifiés à cette date" tone="blue" /><StatCard label="Colis confirmés" value={String(confirmedPackagesForDate)} detail="Confirmation client enregistrée à cette date" tone="orange" /><StatCard label="Livrés" value={String(deliveredPackagesForDate)} detail="Statut actuellement livré" tone="green" /></section>
    <div className="grid-2"><section className="panel"><div className="panel-heading"><h3>Activité du {selectedDate}</h3><button className="text-button" onClick={() => onNavigate('packages')}>Voir les colis</button></div><div className="panel-body"><Progress label="Colis du jour" value={totalPackagesForDate} total={activityTotal} tone="blue" /><Progress label="Colis confirmés" value={confirmedPackagesForDate} total={activityTotal} tone="orange" /><Progress label="Colis livrés" value={deliveredPackagesForDate} total={activityTotal} tone="green" /></div></section><section className="panel"><div className="panel-heading"><h3>Activite des livreurs du {selectedDate}</h3><button className="text-button" onClick={() => onNavigate('drivers')}>Voir tout</button></div><div className="panel-body"><div className="driver-list">{driversForSelectedDate.map((driver) => <DriverRow driver={driver} key={driver.id} />)}</div></div></section></div>
    <section className="panel table-panel"><div className="panel-heading"><h3>Colis du {selectedDate}</h3><button className="text-button" onClick={() => onNavigate('packages')}>Voir tous</button></div><PackageTable packages={packagesForSelectedDateDisplay} compact /></section>
  </>
}

function Progress({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) {
  const percent = total ? Math.round((value / total) * 100) : 0
  return <div className="progress-row"><div className="progress-label"><span>{label}</span><span>{value} colis</span></div><div className="progress-track"><div className={`progress-bar ${tone}-bar`} style={{ width: `${percent}%` }} /></div></div>
}

function DriverRow({ driver }: { driver: Driver }) { return <div className="driver-row"><div className="driver-avatar">{driver.initials}</div><div className="driver-info"><strong>{driver.name}</strong><span>{driver.delivered} livres - {(driver.earned ?? 0).toFixed(2)} DH</span></div><div className="driver-total">{driver.inProgress}<small>en cours</small></div></div> }

function PackagesPage({ selectedDate, onImported, recoveryVersion }: { selectedDate: string; onImported: Refresh; recoveryVersion: number }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('Tous les statuts')
  const [page, setPage] = useState(1)
  const [packages, setPackages] = useState<DeliveryPackage[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [loadingPackages, setLoadingPackages] = useState(true)
  const [syncError, setSyncError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [ticketScannerOpen, setTicketScannerOpen] = useState(false)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingPackage, setEditingPackage] = useState<DeliveryPackage | null>(null)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [selectedPackageIds, setSelectedPackageIds] = useState<Set<number>>(new Set())
  const [form, setForm] = useState({ trackingCode: '', storeName: '', recipient: '', phone: '', city: '', address: '', price: '', importComment: '', confirmationComment: '', packageStatus: 'MIS EN DISTRIBUTION', nextDeliveryDate: '' })
  const isGlobalSearch = Boolean(query.trim())
  useEffect(() => {
    let mounted = true
    // This effect starts a new page request; retain the explicit loading state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadingPackages(true)
    void fetchAdminPackagesPage(selectedDate, page - 1, TABLE_PAGE_SIZE, query, status)
      .then((result) => {
        if (!mounted) return
        setSyncError('')
        setPackages(result.items)
        setTotalItems(result.totalItems)
        if (result.totalPages > 0 && page > result.totalPages) setPage(result.totalPages)
      })
      .catch(error => { if (mounted) setSyncError(errorMessage(error)) })
      .finally(() => { if (mounted) setLoadingPackages(false) })
    return () => { mounted = false }
  }, [selectedDate, page, query, status, reloadKey, recoveryVersion])

  useEffect(() => {
    // Selection and pagination belong to the selected day.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedPackageIds(new Set())
    setPage(1)
  }, [selectedDate])
  function updateForm(field: keyof typeof form, value: string) { setForm((current) => ({ ...current, [field]: value })) }
  function startManualPackage() {
    setAddMenuOpen(false)
    setEditingPackage(null)
    setForm({ trackingCode: '', storeName: '', recipient: '', phone: '', city: '', address: '', price: '', importComment: '', confirmationComment: '', packageStatus: 'MIS EN DISTRIBUTION', nextDeliveryDate: '' })
    setFormOpen(true)
    setMessage('')
  }
  function startTicketScan() {
    setAddMenuOpen(false)
    setTicketScannerOpen(true)
  }
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editingPackage && form.packageStatus === 'REPORTE' && !form.nextDeliveryDate) {
      setMessage('Choisissez la nouvelle date de livraison pour ce colis reporté.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      if (editingPackage) {
        await updatePackage(editingPackage.id, { ...form, price: Number(form.price), driverId: editingPackage.driverId ?? null, status: form.packageStatus as DeliveryPackage['status'], nextDeliveryDate: form.packageStatus === 'REPORTE' ? form.nextDeliveryDate : null })
      } else {
        await createPackage({ ...form, price: Number(form.price) })
      }
      await onImported()
      setReloadKey((value) => value + 1)
      setForm({ trackingCode: '', storeName: '', recipient: '', phone: '', city: '', address: '', price: '', importComment: '', confirmationComment: '', packageStatus: 'MIS EN DISTRIBUTION', nextDeliveryDate: '' })
      setFormOpen(false)
      setEditingPackage(null)
      setPage(1)
      setMessage(editingPackage ? 'Colis modifié avec succès.' : 'Colis ajouté avec succès.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Creation impossible')
    } finally { setSaving(false) }
  }
  function startEditPackage(item: DeliveryPackage) {
    setEditingPackage(item)
    setForm({ trackingCode: item.trackingCode, storeName: item.storeName ?? '', recipient: item.recipient, phone: item.phone ?? '', city: item.city, address: item.address, price: String(item.price), importComment: item.importComment ?? '', confirmationComment: item.confirmationComment ?? '', packageStatus: item.status, nextDeliveryDate: item.nextDeliveryDate ?? '' })
    setFormOpen(true)
    setMessage('')
  }

  async function handleDeletePackage(item: DeliveryPackage) {
    if (!window.confirm(`Supprimer définitivement le colis ${item.trackingCode} ? Son historique et ses tentatives seront aussi supprimés.`)) return
    setSaving(true)
    setMessage('')
    try {
      await deletePackage(item.id)
      await onImported()
      setReloadKey((value) => value + 1)
      setPage(1)
      setMessage('Colis supprimé avec succès.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Suppression impossible.')
    } finally { setSaving(false) }
  }

  async function handleBulkDelete() {
    const ids = [...selectedPackageIds]
    if (!window.confirm(`Supprimer définitivement les ${ids.length} colis sélectionnés ? Leur historique et leurs tentatives seront aussi supprimés.`)) return
    setSaving(true)
    setMessage('')
    try {
      await deletePackages(ids)
      await onImported()
      setReloadKey((value) => value + 1)
      setSelectedPackageIds(new Set())
      setPage(1)
      setMessage(`${ids.length} colis supprimé${ids.length > 1 ? 's' : ''} avec succès.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Suppression impossible.')
    } finally { setSaving(false) }
  }

  function handleCameraCode(trackingCode: string) {
    setCameraOpen(false)
    setQuery(trackingCode)
    setStatus('Tous les statuts')
    setPage(1)
    playValidatedScanSound()
    setMessage(`Recherche du colis ${trackingCode}.`)
  }
  async function handleExport() {
    setExporting(true)
    setMessage('')
    try {
      await downloadPackagesExcel(packages.map((item) => item.id), selectedDate)
      setMessage('Export Excel téléchargé.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Export impossible.')
    } finally { setExporting(false) }
  }
  function handleTicketDetected(ticket: ScannedTicket) {
    setTicketScannerOpen(false)
    setEditingPackage(null)
    setForm({
      trackingCode: ticket.trackingCode ?? '', storeName: '', recipient: ticket.recipient ?? '', phone: ticket.phone ?? '', city: ticket.city ?? '', address: ticket.address ?? '', price: ticket.price ?? '', importComment: ticket.importComment ?? '', confirmationComment: '', packageStatus: 'MIS EN DISTRIBUTION', nextDeliveryDate: '',
    })
    setFormOpen(true)
    setMessage('Informations lues : vérifiez les champs puis créez le colis.')
  }
  return <>
    <div className="page-intro"><div><h2>Tous les colis</h2><p>Suivez chaque colis de la base de donnees.</p></div><div className="package-page-actions"><div className="add-package-menu"><button className="primary-button" type="button" aria-expanded={addMenuOpen} aria-haspopup="menu" onClick={() => setAddMenuOpen((current) => !current)}>Ajouter un colis <span className="button-chevron" aria-hidden="true" /></button>{addMenuOpen && <div className="add-package-options" role="menu"><button type="button" role="menuitem" onClick={startManualPackage}><strong>Saisie manuelle</strong><small>Remplir les informations du colis</small></button><button type="button" role="menuitem" onClick={startTicketScan}><strong>Scanner une étiquette</strong><small>Lire automatiquement les informations</small></button></div>}</div><ExcelImportButton onImported={onImported} /></div></div>
    {formOpen && <form className="panel package-form" onSubmit={handleSubmit}>
      <h3>{editingPackage ? 'Modifier le colis' : 'Nouveau colis'}</h3>
      <div className="package-form-grid">
        <label><span>Code de suivi</span><input required placeholder="Ex. DH22BAAC" value={form.trackingCode} onChange={(event) => updateForm('trackingCode', event.target.value)} /></label>
        <label><span>Nom du magasin</span><input placeholder="Nom du magasin" value={form.storeName} onChange={(event) => updateForm('storeName', event.target.value)} /></label>
        <label><span>Destinataire</span><input required placeholder="Nom complet" value={form.recipient} onChange={(event) => updateForm('recipient', event.target.value)} /></label>
        <label><span>Téléphone</span><input required type="tel" placeholder="06..." value={form.phone} onChange={(event) => updateForm('phone', event.target.value)} /></label>
        <label><span>Ville</span><input required placeholder="Ville" value={form.city} onChange={(event) => updateForm('city', event.target.value)} /></label>
        <label><span>Adresse</span><input required placeholder="Adresse de livraison" value={form.address} onChange={(event) => updateForm('address', event.target.value)} /></label>
        <label><span>Montant (DH)</span><input required min="0" step="0.01" type="number" placeholder="0.00" value={form.price} onChange={(event) => updateForm('price', event.target.value)} /></label>
        {editingPackage && <label><span>Statut</span><select value={form.packageStatus} onChange={(event) => updateForm('packageStatus', event.target.value)}><option>MIS EN DISTRIBUTION</option><option>PAS DE REPONSE</option><option>BOITE VOCALE</option><option>HORS ZONE</option><option>A RECEPTIONNER</option><option>EN AGENCE</option><option>A LIVRER</option><option>AFFECTE</option><option>EN LIVRAISON</option><option>REPORTE</option><option>LIVRE</option><option>RETOUR</option><option>RETOUR ENVOYE</option><option>ANNULE</option></select></label>}
        {editingPackage && form.packageStatus === 'REPORTE' && <label><span>Nouvelle date de livraison</span><input required min={todayIsoDate()} type="date" value={form.nextDeliveryDate} onChange={(event) => updateForm('nextDeliveryDate', event.target.value)} /></label>}
        {editingPackage && form.packageStatus === 'A RECEPTIONNER' ? <label className="package-form-comment"><span>Commentaire de confirmation</span><input placeholder="Ex. Client confirmé par téléphone" value={form.confirmationComment} onChange={(event) => updateForm('confirmationComment', event.target.value)} /></label> : <label className="package-form-comment"><span>Commentaire (optionnel)</span><input placeholder="Informations complémentaires" value={form.importComment} onChange={(event) => updateForm('importComment', event.target.value)} /></label>}
      </div>
      <div className="form-actions"><button className="primary-button" disabled={saving}>{saving ? 'Enregistrement...' : editingPackage ? 'Enregistrer les modifications' : 'Créer le colis'}</button><button type="button" className="secondary-button" disabled={saving} onClick={() => { setFormOpen(false); setEditingPackage(null) }}>Annuler</button></div>
    </form>}
    <div className="filter-bar package-filter-bar"><input className="filter-input" placeholder="Code, nom ou téléphone" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} /><select className="filter-select" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option>Tous les statuts</option><option>MIS EN DISTRIBUTION</option><option>PAS DE REPONSE</option><option>BOITE VOCALE</option><option>HORS ZONE</option><option>A RECEPTIONNER</option><option>EN AGENCE</option><option>A LIVRER</option><option>AFFECTE</option><option>EN LIVRAISON</option><option>REPORTE</option><option>LIVRE</option><option>RETOUR</option><option>RETOUR ENVOYE</option><option>ANNULE</option></select><button className="secondary-button" onClick={() => setCameraOpen(true)}>Scanner camera</button>{selectedPackageIds.size > 0 && <div className="package-bulk-actions"><span>{selectedPackageIds.size} colis sélectionné{selectedPackageIds.size > 1 ? 's' : ''}</span><button className="danger-button" type="button" disabled={saving} onClick={() => void handleBulkDelete()}>{saving ? 'Suppression...' : 'Supprimer la sélection'}</button></div>}</div>
    {syncError && <div className="driver-message error" role="alert">{syncError} <button type="button" className="secondary-button" onClick={() => setReloadKey(key => key + 1)}>Réessayer</button></div>}
    {message && <p className="driver-message">{message}</p>}
    <section className="panel">{loadingPackages ? <div className="empty-state">Chargement des colis...</div> : <><PackageTable packages={packages} onEdit={startEditPackage} onDelete={handleDeletePackage} selectedIds={selectedPackageIds} onSelectionChange={setSelectedPackageIds} selectionDisabled={saving} /><Pagination currentPage={page} totalItems={totalItems} pageSize={TABLE_PAGE_SIZE} onPageChange={setPage} /></>}</section>
    {totalItems > 0 && <div className="package-export-actions"><button className="primary-button" type="button" disabled={exporting} onClick={() => void handleExport()}>{exporting ? 'Export de cette page...' : isGlobalSearch ? 'Télécharger les résultats Excel' : 'Télécharger cette page Excel'}</button></div>}
    {cameraOpen && <BarcodeScanner onDetected={handleCameraCode} onClose={() => setCameraOpen(false)} />}
    {ticketScannerOpen && <TicketOcrScanner onDetected={handleTicketDetected} onClose={() => setTicketScannerOpen(false)} />}
  </>
}

function ReceptionPage({ packages, onRefresh }: { packages: DeliveryPackage[]; onRefresh: Refresh }) {
  const [code, setCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  const waiting = packages.filter((item) => item.status === 'A RECEPTIONNER')

  async function receive(trackingCode: string) {
    const item = waiting.find((current) => current.trackingCode.toLowerCase() === trackingCode.trim().toLowerCase())
    if (!item) { setMessage(`Aucun colis à réceptionner ne correspond au code ${trackingCode}.`); return }
    setSaving(true)
    try {
      await registerAgencyArrival(item.id)
      await onRefresh()
      playValidatedScanSound()
      setCode('')
      setMessage(`Colis ${item.trackingCode} reçu en agence.`)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Réception impossible.') } finally { setSaving(false) }
  }

  return <><div className="page-intro"><div><h2>Réception des colis</h2><p>Scannez les colis confirmés dès leur arrivée au dépôt.</p></div><span className="status au-depot">{waiting.length} à réceptionner</span></div><section className="panel reception-panel"><form className="driver-scan-form" onSubmit={(event) => { event.preventDefault(); void receive(code) }}><input className="filter-input" autoFocus value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scanner ou saisir le code de suivi" /><button className="primary-button" disabled={saving || !code}>{saving ? 'Réception...' : 'Réceptionner'}</button><button className="secondary-button" type="button" disabled={saving} onClick={() => setCameraOpen(true)}>Caméra</button></form>{message && <p className="driver-message">{message}</p>}</section><section className="panel table-panel"><div className="panel-heading"><h3>Colis confirmés en attente de réception</h3></div><PackageTable packages={waiting} /></section>{cameraOpen && <BarcodeScanner onDetected={(trackingCode) => { setCameraOpen(false); void receive(trackingCode) }} onClose={() => setCameraOpen(false)} />}</>
}

function ScannerPage({ drivers, onRefresh }: { drivers: Driver[]; onRefresh: Refresh }) {
  const [scanned, setScanned] = useState<DeliveryPackage | null>(null)
  const [driverId, setDriverId] = useState('')
  const [packageQuery, setPackageQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [preparedCount, setPreparedCount] = useState(0)
  const [matchingCandidates, setMatchingCandidates] = useState<DeliveryPackage[]>([])
  const selectedDriver = drivers.find((driver) => driver.id === Number(driverId))
  useEffect(() => {
    if (!selectedDriver) return
    let active = true
    const timeout = window.setTimeout(() => {
      void fetchDepartureScanner(selectedDriver.id, packageQuery)
        .then((data) => { if (active) { setPreparedCount(data.preparedCount); setMatchingCandidates(data.matches) } })
        .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : 'Chargement impossible.') })
    }, packageQuery.trim() ? 250 : 0)
    return () => { active = false; window.clearTimeout(timeout) }
  }, [selectedDriver, packageQuery])

  async function reloadScanner(query = packageQuery) {
    if (!selectedDriver) return { preparedCount: 0, matches: [] as DeliveryPackage[] }
    const data = await fetchDepartureScanner(selectedDriver.id, query)
    setPreparedCount(data.preparedCount)
    setMatchingCandidates(data.matches)
    return data
  }
  async function confirmExit() {
    if (!selectedDriver) return
    setSaving(true)
    try { const result = await confirmDriverDeparture(selectedDriver.id); await onRefresh(); setPreparedCount(0); setMatchingCandidates([]); setScanned(null); setMessage(`Départ de ${selectedDriver.name} confirmé : ${result.processedCount} colis en livraison.`) } catch (error) { setMessage(error instanceof Error ? error.message : 'Confirmation impossible.') } finally { setSaving(false) }
  }
  async function handleCameraCode(trackingCode: string) {
    setCameraOpen(false)
    if (!selectedDriver) { setMessage('Choisissez d abord un livreur.'); return }
    setSaving(true)
    try {
      const data = await reloadScanner(trackingCode)
      const item = data.matches.find((current) => current.trackingCode.toLowerCase() === trackingCode.toLowerCase())
      if (!item) { setMessage(`Le code ${trackingCode} ne correspond à aucun colis réceptionné en agence.`); return }
      if (item.status === 'AFFECTE' && item.driverId === selectedDriver.id) { playValidatedScanSound(); setScanned(item); setMessage(`Colis ${item.trackingCode} déjà affecté.`); return }
      await assignPackage(item.id, selectedDriver.id)
      await Promise.all([onRefresh(), reloadScanner('')])
      setPackageQuery(''); playValidatedScanSound(); setScanned(item); setMessage(`Colis ${item.trackingCode} affecté à ${selectedDriver.name}.`)
    }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Affectation impossible.') } finally { setSaving(false) }
  }
  function changeDriver(value: string) {
    setDriverId(value)
    setPackageQuery('')
    setScanned(null)
    setMessage('')
  }
  return <>
    <div className="scanner-page-heading">
      <div><p className="eyebrow">SORTIE DE TOURNEE</p><h2>Confirmer le départ</h2><p>Vérifiez les colis affectés, puis confirmez la sortie du livreur.</p></div>
      <label className="scanner-driver-picker"><span>1</span><select value={driverId} onChange={(event) => changeDriver(event.target.value)}><option value="">Choisir un livreur</option>{drivers.map((driver) => <option value={driver.id} key={driver.id}>{driver.name}</option>)}</select></label>
    </div>
    {message && <p className="driver-message">{message}</p>}
    <div className="scanner-layout scanner-workspace">
      <section className="panel scanner-box">
        <div className="scanner-box-content">
          <ScannerQrMark />
          <p className="scanner-step">ETAPE 2</p>
          <h3>{selectedDriver ? `Scanner pour ${selectedDriver.name}` : 'Choisissez un livreur'}</h3>
          <p>{selectedDriver ? `${preparedCount} colis affecté(s). Scannez les colis réceptionnés en agence pour les ajouter.` : 'Sélectionnez d abord le livreur qui prend les colis.'}</p>
          <button className="primary-button" disabled={!selectedDriver} onClick={() => setCameraOpen(true)}>Ouvrir la camera</button>
          <ScannerPackageSearch query={packageQuery} results={matchingCandidates} disabled={!selectedDriver || saving} onQueryChange={setPackageQuery} onSelect={(item) => { setPackageQuery(''); void handleCameraCode(item.trackingCode) }} />
        </div>
      </section>
      <section className="panel scan-result">
        <div className="scan-result-heading"><div><p className="eyebrow">ETAPE 3</p><h3>Vérification avant départ</h3></div>{selectedDriver && <span className="status affecte">{preparedCount} PRÊTS</span>}</div>
        {selectedDriver ? <>{scanned && <><div className="scan-code">{scanned.trackingCode}</div><div className="detail-row"><span>Destinataire</span><strong>{scanned.recipient}</strong></div></>}<div className="detail-row"><span>Livreur</span><strong>{selectedDriver.name}</strong></div><div className="detail-row"><span>Colis à sortir</span><strong>{preparedCount}</strong></div><button className="primary-button scan-confirm-button" disabled={saving || preparedCount === 0} onClick={confirmExit}>{saving ? 'Enregistrement...' : 'Confirmer le départ'}</button></> : <div className="scan-empty"><div>CODE</div><strong>Choisissez un livreur</strong><p>Les colis affectés apparaîtront ici avant le départ.</p></div>}
      </section>
    </div>
    {cameraOpen && <BarcodeScanner onDetected={(trackingCode) => void handleCameraCode(trackingCode)} onClose={() => setCameraOpen(false)} />}
  </>
}

function DriverMetrics({ driver }: { driver: Driver }) { return <div className="driver-metrics"><div><strong>{driver.assigned}</strong><span>Total affectes</span></div><div><strong>{driver.confirmed}</strong><span>Confirmes</span></div><div><strong>{driver.inProgress}</strong><span>En cours</span></div><div><strong>{driver.delivered}</strong><span>Livres</span></div><div><strong>{driver.returns}</strong><span>Retours</span></div></div> }

function DriversPage({ drivers, selectedDate, onRefresh, onViewPackages, onViewInProgress }: { drivers: Driver[]; selectedDate: string; onRefresh: Refresh; onViewPackages: (driver: Driver) => void; onViewInProgress: (driver: Driver) => void }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Driver | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState(1)
  const [downloadingDriverId, setDownloadingDriverId] = useState<number | null>(null)
  const pagedDrivers = pageItems(drivers, page, DRIVER_PAGE_SIZE)
  const [inProgressCounts, setInProgressCounts] = useState<Map<number, number>>(new Map())

  // `drivers` is rebuilt on every dashboard refresh, so the badges follow it.
  useEffect(() => {
    let mounted = true
    void fetchInProgressCountsByDriver()
      .then((counts) => { if (mounted) setInProgressCounts(new Map(counts.map((item) => [item.driverId, item.count]))) })
      .catch(() => { /* Keep the last known counts; the next refresh retries. */ })
    return () => { mounted = false }
  }, [drivers])

  function startCreate() { setEditing(null); setName(''); setPhone(''); setPassword(''); setShowPassword(false); setMessage(''); setOpen(true) }
  async function startEdit(driver: Driver) {
    setEditing(driver); setName(driver.name); setPhone(driver.phone); setPassword(''); setShowPassword(false); setMessage(''); setOpen(true)
    try {
      const currentDriver = await fetchDriver(driver.id)
      setName(currentDriver.name); setPhone(currentDriver.phone)
    } catch { /* Keep the values already present in the list. */ }
  }
  function cancelForm() { setOpen(false); setEditing(null); setName(''); setPhone(''); setPassword(''); setShowPassword(false); setMessage('') }
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setMessage('')
    try {
      if (editing) await updateDriver(editing.id, name, phone, password, editing.active)
      else await createDriver(name, phone, password)
      await onRefresh(); setPage(1); setOpen(false); setEditing(null); setMessage(editing ? 'Livreur modifie avec succes.' : 'Livreur ajoute avec succes.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Operation impossible') } finally { setSaving(false) }
  }
  async function handleDelete(driver: Driver) {
    if (!window.confirm(`Désactiver ${driver.name} ? Il ne pourra plus se connecter et ne sera plus affiché.`)) return
    try { await deleteDriver(driver.id); await onRefresh(); setPage(1); setMessage('Livreur désactivé avec succès.') }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Suppression impossible') }
  }
  async function handlePdfDownload(driver: Driver) {
    setDownloadingDriverId(driver.id)
    setMessage('')
    try { await downloadDriverManifestPdf(driver.id, driver.name, selectedDate) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Téléchargement impossible') }
    finally { setDownloadingDriverId(null) }
  }
  return <>
    <div className="page-intro"><div><h2>Livreurs</h2><p>Suivez la charge et la performance de votre équipe.</p></div><button className="primary-button" onClick={startCreate}>Ajouter un livreur</button></div>
    {open && <form className="panel driver-form" onSubmit={handleSubmit}><h3>{editing ? 'Modifier le livreur' : 'Nouveau livreur'}</h3><div className="form-grid"><label><span>Nom complet</span><input required placeholder="Nom complet" value={name} onChange={(event) => setName(event.target.value)} /></label><label><span>Téléphone</span><input required type="tel" placeholder="Téléphone" value={phone} onChange={(event) => setPhone(event.target.value)} /></label><label><span>{editing ? 'Nouveau mot de passe' : 'Mot de passe'}</span><div className="password-field"><input required={!editing} minLength={6} type={showPassword ? 'text' : 'password'} autoComplete={editing ? 'new-password' : 'current-password'} placeholder={editing ? 'Laisser vide pour conserver' : 'Mot de passe'} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="password-visibility" onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? 'Masquer' : 'Afficher'}</button></div></label><div className="form-actions"><button className="primary-button" disabled={saving}>{saving ? 'Enregistrement...' : editing ? 'Enregistrer' : 'Créer le compte'}</button><button type="button" className="secondary-button" disabled={saving} onClick={cancelForm}>Annuler</button></div></div></form>}
    {message && <p className="form-message">{message}</p>}
    <section className="assignment-grid">{pagedDrivers.map((driver) => <article className="driver-card" key={driver.id}><div className="driver-card-head"><div className="driver-avatar">{driver.initials}</div><div><h3>{driver.name}</h3><p><span className={`status ${driver.active ? 'livre' : 'retour'}`}>{driver.active ? 'Actif' : 'Inactif'}</span></p></div><button type="button" className="in-progress-badge" disabled={!inProgressCounts.get(driver.id)} title="Colis actuellement en livraison, tous jours confondus" onClick={() => onViewInProgress(driver)}>{inProgressCounts.get(driver.id) ?? 0} en cours</button></div><DriverMetrics driver={driver} /><div className="card-actions"><button type="button" className="secondary-button" onClick={() => onViewPackages(driver)}>Voir les colis</button><button type="button" className="pdf-button" disabled={downloadingDriverId === driver.id} onClick={() => void handlePdfDownload(driver)}>{downloadingDriverId === driver.id ? 'Préparation…' : 'Bon PDF'}</button><button type="button" className="secondary-button" onClick={() => void startEdit(driver)}>Modifier</button><button type="button" className="danger-button" onClick={() => handleDelete(driver)}>Désactiver</button></div></article>)}{drivers.length === 0 && <div className="panel empty-state">Aucun livreur actif.</div>}</section>
    <Pagination currentPage={page} totalItems={drivers.length} pageSize={DRIVER_PAGE_SIZE} onPageChange={setPage} />
  </>
}

function DriverPackagesPage({ driver, selectedDate, onBack, recoveryVersion, initialStatus = 'TOUS' }: { driver: Driver; selectedDate: string; onBack: () => void; recoveryVersion: number; initialStatus?: DriverPackagesFilter }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<DriverPackagesFilter>(initialStatus)
  const [page, setPage] = useState(1)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [driverPackages, setDriverPackages] = useState<DeliveryPackage[]>([])
  const [inProgressPackages, setInProgressPackages] = useState<DeliveryPackage[] | null>(null)
  const allDaysInProgress = status === ALL_DAYS_IN_PROGRESS
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let mounted = true
    void fetchDriverDailyActivities(driver.id, selectedDate, driver.name)
      .then((items) => { if (mounted) { setDriverPackages(items); setLoadError('') } })
      .catch((error) => { if (mounted) { setDriverPackages([]); setLoadError(error instanceof Error ? error.message : 'Impossible de charger les colis du livreur.') } })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [driver.id, driver.name, selectedDate, recoveryVersion])

  useEffect(() => {
    if (!allDaysInProgress) return
    let mounted = true
    void fetchDriverInProgressPackages(driver.id, driver.name)
      .then((items) => { if (mounted) { setInProgressPackages(items); setLoadError('') } })
      .catch((error) => { if (mounted) { setInProgressPackages([]); setLoadError(error instanceof Error ? error.message : 'Impossible de charger les colis en cours.') } })
    return () => { mounted = false }
  }, [allDaysInProgress, driver.id, driver.name, recoveryVersion])

  const listedPackages = allDaysInProgress ? inProgressPackages ?? [] : driverPackages
  const listLoading = allDaysInProgress ? inProgressPackages === null : loading
  const filteredPackages = listedPackages.filter((item) => {
    const matchesQuery = matchesPackageSearch(item, query)
    return matchesQuery && (status === 'TOUS' || allDaysInProgress || item.status === status)
  })
  const pagedPackages = pageItems(filteredPackages, page, TABLE_PAGE_SIZE)
  const assignedPackages = driverPackages.filter((item) => {
    const assignmentDate = item.assignedAt ?? item.deliveryStartedAt
    const assignedOnSelectedDate = assignmentDate?.slice(0, 10) === selectedDate
    const isCurrentDriver = item.driverId === driver.id
    const wasReturnedByDriver = item.lastDriverId === driver.id
      && item.returnedToDepotAt?.slice(0, 10) === selectedDate
    return assignedOnSelectedDate && (isCurrentDriver || wasReturnedByDriver)
  })
  const dailyDriver = {
    ...driver,
    assigned: assignedPackages.length,
    inProgress: assignedPackages.filter((item) => item.currentStatus === 'EN LIVRAISON').length,
    delivered: driverPackages.filter((item) => item.status === 'LIVRE').length,
    // `status` is the activity for this driver and day. It remains RETOUR when a
    // depot return is kept at the agency, postponed, or made definitive, but is
    // LIVRE when the parcel was subsequently delivered.
    returns: driverPackages.filter((item) => item.status === 'RETOUR').length,
  }
  return <><div className="page-intro"><div><button className="text-button" onClick={onBack}>← Retour aux livreurs</button><h2>{driver.name}</h2><p>{driver.phone} · Colis affectés et retours du {selectedDate}.</p></div></div><section className="panel driver-detail-summary"><DriverMetrics driver={dailyDriver} /></section><div className="filter-bar"><input className="filter-input" placeholder="Code, nom ou téléphone" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} /><button className="secondary-button" type="button" onClick={() => setCameraOpen(true)}>Scanner</button><select className="filter-select" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1) }}><option value="TOUS">Tous les statuts</option><option value="MIS EN DISTRIBUTION">Mis en distribution</option><option value="PAS DE REPONSE">Pas de réponse</option><option value="BOITE VOCALE">Boîte vocale</option><option value="HORS ZONE">Hors zone</option><option value="A RECEPTIONNER">A receptionner</option><option value="EN AGENCE">En agence</option><option value="A LIVRER">A livrer</option><option value="AFFECTE">Affectes</option><option value="EN LIVRAISON">En cours</option><option value={ALL_DAYS_IN_PROGRESS}>En cours (tous les jours)</option><option value="REPORTE">Reportes</option><option value="LIVRE">Livres</option><option value="RETOUR">Retour</option><option value="RETOUR ENVOYE">Retour envoye</option><option value="ANNULE">Annule</option></select></div>{loadError && <p className="driver-message error">{loadError}</p>}<section className="panel table-panel"><div className="panel-heading"><h3>{allDaysInProgress ? `Colis en cours de ${driver.name} (tous les jours)` : `Colis affectés et retours de ${driver.name}`}</h3><span className="status a-livrer">{filteredPackages.length} colis</span></div>{listLoading ?<div className="empty-state">Chargement des colis...</div> : <><PackageTable packages={pagedPackages} /><Pagination currentPage={page} totalItems={filteredPackages.length} pageSize={TABLE_PAGE_SIZE} onPageChange={setPage} /></>}</section>{cameraOpen && <BarcodeScanner onDetected={(trackingCode) => { setCameraOpen(false); setQuery(trackingCode); setPage(1) }} onClose={() => setCameraOpen(false)} />}</>
}
function ReturnsPage({ packages, onRefresh, recoveryVersion }: { packages: DeliveryPackage[]; onRefresh: Refresh; recoveryVersion: number }) {
  const [scanned, setScanned] = useState<DeliveryPackage | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [shipmentCameraOpen, setShipmentCameraOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [returnQuery, setReturnQuery] = useState('')
  const [returnScannerCounts, setReturnScannerCounts] = useState({ inDelivery: 0, pendingDecision: 0, agencyReceived: 0 })
  const [matchingReturnCandidates, setMatchingReturnCandidates] = useState<DeliveryPackage[]>([])
  const [nextReturnDeliveryDate, setNextReturnDeliveryDate] = useState('')
  const [returnPostponeModalOpen, setReturnPostponeModalOpen] = useState(false)
  const [shipmentPackageIds, setShipmentPackageIds] = useState<number[]>([])
  const [shipmentReference, setShipmentReference] = useState('')
  const [shipmentQuery, setShipmentQuery] = useState('')
  const [page, setPage] = useState(1)
  const [returnedPackages, setReturnedPackages] = useState<DeliveryPackage[]>([])
  const [returnedTotalItems, setReturnedTotalItems] = useState(0)
  const [loadingReturnedPackages, setLoadingReturnedPackages] = useState(true)
  const [returnLoadError, setReturnLoadError] = useState('')
  const [returnDataVersion, setReturnDataVersion] = useState(0)
  const [shipmentSearchResults, setShipmentSearchResults] = useState<DeliveryPackage[]>([])
  const [shipmentSearchTotalItems, setShipmentSearchTotalItems] = useState(0)
  const isPendingReturnDecision = (item: DeliveryPackage | null) => Boolean(item
    && item.status === 'EN AGENCE'
    && item.returnReceivedAtDepot
    && !item.depotDecisionAt)
  const pendingDecisions = packages.filter(isPendingReturnDecision)
  // A parcel may have reached the agency before the client confirmation is complete.
  // It is still physically present and can therefore be postponed or returned.
  const isReceivedAgencyReturnCandidate = (item: DeliveryPackage | null) => Boolean(item
    && item.agencyReceived
    && !item.driverId
    && !item.returnedToDepotAt
    && !item.depotDecisionAt
    && !item.returnedToCompanyAt
    && item.status !== 'LIVRE'
    && item.status !== 'RETOUR'
    && item.status !== 'RETOUR ENVOYE')
  const returnCandidatesTotal = returnScannerCounts.inDelivery + returnScannerCounts.pendingDecision + returnScannerCounts.agencyReceived
  const canReceiveAtDepot = scanned?.status === 'EN LIVRAISON' && scanned.driverId != null
  const canDecideReturn = (item: DeliveryPackage | null) => isPendingReturnDecision(item) || isReceivedAgencyReturnCandidate(item)

  useEffect(() => {
    let active = true
    // Retours must not inherit the date-filtered, 25-item dashboard cache.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadingReturnedPackages(true)
    void fetchReturnPackagesPage(page - 1, TABLE_PAGE_SIZE)
      .then((result) => {
        if (!active) return
        setReturnedPackages(result.items)
        setReturnedTotalItems(result.totalItems)
        setReturnLoadError('')
        if (result.totalPages > 0 && page > result.totalPages) setPage(result.totalPages)
      })
      .catch((error) => { if (active) setReturnLoadError(errorMessage(error)) })
      .finally(() => { if (active) setLoadingReturnedPackages(false) })
    return () => { active = false }
  }, [page, recoveryVersion, returnDataVersion])

  useEffect(() => {
    const query = shipmentQuery.trim()
    if (!query) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShipmentSearchResults([])
      setShipmentSearchTotalItems(0)
      return
    }
    let active = true
    const timeout = window.setTimeout(() => {
      void fetchReturnPackagesPage(0, 6, query)
        .then((result) => {
          if (!active) return
          setShipmentSearchResults(result.items.filter((item) => !item.returnedToCompanyAt))
          setShipmentSearchTotalItems(result.totalItems)
        })
        .catch((error) => { if (active) setMessage(errorMessage(error)) })
    }, 250)
    return () => { active = false; window.clearTimeout(timeout) }
  }, [shipmentQuery])

  async function refreshReturnScanner(query = returnQuery) {
    const data = await fetchReturnScanner(query)
    setReturnScannerCounts({ inDelivery: data.inDeliveryCount, pendingDecision: data.pendingDecisionCount,
      agencyReceived: data.agencyReceivedCount })
    setMatchingReturnCandidates(data.matches)
    return data
  }

  useEffect(() => {
    let active = true
    const timeout = window.setTimeout(() => {
      void fetchReturnScanner(returnQuery)
        .then((data) => {
          if (!active) return
          setReturnScannerCounts({ inDelivery: data.inDeliveryCount, pendingDecision: data.pendingDecisionCount,
            agencyReceived: data.agencyReceivedCount })
          setMatchingReturnCandidates(data.matches)
        })
        .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : 'Chargement des retours impossible.') })
    }, returnQuery.trim() ? 250 : 0)
    return () => { active = false; window.clearTimeout(timeout) }
  }, [returnQuery, recoveryVersion])

  async function handleCameraCode(trackingCode: string) {
    setCameraOpen(false)
    try {
      const data = await refreshReturnScanner(trackingCode)
      const item = data.matches.find((current) => current.trackingCode.toLowerCase() === trackingCode.toLowerCase())
      if (!item) {
        setMessage(`Le code ${trackingCode} ne correspond à aucun colis à retourner.`)
        return
      }
      playValidatedScanSound()
      setScanned(item)
      setMessage(canDecideReturn(item)
        ? `Colis ${item.trackingCode} détecté. Choisissez une décision.`
        : `Colis ${item.trackingCode} détecté. Vérifiez puis confirmez le retour.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Recherche du colis impossible.')
    }
  }

  async function receiveAtDepot() {
    if (!scanned || saving || !canReceiveAtDepot) return
    setSaving(true)
    try {
      const received = await registerDepotArrival(scanned.id)
      setScanned((current) => current?.id === received.id ? { ...current, ...received } : current)
      setPage(1)
      setMessage(`Colis ${received.trackingCode} réceptionné en agence. Choisissez la décision.`)
      await onRefresh().catch(() => {
        setMessage(`Colis ${received.trackingCode} réceptionné en agence. La liste n’a pas pu être actualisée, mais vous pouvez choisir la décision.`)
      })
      await refreshReturnScanner('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La réception en agence n'a pas pu être enregistrée.")
    } finally {
      setSaving(false)
    }
  }

  async function decideReturn(status: 'EN AGENCE' | 'PAS DE REPONSE' | 'REPORTE' | 'RETOUR' | 'RETOUR DEFINITIF') {
    if (!scanned || saving || !canDecideReturn(scanned)) return
    if (status === 'REPORTE' && !nextReturnDeliveryDate) {
      setMessage('Choisissez la nouvelle date de livraison.')
      return
    }
    setSaving(true)
    try {
      const finalStatus = status === 'RETOUR DEFINITIF' ? 'RETOUR' : status
      await decideDepotStatus(scanned.id, finalStatus, finalStatus === 'REPORTE' ? nextReturnDeliveryDate : undefined)
      await onRefresh()
      await refreshReturnScanner('')
      setPage(1)
      setReturnDataVersion((version) => version + 1)
      setNextReturnDeliveryDate('')
      if (finalStatus === 'REPORTE') setReturnPostponeModalOpen(false)
      setMessage(finalStatus === 'RETOUR'
        ? `Colis ${scanned.trackingCode} en attente d’envoi à l’entreprise.`
        : finalStatus === 'EN AGENCE'
          ? `Colis ${scanned.trackingCode} conservé en agence.`
          : finalStatus === 'PAS DE REPONSE'
            ? `Colis ${scanned.trackingCode} marqué « Pas de réponse ».`
          : `Nouvelle livraison de ${scanned.trackingCode} programmée.`)
      setScanned(null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La décision en agence n'a pas pu être enregistrée.")
    } finally {
      setSaving(false)
    }
  }
  function addShipmentPackage(item: DeliveryPackage) {
    setShipmentCameraOpen(false)
    playValidatedScanSound()
    setShipmentPackageIds((ids) => ids.includes(item.id) ? ids : [...ids, item.id])
    setShipmentQuery('')
    setMessage(`Colis ${item.trackingCode} ajouté au bordereau.`)
  }

  async function addToShipment(value: string) {
    setShipmentCameraOpen(false)
    const query = value.trim()
    if (!query) {
      setMessage('Saisissez un code retour ou un numéro de téléphone.')
      return
    }
    try {
      const result = await fetchReturnPackagesPage(0, 6, query)
      const availablePackages = result.items.filter((item) => !item.returnedToCompanyAt)
      const phoneQuery = query.replace(/\D/g, '')
      const exactMatches = availablePackages.filter((item) => item.trackingCode.toLowerCase() === query.toLowerCase()
        || (phoneQuery.length > 0 && (item.phone ?? '').replace(/\D/g, '') === phoneQuery))
      if (exactMatches.length === 1) { addShipmentPackage(exactMatches[0]); return }
      if (exactMatches.length > 1) {
        setShipmentQuery(query)
        setMessage('Plusieurs colis correspondent à ce numéro. Sélectionnez le bon colis.')
        return
      }
      if (availablePackages.length === 1) { addShipmentPackage(availablePackages[0]); return }
      setShipmentQuery(query)
      setMessage(availablePackages.length > 1
        ? 'Plusieurs colis correspondent. Sélectionnez le bon colis.'
        : 'Ce colis n’est ni un retour ni un colis annulé en attente d’envoi à l’entreprise.')
    } catch (error) {
      setMessage(errorMessage(error))
    }
  }

  async function confirmShipment() {
    if (shipmentPackageIds.length === 0 || saving) return
    setSaving(true)
    try {
      await shipReturns(shipmentPackageIds, shipmentReference)
      await onRefresh()
      setShipmentPackageIds([])
      setShipmentReference('')
      setReturnDataVersion((version) => version + 1)
      setMessage('Bordereau confirmé : les colis ont été envoyés à l’entreprise.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'L’envoi des retours n’a pas pu être confirmé.')
    } finally { setSaving(false) }
  }

  return <>
    <div className="scanner-page-heading"><div><p className="eyebrow">FIN DE TOURNEE</p><h2>Scanner les retours</h2><p>Scannez un colis en livraison ou déjà réceptionné en agence.</p></div><div className="return-heading-indicators"><span className="status retour">{returnScannerCounts.inDelivery} à recevoir</span>{returnScannerCounts.pendingDecision > 0 && <span className="pending-decision-chip">{returnScannerCounts.pendingDecision} à décider</span>}</div></div>
    {message && <p className="driver-message">{message}</p>}
    {pendingDecisions.length > 0 && <section className="panel pending-returns-panel"><div className="panel-heading"><h3>Décisions retour en attente</h3><span className="status retour">{pendingDecisions.length} à décider</span></div><div className="pending-returns-list">{pendingDecisions.map((item) => <button className="pending-return-item" key={item.id} onClick={() => { setScanned(item); setNextReturnDeliveryDate(''); setMessage(`Colis ${item.trackingCode} sélectionné. Choisissez une décision.`) }}><span><strong className="tracking">{item.trackingCode}</strong><small>{item.recipient} · {item.city}</small></span><span>Décider</span></button>)}</div></section>}
    <div className="scanner-layout scanner-workspace return-workspace">
      <section className="panel scanner-box"><div className="scanner-box-content"><ScannerQrMark variant="return" /><p className="scanner-step">RECEPTION</p><h3>Scanner un colis retourné</h3><p>Réceptionnez le colis, puis décidez s'il doit être relivré ou retourné.</p><button className="primary-button" disabled={returnCandidatesTotal === 0} onClick={() => setCameraOpen(true)}>Ouvrir la camera</button><ScannerPackageSearch query={returnQuery} results={matchingReturnCandidates} disabled={returnCandidatesTotal === 0} onQueryChange={setReturnQuery} onSelect={(item) => { setReturnQuery(''); setScanned(item) }} /></div></section>
      <section className="panel scan-result">
        <div className="scan-result-heading">
          <div><p className="eyebrow">VERIFICATION</p><h3>{canDecideReturn(scanned) ? 'Décision administrateur' : 'Colis retourné'}</h3></div>
          {scanned && <span className={`status ${scanned.status.toLowerCase().replaceAll(' ', '-')}`}>{scanned.status}</span>}
        </div>
        {scanned ? <>
          <div className="return-package-identity"><span>Colis</span><strong>{scanned.trackingCode}</strong></div>
          <div className="detail-row"><span>Destinataire</span><strong>{scanned.recipient}</strong></div>
          <div className="detail-row"><span>Livreur actuel</span><strong>{scanned.driver ?? 'Aucun (en agence)'}</strong></div>
          <div className="detail-row"><span>Adresse</span><strong>{scanned.address}, {scanned.city}</strong></div>
          {!canDecideReturn(scanned) ? <div className="return-reception-actions">
            <button className="primary-button return-confirm-button" disabled={saving || !canReceiveAtDepot} onClick={() => void receiveAtDepot()}>{saving ? 'Enregistrement...' : 'Confirmer la réception en agence'}</button>
          </div> : <div className="return-decision-actions">
            <button className="secondary-button" disabled={saving} onClick={() => setReturnPostponeModalOpen(true)}><strong>Reporter</strong><small>Choisir une nouvelle date</small></button>
            {isPendingReturnDecision(scanned) && <button className="depot-button" disabled={saving} onClick={() => void decideReturn('EN AGENCE')}><strong>Conserver en agence</strong><small>Conserver le colis sur place</small></button>}
            <button className="no-answer-button" disabled={saving} onClick={() => void decideReturn('PAS DE REPONSE')}><strong>Client absent / pas de réponse</strong><small>Passer le colis à traiter</small></button>
            <button className="danger-button" disabled={saving} onClick={() => void decideReturn('RETOUR DEFINITIF')}><strong>Retour définitif</strong><small>Préparer l’envoi à l’entreprise</small></button>
          </div>}
        </> : <div className="scan-empty"><div>RETOUR</div><strong>En attente de retour</strong><p>Scannez un colis remis par un livreur.</p></div>}
      </section>
    </div>
    <section className="panel return-table shipment-panel">
      <div className="panel-heading"><div><h3>Retours et colis annulés à envoyer</h3><p>Tous les jours sont inclus. Scannez les colis du carton, puis confirmez le bordereau.</p></div><span className="status retour">{returnedTotalItems} à envoyer</span></div>
      <div className="shipment-form">
        <form className="shipment-scan-row" onSubmit={(event) => { event.preventDefault(); void addToShipment(shipmentQuery) }}><input className="filter-input" value={shipmentQuery} onChange={(event) => setShipmentQuery(event.target.value)} inputMode="text" enterKeyHint="done" placeholder="Code retour ou numéro de téléphone" /><button className="secondary-button" type="submit">Ajouter</button><button className="secondary-button" type="button" onClick={() => setShipmentCameraOpen(true)}>Scanner</button></form>
        <label className="shipment-reference">Référence d’envoi <span>optionnel</span><input value={shipmentReference} onChange={(event) => setShipmentReference(event.target.value)} placeholder="Ex. RET-2026-08-21-01" /></label>
        <div className="shipment-footer"><strong><span>{shipmentPackageIds.length}</span> colis scanné(s)</strong><button className="primary-button" disabled={saving || shipmentPackageIds.length === 0} onClick={() => void confirmShipment()}>Confirmer l’envoi</button></div>
        {shipmentQuery.trim() && <div className="scanner-search-results shipment-search-results" role="listbox" aria-label="Résultats de la recherche des retours"><div className="scanner-search-results-header"><strong>{shipmentSearchTotalItems} résultat{shipmentSearchTotalItems > 1 ? 's' : ''}</strong><span>Sélectionnez un colis</span></div>{shipmentSearchResults.map((item) => <button type="button" role="option" key={item.id} onClick={() => addShipmentPackage(item)}><strong>{item.trackingCode}</strong><span>{item.recipient}</span><small>{item.phone || 'Téléphone non renseigné'}</small><em>{item.price} DH</em></button>)}{shipmentSearchTotalItems > shipmentSearchResults.length && <p>Affinez la recherche pour voir les autres colis.</p>}{shipmentSearchTotalItems === 0 && <p>Aucun retour correspondant.</p>}</div>}
      </div>
      {returnLoadError && <p className="driver-message error">{returnLoadError}</p>}{loadingReturnedPackages ? <div className="empty-state">Chargement des retours...</div> : <><PackageTable packages={returnedPackages} /><Pagination currentPage={page} totalItems={returnedTotalItems} pageSize={TABLE_PAGE_SIZE} onPageChange={setPage} /></>}
    </section>
    {cameraOpen && <BarcodeScanner onDetected={(trackingCode) => void handleCameraCode(trackingCode)} onClose={() => setCameraOpen(false)} />}{shipmentCameraOpen && <BarcodeScanner onDetected={(trackingCode) => void addToShipment(trackingCode)} onClose={() => setShipmentCameraOpen(false)} />}
    {returnPostponeModalOpen && scanned && <div className="attempt-modal-backdrop" role="dialog" aria-modal="true" aria-label="Date de relivraison">
      <section className="attempt-modal confirmation-modal">
        <div className="attempt-modal-header"><div><p className="eyebrow">REPORTER LA LIVRAISON</p><h2>{scanned.trackingCode}</h2><p>{scanned.recipient}</p></div><button className="secondary-button" disabled={saving} onClick={() => setReturnPostponeModalOpen(false)}>Fermer</button></div>
        <label className="driver-date">Nouvelle date de livraison<input autoFocus min={todayIsoDate()} type="date" value={nextReturnDeliveryDate} onChange={(event) => setNextReturnDeliveryDate(event.target.value)} /></label>
        <div className="form-actions"><button className="secondary-button" disabled={saving} onClick={() => setReturnPostponeModalOpen(false)}>Annuler</button><button className="primary-button" disabled={saving} onClick={() => void decideReturn('REPORTE')}>{saving ? 'Enregistrement...' : 'Programmer la relivraison'}</button></div>
      </section>
    </div>}
  </>
}

function AdminApp({ onLogout, onSessionExpired, adminName, onAccountUpdated }: { onLogout: () => void; onSessionExpired: () => void; adminName: string; onAccountUpdated: (name: string) => void }) {
  const [activePage, setActivePage] = useState<Page>('dashboard')
  const [recoveryVersion, setRecoveryVersion] = useState(0)
  const [packages, setPackages] = useState<DeliveryPackage[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [selectedDriver, setSelectedDriver] = useState<Driver | null>(null)
  const [driverDetailsStatus, setDriverDetailsStatus] = useState<DriverPackagesFilter>('TOUS')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const currentDate = todayIsoDate()
  const [selectedDate, setSelectedDate] = useState(currentDate)
  const [dashboardOverview, setDashboardOverview] = useState<DashboardOverview | null>(null)
  const refresh: Refresh = useCallback(async () => {
    const data = await fetchDashboardData(selectedDate)
    setPackages(data.packages)
    setDrivers(data.drivers)
    setDashboardOverview(data.overview)
    setError('')
  }, [selectedDate])
  const applyChangedPackage = useCallback((changed: DeliveryPackage) => {
    setPackages((current) => {
      const driverName = changed.driverId == null ? null : drivers.find((driver) => driver.id === changed.driverId)?.name ?? `Livreur #${changed.driverId}`
      const lastDriverName = changed.lastDriverId == null ? null : drivers.find((driver) => driver.id === changed.lastDriverId)?.name ?? `Livreur #${changed.lastDriverId}`
      const confirmationDriverName = changed.confirmationDriverId == null ? null : drivers.find((driver) => driver.id === changed.confirmationDriverId)?.name ?? `Livreur #${changed.confirmationDriverId}`
      const item = { ...changed, driver: driverName, lastDriverName, confirmationDriverName }
      const existingIndex = current.findIndex((packageItem) => packageItem.id === item.id)
      if (existingIndex < 0) return [item, ...current]
      return current.map((packageItem) => packageItem.id === item.id ? item : packageItem)
    })
  }, [drivers])
  const handleRealtimeChange = useCallback((change: { type: string; packageId: number | null }) => {
    if (change.type === 'refresh' || change.type === 'ready') {
      setRecoveryVersion(version => version + 1)
      void refresh().catch(error => setError(errorMessage(error)))
      return
    }
    if (change.type !== 'package' || change.packageId == null) return
    if (activePage === 'dashboard') {
      void refresh().catch(error => setError(errorMessage(error)))
      return
    }
    void fetchAdminPackage(change.packageId)
      .then(applyChangedPackage)
      // A deleted parcel has no individual response, so refresh only in this rare case.
      .catch(() => { void refresh().catch(error => setError(errorMessage(error))) })
  }, [activePage, applyChangedPackage, refresh])
  useEffect(() => {
    let mounted = true
    async function loadDashboard(initialLoad = false) {
      try {
        const data = await fetchDashboardData(selectedDate)
        if (!mounted) return
        setPackages(data.packages)
        setDrivers(data.drivers)
        setDashboardOverview(data.overview)
        setError('')
      } catch (error) {
        if (mounted) setError(errorMessage(error))
      } finally {
        if (mounted && initialLoad) setLoading(false)
      }
    }
    void loadDashboard(true)
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') void loadDashboard() }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      mounted = false
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [selectedDate])
  // Callback changes must not reconnect the stream after every data refresh.
  const realtimeHandlerRef = useRef(handleRealtimeChange)
  useEffect(() => { realtimeHandlerRef.current = handleRealtimeChange }, [handleRealtimeChange])
  useEffect(() => subscribeToRealtimeChanges(change => realtimeHandlerRef.current(change), onSessionExpired), [onSessionExpired])
  function showDriverPackages(driver: Driver, initialStatus: DriverPackagesFilter = 'TOUS') { setSelectedDriver(driver); setDriverDetailsStatus(initialStatus); setActivePage('driver-details') }
  const packagesForSelectedDate = useMemo(() => packages.filter((item) =>
    item.createdAt?.slice(0, 10) === selectedDate
    || item.updatedAt?.slice(0, 10) === selectedDate
    || item.nextDeliveryDate === selectedDate
    || item.nextConfirmationAt?.slice(0, 10) === selectedDate
    || item.returnedToCompanyAt?.slice(0, 10) === selectedDate
    || item.returnedToDepotAt?.slice(0, 10) === selectedDate,
  ), [packages, selectedDate])
  const driversForSelectedDate = useMemo(() => {
    const statsByDriverId = new Map(dashboardOverview?.drivers.map((stat) => [stat.driverId, stat]) ?? [])
    return drivers.map((driver) => {
      const stats = statsByDriverId.get(driver.id)
      return { ...driver, assigned: stats?.assigned ?? 0, confirmed: stats?.confirmed ?? 0,
        inProgress: stats?.inProgress ?? 0, delivered: stats?.delivered ?? 0,
        returns: stats?.returns ?? 0, earned: Number(stats?.deliveredAmount ?? 0) }
    })
  }, [dashboardOverview, drivers])
  const pageContent = activePage === 'dashboard' ? <Dashboard packages={packages} drivers={drivers} overview={dashboardOverview} selectedDate={selectedDate} onNavigate={setActivePage} onImported={refresh} /> : activePage === 'packages' ? <PackagesPage recoveryVersion={recoveryVersion} selectedDate={selectedDate} onImported={refresh} /> : activePage === 'reception' ? <ReceptionPage packages={packagesForSelectedDate} onRefresh={refresh} /> : activePage === 'scanner' ? <ScannerPage drivers={driversForSelectedDate} onRefresh={refresh} /> : activePage === 'drivers' ? <DriversPage drivers={driversForSelectedDate} selectedDate={selectedDate} onRefresh={refresh} onViewPackages={(driver) => showDriverPackages(driver)} onViewInProgress={(driver) => showDriverPackages(driver, ALL_DAYS_IN_PROGRESS)} /> : activePage === 'account' ? <AccountPage onSaved={(profile) => onAccountUpdated(profile.name)} /> : activePage === 'driver-details' && selectedDriver ? <DriverPackagesPage recoveryVersion={recoveryVersion} key={`${selectedDriver.id}-${selectedDate}`} initialStatus={driverDetailsStatus} driver={selectedDriver} selectedDate={selectedDate} onBack={() => setActivePage('drivers')} /> : <ReturnsPage recoveryVersion={recoveryVersion} packages={packages} onRefresh={refresh} />
  const returnsCount = packages.filter((item) => item.status === 'RETOUR').length
  return <div className="app-shell"><Sidebar activePage={activePage} onNavigate={setActivePage} returnsCount={returnsCount} /><main className="main"><Topbar title={pageTitles[activePage]} selectedDate={selectedDate} maxDate={currentDate} onDateChange={setSelectedDate} onLogout={onLogout} adminName={adminName} onOpenAccount={() => setActivePage('account')} /><div className="content">{loading ? <div className="loading-state">Chargement des donnees...</div> : <>{error && <div className="error-state" role="alert">{error}<button className="secondary-button" onClick={() => { void refresh().catch(error => setError(errorMessage(error))) }}>Réessayer</button></div>}{pageContent}</>}</div></main></div>
}

function App() {
  const [auth, setAuth] = useState<AuthUser | null>(() => getAuth())
  const [loginNotice, setLoginNotice] = useState('')
  const logout = useCallback(() => { clearAuth(); setAuth(null); setLoginNotice('') }, [])
  // Keeps the session in step with « Mon compte » so a reload shows the new name.
  const accountUpdated = useCallback((name: string) => {
    if (!auth) return
    const next = { ...auth, name }
    saveAuth(next)
    setAuth(next)
  }, [auth])
  const sessionExpired = useCallback(() => {
    clearAuth()
    setAuth(null)
    setLoginNotice('Votre session a expiré ou votre accès a été refusé. Veuillez vous reconnecter.')
  }, [])
  if (!auth) return <LoginPage notice={loginNotice} onLogin={() => { setLoginNotice(''); setAuth(getAuth()) }} />
  return <Suspense fallback={<div className="loading-state">Chargement...</div>}>
    {auth.role === 'DRIVER' ? <DriverPage onSessionExpired={sessionExpired} onLogout={logout} driverName={auth.name} /> : <AdminApp onSessionExpired={sessionExpired} onLogout={logout} adminName={auth.name} onAccountUpdated={accountUpdated} />}
  </Suspense>
}

export default App
