import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  banAccount,
  createAdminReport,
  createRecoveryCode,
  getCurrentAccount,
  getBanModerators,
  getModerationAccess,
  getModerationBans,
  getModerationReports,
  grantGold,
  reviewModerationReport,
  revokeBan,
  setBanModerator,
  type BanModerator,
  type Account,
  type ModerationAccess,
  type ModerationBan,
  type ModerationReport,
} from '../lib/api'

type Props = { onClose: () => void }

const formatDate = (time: number) => new Date(time).toLocaleString()

export function AdminPanel({ onClose }: Props) {
  const [access, setAccess] = useState<ModerationAccess | null>(null)
  const [currentAccount, setCurrentAccount] = useState<Account | null>(null)
  const [reports, setReports] = useState<ModerationReport[]>([])
  const [bans, setBans] = useState<ModerationBan[]>([])
  const [moderators, setModerators] = useState<BanModerator[]>([])
  const [loading, setLoading] = useState(true)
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

  const loadData = async (isAdmin: boolean) => {
    if (!isAdmin) return
    const [nextReports, nextBans, nextModerators] = await Promise.all([
      getModerationReports(),
      getModerationBans(),
      getBanModerators(),
    ])
    setReports(nextReports)
    setBans(nextBans)
    setModerators(nextModerators)
  }

  const refresh = async (isAdmin = access?.isAdmin ?? false) => {
    setError(null)
    try {
      await loadData(isAdmin)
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
            getModerationReports(),
            getModerationBans(),
            getBanModerators(),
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
      await refresh(true)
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
      await refresh(true)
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
      await refresh(true)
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
      await refresh(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ban kaldırılamadı.')
    } finally {
      setBusy(null)
    }
  }

  const copyAccountId = async () => {
    if (!currentAccount) return
    try {
      await navigator.clipboard.writeText(currentAccount.id)
      setMessage('Hesap ID’si kopyalandı.')
    } catch {
      setError('Hesap ID’si kopyalanamadı. ID’yi seçip elle kopyala.')
    }
  }

  return (
    <main className="lobby">
      <header className="lobby-brand">
        <span className="brand-mark">◒</span> togetherly · yönetim
        <button className="ghost-button admin-close" onClick={onClose}>Siteye dön</button>
      </header>
      <section className="admin-panel">
        <p className="eyebrow">MODERASYON</p>
        <h1>Yönetim paneli</h1>
        <p className="account-empty">Banlar tüm public odalarda geçerlidir. Özel oda kurucularının oda içi yetkileri bu sistemden etkilenmez. Misafirler bu sistemle kalıcı olarak banlanamaz.</p>
        {currentAccount && (
          <div className="admin-account-id">
            <small>Giriş yapılan hesabın ID’si: <code>{currentAccount.id}</code></small>
            <button className="secondary-button" onClick={() => void copyAccountId()}>ID’yi kopyala</button>
          </div>
        )}
        {loading ? <p className="account-empty">Yetkiler kontrol ediliyor…</p> : null}
        {!loading && access && !access.canBan && (
          <p className="form-error">Bu paneli kullanma yetkin yok. Yönetici hesabı yapılandırılmamış veya hesabına ban yetkisi verilmemiş.</p>
        )}
        {access?.canBan && (
          <>
            <section className="admin-section">
              <h2>Ban uygula</h2>
              <p className="account-empty">En fazla {access.maximumBanMinutes} dakika. Kişinin kayıtlı e-postasını gir.</p>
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
            </section>

            {access.isAdmin && (
              <>
                <section className="admin-section">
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
                </section>
                <section className="admin-section">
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
                </section>

                <section className="admin-section">
                  <h2>Raporlar <span className="online-count">{reports.filter((report) => report.status === 'open').length}</span></h2>
                  {reports.length === 0 ? <p className="account-empty">Henüz rapor yok.</p> : reports.map((report) => (
                    <article className="admin-item" key={report.id}>
                      <div className="owned-room-info">
                        <strong>{report.targetDisplayName} · {report.status === 'open' ? 'Açık' : 'İncelendi'}</strong>
                        <small>{report.reporterDisplayName} tarafından · {formatDate(report.createdAt)}</small>
                        <p>{report.reason}</p>
                      </div>
                      {report.status === 'open' && (
                        <div className="admin-item-actions">
                          <button className="delete-room-button" disabled={busy !== null} onClick={() => void banFromReport(report)}>Banla</button>
                          <button className="secondary-button" disabled={busy !== null} onClick={() => void dismissReport(report)}>İncelendi</button>
                        </div>
                      )}
                    </article>
                  ))}
                </section>

                <section className="admin-section">
                  <h2>Admin raporu oluştur</h2>
                  <form className="account-form" onSubmit={(event) => void submitReport(event)}>
                    <label>Hedef hesabın e-postası<input type="email" required value={reportEmail} onChange={(event) => setReportEmail(event.target.value)} /></label>
                    <label>Neden<input required minLength={5} maxLength={500} value={reportReason} onChange={(event) => setReportReason(event.target.value)} /></label>
                    <button className="secondary-button" disabled={busy !== null}>{busy === 'report' ? 'Kaydediliyor…' : 'Rapor oluştur'}</button>
                  </form>
                </section>

                <section className="admin-section">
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
                </section>

                <section className="admin-section">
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
                </section>
              </>
            )}
          </>
        )}
        {message && <p className="social-message">{message}</p>}
        {error && <p className="form-error">{error}</p>}
      </section>
    </main>
  )
}
