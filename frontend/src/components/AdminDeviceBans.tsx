import { useState } from 'react'
import { createDeviceBan, getDeviceBans, getMemberLastDevice, removeDeviceAccountBan, removeDeviceBan, type AdminMember, type DeviceBanList } from '../lib/api'

export function AdminDeviceBans({ target, onClose }: { target: AdminMember | null; onClose: () => void }) {
  const [list, setList] = useState<DeviceBanList | null>(null)
  const [last, setLast] = useState<{ sessionId: string; createdAt: number } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(null); setMessage(null)
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  const refresh = async () => setList(await getDeviceBans())
  return <section id="admin-device-bans" className="admin-chart">
    <h3>Cihaz ban yönetimi</h3>
    <p className="account-empty">Bu engel uygulama veya tarayıcı kurulumuna bağlıdır; veriler silinirse veya başka tarayıcı kullanılırsa aşılabilir. Asıl hedefin banı kaldırıldığında cihazın banı da kalkar; cihaz nedeniyle banlanan başka bir hesabın banı kaldırılınca cihaz banı kalır.</p>
    <button className="secondary-button" disabled={busy} onClick={() => void run(refresh)}>Banları göster / yenile</button>
    {target && <div className="account-form">
      <h4>{target.displayName} · Cihaz banı</h4>
      <button className="secondary-button" disabled={busy} onClick={() => void run(async () => {
        const result = await getMemberLastDevice(target.id); setLast(result.session); setLoaded(true)
      })}>Son giriş cihazını getir</button>
      {loaded && (last ? <p>Son giriş: {new Date(last.createdAt).toLocaleString('tr-TR')}</p>
        : <p>Son giriş cihazı bulunamadı. Kullanıcının güncel sürümle giriş yapması gerekir.</p>)}
      <label>Ban nedeni <textarea value={reason} minLength={5} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
      <button className="delete-room-button" disabled={busy || !last || reason.trim().length < 5} onClick={() => {
        if (!last || !window.confirm('Son giriş cihazı ve bu cihazı kullanan hesaplar engellenecek. Devam edilsin mi?')) return
        void run(async () => { await createDeviceBan(target.id, last.sessionId, reason.trim()); setMessage('Cihaz ve ilgili hesaplar engellendi.'); setLast(null); setLoaded(false); setReason(''); await refresh() })
      }}>Cihaz banı uygula</button>
      <button className="secondary-button" disabled={busy} onClick={onClose}>Vazgeç</button>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {list && <>
      <h4>Cihaz banları</h4>
      {list.devices.length === 0 ? <p>Cihaz banı yok.</p> : <ul>{list.devices.map((ban) => <li key={ban.deviceHash}>
        Hedef: {ban.targetAccountId} · {ban.reason}
        <button className="secondary-button" disabled={busy} onClick={() => void run(async () => { await removeDeviceBan(ban.deviceHash); await refresh() })}>Cihaz banını kaldır</button>
      </li>)}</ul>}
      <h4>Cihaz kaynaklı hesap banları</h4>
      {list.accounts.length === 0 ? <p>Hesap banı yok.</p> : <ul>{list.accounts.map((ban) => <li key={ban.accountId}>
        {ban.accountId} · {ban.fromBannedDevice ? 'Banlı cihaz' : 'Asıl hedef'} · {ban.reason}
        <button className="secondary-button" disabled={busy} onClick={() => void run(async () => { await removeDeviceAccountBan(ban.accountId); await refresh() })}>{ban.fromBannedDevice ? 'Hesap banını kaldır' : 'Hesap ve cihaz banını kaldır'}</button>
      </li>)}</ul>}
    </>}
  </section>
}
