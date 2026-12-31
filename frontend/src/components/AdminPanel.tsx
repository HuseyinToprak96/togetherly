import { TransientError } from './TransientError'
import { useEffect, useRef, useState, type FormEvent, type RefCallback } from 'react'
import { AdminAnalytics } from './AdminAnalytics'
import { AdminMembers } from './AdminMembers'
import { AdminGames } from './AdminGames'
import { AdminSocialFeatures } from './AdminSocialFeatures'
import { AdminMobileApps } from './AdminMobileApps'
import { AdminAppIdentity } from './AdminAppIdentity'
import { useAppName } from '../lib/appIdentity'
import { AdminDailyGames } from './AdminDailyGames'
import { AdminDailyTasks } from './AdminDailyTasks'
import { AdminAvatars } from './AdminAvatars'
import { AdminRoomThemes } from './AdminRoomThemes'
import { AdminBotSettings, AdminPublicRooms } from './AdminPublicRooms'
import { AdminAdministrators } from './AdminAdministrators'
import { AdminButtons } from './AdminButtons'
import { AdminActivity } from './AdminActivity'
import { AdminServiceRequests } from './AdminServiceRequests'
import { AdminNavigation } from './AdminNavigation'
import { ADMIN_SECTIONS as sections, canAccessAdminSection, type AdminSection as Section } from '../lib/adminPermissions'
import { useSocialFeatures } from '../lib/socialFeatures'
import { SEASON_LABELS, SEASONS, type Season } from '../lib/season'
import {
  banAccount,
  createAdminReport,
  createRecoveryCode,
  getCurrentAccount,
  getAdminNewMemberNotifications,
  getBanModerators,
  getModerationAccess,
  getModerationBans,
  getModerationReports,
  grantGold,
  markAdminDailyLoginNotificationsSeen,
  markAdminNewMemberNotificationsSeen,
  reviewModerationReport,
  revokeBan,
  setBanModerator,
  setSocialFeature,
  type BanModerator,
  type Account,
  type AdminDailyLoginNotification,
  type ModerationAccess,
  type ModerationBan,
  type ModerationReport,
} from '../lib/api'

type Props = {
  onClose: () => void
  onEnterRoom: (code: string, name: string, returnToAdminRoomCode?: string, isAdminControlRoom?: boolean) => Promise<boolean>
  seasonPreview: Season | null
  onSeasonPreviewChange: (season: Season | null) => void
  notificationHostRef: RefCallback<HTMLDivElement>
}
const getSection = (): Section => {
  const selected = new URLSearchParams(location.search).get('section')
  return sections.find(([key]) => key === selected)?.[0] ?? 'overview'
}

const formatDate = (time: number) => new Date(time).toLocaleString()

export function AdminPanel({ onClose, onEnterRoom, seasonPreview, onSeasonPreviewChange, notificationHostRef }: Props) {
  const appName = useAppName()
  const { features, error: featuresError, refresh: refreshFeatures } = useSocialFeatures()
  const goldEnabled = features?.gold === true
  const [access, setAccess] = useState<ModerationAccess | null>(null)
  const [currentAccount, setCurrentAccount] = useState<Account | null>(null)
  const [reports, setReports] = useState<ModerationReport[]>([])
  const [bans, setBans] = useState<ModerationBan[]>([])
  const [moderators, setModerators] = useState<BanModerator[]>([])
  const [newMemberUnreadCount, setNewMemberUnreadCount] = useState(0)
  const [newMemberNotifications, setNewMemberNotifications] = useState<AdminDailyLoginNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [requestedSection, setSection] = useState<Section>(getSection)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [targetEmail, setTargetEmail] = useState('')
  const [banReason, setBanReason] = useState('')
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [reportEmail, setReportEmail] = useState('')
  const [reportReason, setReportReason] = useState('')
  const [moderatorEmail, setModeratorEmail] = useState('')
  const [recoveryUsername, setRecoveryUsername] = useState('')
  const [recoveryCode, setRecoveryCode] = useState<{ code: string; expiresAt: number; displayName: string } | null>(null)
  const [goldTarget, setGoldTarget] = useState('')
  const [goldTargetType, setGoldTargetType] = useState<'username' | 'email' | 'id'>('username')
  const [goldAmount, setGoldAmount] = useState('')
  const goldOperations = useRef(new Map<string, string>())
  const allowedSections = sections.filter(([key]) => canAccessAdminSection(access, key) && (key !== 'gold' || goldEnabled))
  const section = allowedSections.find(([key]) => key === requestedSection)?.[0] ?? allowedSections[0]?.[0]

  const toggleModernAppearance = async (enabled: boolean) => {
    setBusy('modern-appearance')
    setError(null)
    setMessage(null)
    try {
      await setSocialFeature('modern-appearance', enabled)
      setMessage(enabled ? 'Yeni görünüm kullanıcıların seçimine açıldı.' : 'Yeni görünüm kullanıcılar için kapatıldı.')
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Görünüm ayarı değiştirilemedi.')
    } finally {
      setBusy(null)
    }
  }

  const toggleSeasonalWeather = async (enabled: boolean) => {
    setBusy('seasonal-weather')
    setError(null)
    setMessage(null)
    try {
      await setSocialFeature('seasonal-weather', enabled)
      setMessage(enabled ? 'Mevsimsel kar ve yağmur efektleri açıldı.' : 'Mevsimsel kar ve yağmur efektleri kapatıldı.')
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Mevsimsel efekt ayarı değiştirilemedi.')
    } finally {
      setBusy(null)
    }
  }

  const toggleNewYearMode = async (enabled: boolean) => {
    setBusy('new-year-mode')
    setError(null)
    setMessage(null)
    try {
      await setSocialFeature('new-year-mode', enabled)
      setMessage(enabled ? 'Yılbaşı modu tüm kullanıcılara açıldı.' : 'Yılbaşı modu tüm kullanıcılar için kapatıldı.')
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yılbaşı modu değiştirilemedi.')
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    const onPop = () => { setSection(getSection()); setRecoveryCode(null); setMessage(null); setError(null) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const isPrimaryAdminAccount = access?.isPrimaryAdmin === true

  useEffect(() => {
    if (!isPrimaryAdminAccount) {
      setNewMemberUnreadCount(0)
      setNewMemberNotifications([])
      return
    }
    let cancelled = false
    const refresh = async () => {
      try {
        const page = await getAdminNewMemberNotifications()
        if (!cancelled) {
          setNewMemberUnreadCount(page.unreadCount)
          setNewMemberNotifications(page.notifications)
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Yeni üye bildirimleri alınamadı.')
      }
    }
    if (section === 'members') return
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [isPrimaryAdminAccount, section])

  useEffect(() => {
    if (!isPrimaryAdminAccount || section !== 'members') return
    let cancelled = false
    void getAdminNewMemberNotifications()
      .then(async (page) => {
        if (cancelled) return
        setNewMemberNotifications(page.notifications)
        await markAdminNewMemberNotificationsSeen(page.notifications.map((item) => item.accountId))
        const remaining = await getAdminNewMemberNotifications()
        if (!cancelled) {
          setNewMemberUnreadCount(remaining.unreadCount)
        }
        await markAdminDailyLoginNotificationsSeen()
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Yeni üye bildirimleri okundu olarak işaretlenemedi.')
      })
    return () => { cancelled = true }
  }, [isPrimaryAdminAccount, section])

  const navigate = (next: Section) => {
    if (busy) return
    const url = new URL(location.href)
    url.searchParams.set('section', next)
    history.pushState(null, '', `${url.pathname}${url.search}`)
    setSection(next)
    setRecoveryCode(null)
    setMessage(null)
    setError(null)
  }

  const loadData = async (currentAccess: ModerationAccess) => {
    const [nextReports, nextBans, nextModerators] = await Promise.all([
      canAccessAdminSection(currentAccess, 'reports') ? getModerationReports() : [],
      canAccessAdminSection(currentAccess, 'bans') ? getModerationBans() : [],
      canAccessAdminSection(currentAccess, 'moderators') ? getBanModerators() : [],
    ])
    setReports(nextReports)
    setBans(nextBans)
    setModerators(nextModerators)
  }

  const refresh = async () => {
    setError(null)
    try {
      const currentAccess = await getModerationAccess()
      setAccess(currentAccess)
      await loadData(currentAccess)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yönetim verileri alınamadı.')
    }
  }

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const [account, currentAccess] = await Promise.all([getCurrentAccount(), getModerationAccess()])
        if (cancelled) return
        setCurrentAccount(account)
        setAccess(currentAccess)
        if (currentAccess.isAdmin) {
          const [nextReports, nextBans, nextModerators] = await Promise.all([
            canAccessAdminSection(currentAccess, 'reports') ? getModerationReports() : [],
            canAccessAdminSection(currentAccess, 'bans') ? getModerationBans() : [],
            canAccessAdminSection(currentAccess, 'moderators') ? getBanModerators() : [],
          ])
          if (cancelled) return
          setReports(nextReports)
          setBans(nextBans)
          setModerators(nextModerators)
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Yönetim paneli açılamadı.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [])

  const submitBan = async (event: FormEvent) => {
    event.preventDefault()
    setBusy('ban')
    setError(null)
    setMessage(null)
    try {
      await banAccount(targetEmail.trim(), durationMinutes, banReason.trim())
      setTargetEmail('')
      setBanReason('')
      setMessage('Ban uygulandı.')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ban uygulanamadı.')
    } finally {
      setBusy(null)
    }
  }

  const banFromReport = async (report: ModerationReport) => {
    setBusy(report.id)
    setError(null)
    setMessage(null)
    try {
      await banAccount('', durationMinutes, report.reason, report.targetAccountId)
      setMessage(`${report.targetDisplayName} için ban uygulandı.`)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ban uygulanamadı.')
    } finally {
      setBusy(null)
    }
  }

  const submitReport = async (event: FormEvent) => {
    event.preventDefault()
    setBusy('report')
    setError(null)
    setMessage(null)
    try {
      await createAdminReport(reportEmail.trim(), reportReason.trim())
      setReportEmail('')
      setReportReason('')
      setMessage('Rapor oluşturuldu.')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rapor oluşturulamadı.')
    } finally {
      setBusy(null)
    }
  }

  const submitGold = async (event: FormEvent) => {
    event.preventDefault()
    const target = goldTarget.trim()
    const amount = Number(goldAmount)
    if (!target || (goldTargetType === 'id' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target))) {
      setError(goldTargetType === 'id' ? 'Geçerli bir hesap ID’si gir.' : 'Hesap bilgisi gir.')
      return
    }
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 2147483647) {
      setError('Pozitif bir tam sayı gir (en fazla 2.147.483.647).')
      return
    }
    const operationKey = `${goldTargetType}:${target.toLowerCase()}:${amount}`
    let operationId = goldOperations.current.get(operationKey)
    if (!operationId) {
      operationId = crypto.randomUUID()
      goldOperations.current.set(operationKey, operationId)
    }
    setBusy('gold')
    setError(null)
    setMessage(null)
    try {
      const targetRequest = goldTargetType === 'username'
        ? { targetUsername: target }
        : goldTargetType === 'email' ? { targetEmail: target } : { targetAccountId: target }
      const result = await grantGold(targetRequest, amount, operationId)
      goldOperations.current.delete(operationKey)
      setGoldTarget('')
      setGoldAmount('')
      setMessage(`${result.detail} Yeni bakiye: ${result.balance} altın.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Altın tanımlanamadı.')
    } finally {
      setBusy(null)
    }
  }

  const submitRecovery = async (event: FormEvent) => {
    event.preventDefault()
    setBusy('recovery')
    setError(null)
    setMessage(null)
    setRecoveryCode(null)
    try {
      setRecoveryCode(await createRecoveryCode(recoveryUsername.trim()))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kurtarma kodu oluşturulamadı.')
    } finally {
      setBusy(null)
    }
  }

  const toggleModerator = async (email: string, enabled: boolean) => {
    setBusy(email)
    setError(null)
    try {
      await setBanModerator(email, enabled)
      await refresh()
      setMessage(enabled ? 'Ban yetkisi verildi. Bu kullanıcı en fazla 1 saat ban verebilir.' : 'Ban yetkisi kaldırıldı.')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yetki değiştirilemedi.')
      return false
    } finally {
      setBusy(null)
    }
  }

  const dismissReport = async (report: ModerationReport) => {
    setBusy(report.id)
    setError(null)
    try {
      await reviewModerationReport(report.id)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rapor güncellenemedi.')
    } finally {
      setBusy(null)
    }
  }

  const removeBan = async (accountId: string) => {
    setBusy(accountId)
    setError(null)
    try {
      await revokeBan(accountId)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ban kaldırılamadı.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="lobby">
      <header className="lobby-brand">
        <span className="brand-mark">◒</span> {appName} · yönetim
        <div className="notification-host" ref={notificationHostRef} />
        <button className="ghost-button admin-close" onClick={onClose}>Siteye dön</button>
      </header>
      <section className="admin-panel">
        <header className="admin-panel-header">
          <div>
            <p className="eyebrow">YÖNETİM MERKEZİ</p>
            <h1>Yönetim paneli</h1>
            <p className="admin-panel-description">Uygulama ayarlarını, kullanıcıları ve odaları tek yerden yönetin.</p>
          </div>
          {access && (access.isAdmin || access.canBan) && (
            <span className="admin-role-chip">
              <span aria-hidden="true" />
              {access.isPrimaryAdmin ? 'Asıl Admin' : access.isAdmin ? 'Admin' : 'Ban moderatörü'}
            </span>
          )}
        </header>
        {loading ? <p className="account-empty">Yetkiler kontrol ediliyor…</p> : null}
        {!loading && access && !access.isAdmin && !access.canBan && (
          <p className="form-error">Bu paneli kullanma yetkin yok. Yönetici hesabı yapılandırılmamış veya hesabına ban yetkisi verilmemiş.</p>
        )}
        {access && (access.isAdmin || access.canBan) && (
          <div className="admin-panel-layout">
            <AdminNavigation allowedSections={allowedSections} section={section} busy={busy !== null}
              membersBadgeCount={isPrimaryAdminAccount ? newMemberUnreadCount : 0} onNavigate={navigate} />
            <div className="admin-panel-content">
              {allowedSections.length === 0 && <p className="account-empty">Hesabına henüz yönetim menüsü yetkisi verilmemiş.</p>}
            {access.isPrimaryAdmin && section === 'administrators' && <AdminAdministrators />}
            {access.isPrimaryAdmin && section === 'activity' && <AdminActivity />}
            {access.isPrimaryAdmin && section === 'service-requests' && <AdminServiceRequests />}
            {access.isAdmin && section === 'overview' && <AdminAnalytics
              isPrimaryAdmin={isPrimaryAdminAccount}
            />}
            {access.isAdmin && section === 'games' && <AdminGames />}
            {access.isAdmin && section === 'daily-games' && <AdminDailyGames />}
            {access.isAdmin && section === 'daily-tasks' && <AdminDailyTasks />}
            {access.isAdmin && section === 'social' && <>
              <AdminAppIdentity />
              <AdminSocialFeatures />
              <AdminMobileApps />
            </>}
            {access.isAdmin && section === 'buttons' && <AdminButtons
              accountName={currentAccount?.displayName ?? 'Admin'}
              onEnterRoom={(code, name) => onEnterRoom(code, name)}
            />}
            {access.isAdmin && section === 'avatars' && <AdminAvatars />}
            {access.isAdmin && section === 'room-themes' && <AdminRoomThemes />}
            {access.isAdmin && section === 'bot-settings' && <AdminBotSettings />}
            {access.isAdmin && section === 'public-rooms' && <AdminPublicRooms
              isPrimaryAdmin={access.isPrimaryAdmin}
              canViewReports={canAccessAdminSection(access, 'reports')}
              onEnterRoom={(code, returnToAdminRoomCode, isAdminControlRoom) =>
                onEnterRoom(code, currentAccount?.displayName ?? 'Asıl Admin', returnToAdminRoomCode, isAdminControlRoom)}
            />}
            {access.isAdmin && section === 'themes' && (
              <section className="admin-section">
                <h2>Uygulama görünümü</h2>
                <p className="account-empty">Yeni görünüm açıldığında kullanıcılar profil menüsünden klasik veya yeni görünümü seçebilir. Gündüz ve gece saatlere göre otomatik değişir.</p>
                {featuresError && <p className="form-error" role="alert">{featuresError} <button type="button" className="secondary-button" onClick={refreshFeatures}>Tekrar dene</button></p>}
                <label className="welcome-popup-enabled">
                  <input type="checkbox" checked={features?.['modern-appearance'] === true} disabled={!features || busy !== null}
                    onChange={(event) => void toggleModernAppearance(event.target.checked)} />
                  Yeni görünümü kullanıcıların seçimine aç
                </label>
                <h2 className="admin-season-heading">Mevsim temaları</h2>
                <label className="welcome-popup-enabled">
                  <input type="checkbox" checked={features?.['new-year-mode'] !== false} disabled={!features || busy !== null}
                    onChange={(event) => void toggleNewYearMode(event.target.checked)} />
                  Yılbaşı modunu tüm kullanıcılara aç
                </label>
                <label className="welcome-popup-enabled">
                  <input type="checkbox" checked={features?.['seasonal-weather'] !== false} disabled={!features || busy !== null}
                    onChange={(event) => void toggleSeasonalWeather(event.target.checked)} />
                  Mevsimsel kar ve yağmur efektlerini tüm kullanıcılara aç
                </label>
                <p className="account-empty">Bir tema seçerek bu tarayıcıda önizle. Diğer kullanıcıların otomatik teması değişmez; sayfayı yenileyince önizleme sona erer.</p>
                <div className="admin-season-options" role="group" aria-label="Mevsim teması önizlemesi">
                  <button type="button" className={`admin-season-option${seasonPreview === null ? ' selected' : ''}`} aria-pressed={seasonPreview === null} onClick={() => onSeasonPreviewChange(null)}>
                    <strong>Otomatik</strong><small>Geçerli mevsim</small>
                  </button>
                  {SEASONS.map((key) => (
                    <button type="button" key={key} className={`admin-season-option${seasonPreview === key ? ' selected' : ''}`} aria-pressed={seasonPreview === key} onClick={() => onSeasonPreviewChange(key)}>
                      <strong><span aria-hidden="true">{SEASON_LABELS[key].icon}</span> {SEASON_LABELS[key].name}</strong><small>Önizle</small>
                    </button>
                  ))}
                </div>
                <p className="account-empty">Sitenin tamamını görmek için “Siteye dön” düğmesini kullanabilirsin.</p>
              </section>
            )}
            {access.isAdmin && section === 'members' && <AdminMembers
              accountId={currentAccount?.id ?? null}
              isPrimaryAdmin={isPrimaryAdminAccount}
              newMemberNotifications={newMemberNotifications}
              allowedActions={(['gold', 'recovery', 'ban'] as const).filter((action) => canAccessAdminSection(access, action))}
              onAction={(action, member) => {
              if (action === 'gold') { setGoldTargetType('id'); setGoldTarget(member.id) }
              if (action === 'recovery') setRecoveryUsername(member.displayName)
              if (action === 'ban') setTargetEmail(member.email)
              navigate(action)
            }} />}
            {section === 'ban' && <section className="admin-section">
              <h2>Ban uygula</h2>
              <p className="account-empty">Banlar public odalarda geçerlidir. Misafirler kalıcı banlanamaz. En fazla {access.maximumBanMinutes} dakika.</p>
              <form className="account-form" onSubmit={(event) => void submitBan(event)}>
                <label>E-posta<input type="email" required value={targetEmail} onChange={(event) => setTargetEmail(event.target.value)} /></label>
                <label>
                  Süre
                  <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>
                    {[1, 5, 15, 60, 360, 1440].filter((minutes) => minutes <= access.maximumBanMinutes).map((minutes) => (
                      <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} dakika` : minutes % 60 ? `${minutes / 60} saat` : `${minutes / 60} saat`}</option>
                    ))}
                  </select>
                </label>
                <label>Neden<input required minLength={5} maxLength={500} value={banReason} onChange={(event) => setBanReason(event.target.value)} /></label>
                <button className="primary-button" disabled={busy !== null}>{busy === 'ban' ? 'Uygulanıyor…' : 'Ban uygula'}</button>
              </form>
            </section>}

            {access.isAdmin && (
              <>
                {section === 'recovery' && <section className="admin-section">
                  <h2>Hesap kurtarma</h2>
                  <p className="account-empty">Kullanıcının kimliğini doğrula. Kod 15 dakika geçerli ve tek kullanımlıktır; yalnızca hesap sahibine güvenli şekilde ilet.</p>
                  <form className="account-form" onSubmit={(event) => void submitRecovery(event)}>
                    <label>Kullanıcı adı<input required minLength={2} maxLength={30} disabled={busy !== null} value={recoveryUsername} onChange={(event) => setRecoveryUsername(event.target.value)} /></label>
                    <button className="secondary-button" disabled={busy !== null}>{busy === 'recovery' ? 'Oluşturuluyor…' : 'Kurtarma kodu oluştur'}</button>
                  </form>
                  {recoveryCode && (
                    <div className="admin-item">
                      <div className="owned-room-info">
                        <strong>{recoveryCode.displayName} · {formatDate(recoveryCode.expiresAt)} tarihine kadar</strong>
                        <label>Kurtarma kodu<input readOnly value={recoveryCode.code} onFocus={(event) => event.target.select()} /></label>
                        <small>Yeni kod oluşturmak önceki kodu geçersiz kılar.</small>
                      </div>
                      <button className="secondary-button" onClick={() => setRecoveryCode(null)}>Kodu gizle</button>
                    </div>
                  )}
                </section>}
                {section === 'gold' && goldEnabled && <section className="admin-section">
                  <h2>Altın tanımla</h2>
                  <p className="account-empty">Kullanıcı adı, kayıtlı e-posta veya hesap ID’si ile altın ekle.</p>
                  <form className="account-form" onSubmit={(event) => void submitGold(event)}>
                    <label>Hesap arama türü
                      <select disabled={busy !== null} value={goldTargetType} onChange={(event) => {
                        const value = event.target.value
                        if (value === 'username' || value === 'email' || value === 'id') setGoldTargetType(value)
                      }}>
                        <option value="username">Kullanıcı adı</option>
                        <option value="email">E-posta</option>
                        <option value="id">Hesap ID’si</option>
                      </select>
                    </label>
                    <label>Hesap bilgisi<input required maxLength={254} disabled={busy !== null} value={goldTarget} onChange={(event) => setGoldTarget(event.target.value)} /></label>
                    <label>Altın miktarı<input type="number" min="1" max="2147483647" step="1" required disabled={busy !== null} value={goldAmount} onChange={(event) => setGoldAmount(event.target.value)} /></label>
                    <button className="primary-button" disabled={busy !== null}>{busy === 'gold' ? 'Ekleniyor…' : 'Altın tanımla'}</button>
                  </form>
                </section>}

                {section === 'reports' && <section className="admin-section">
                  <h2>Raporlar <span className="online-count">{reports.filter((report) => report.status === 'open').length}</span></h2>
                  {access.canBan && reports.some((report) => report.status === 'open') && (
                    <label className="admin-report-duration">Rapordan uygulanan ban süresi
                      <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>
                        {[1, 5, 15, 60, 360, 1440].filter((minutes) => minutes <= access.maximumBanMinutes).map((minutes) => (
                          <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} dakika` : `${minutes / 60} saat`}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {reports.length === 0 ? <p className="account-empty">Henüz rapor yok.</p> : reports.map((report) => (
                    <article className="admin-item" key={report.id}>
                      <div className="owned-room-info">
                        <strong>{report.targetDisplayName} · {report.status === 'open' ? 'Açık' : report.status === 'withdrawn' ? 'Raporlayan geri çekti' : 'İncelendi'}</strong>
                        <small>{report.reporterDisplayName} tarafından · {formatDate(report.createdAt)}</small>
                        <p>{report.reason}</p>
                      </div>
                      {report.status === 'open' && (
                        <div className="admin-item-actions">
                          {access.canBan && <button className="delete-room-button" disabled={busy !== null} onClick={() => void banFromReport(report)}>Banla</button>}
                          <button className="secondary-button" disabled={busy !== null} onClick={() => void dismissReport(report)}>İncelendi</button>
                        </div>
                      )}
                    </article>
                  ))}
                </section>}

                {section === 'new-report' && <section className="admin-section">
                  <h2>Admin raporu oluştur</h2>
                  <form className="account-form" onSubmit={(event) => void submitReport(event)}>
                    <label>Hedef hesabın e-postası<input type="email" required value={reportEmail} onChange={(event) => setReportEmail(event.target.value)} /></label>
                    <label>Neden<input required minLength={5} maxLength={500} value={reportReason} onChange={(event) => setReportReason(event.target.value)} /></label>
                    <button className="secondary-button" disabled={busy !== null}>{busy === 'report' ? 'Kaydediliyor…' : 'Rapor oluştur'}</button>
                  </form>
                </section>}

                {section === 'moderators' && <section className="admin-section">
                  <h2>Ban yetkisi ver</h2>
                  <p className="account-empty">Yetki verdiğin hesaplar en fazla 60 dakika ban uygulayabilir.</p>
                  <form className="friend-add-form" onSubmit={(event) => { event.preventDefault(); void toggleModerator(moderatorEmail.trim(), true).then((success) => { if (success) setModeratorEmail('') }) }}>
                    <input type="email" required placeholder="Kayıtlı hesap e-postası" value={moderatorEmail} onChange={(event) => setModeratorEmail(event.target.value)} />
                    <button className="secondary-button" disabled={busy !== null}>Yetki ver</button>
                  </form>
                  {moderators.map((moderator) => (
                    <article className="admin-item" key={moderator.accountId}>
                      <div className="owned-room-info"><strong>{moderator.displayName}</strong><small>{moderator.email}</small></div>
                      <button className="delete-room-button" disabled={busy !== null} onClick={() => void toggleModerator(moderator.email, false)}>Yetkiyi al</button>
                    </article>
                  ))}
                </section>}

                {section === 'bans' && <section className="admin-section">
                  <h2>Aktif banlar</h2>
                  {bans.length === 0 ? <p className="account-empty">Aktif ban yok.</p> : bans.map((ban) => (
                    <article className="admin-item" key={ban.accountId}>
                      <div className="owned-room-info">
                        <strong>{ban.displayName} · {formatDate(ban.expiresAt)} tarihine kadar</strong>
                        <small>{ban.reason}</small>
                      </div>
                      <button className="secondary-button" disabled={busy !== null} onClick={() => void removeBan(ban.accountId)}>Banı kaldır</button>
                    </article>
                  ))}
                </section>}
              </>
            )}
            </div>
          </div>
        )}
        {message && <p className="social-message">{message}</p>}
        {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
      </section>
    </main>
  )
}
