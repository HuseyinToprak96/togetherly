import { useState } from 'react'
import { createIpBan, getIpBans, getMemberIpAddresses, removeIpAccountBan, removeIpBan, type AdminMember, type IpBanList } from '../lib/api'

export function AdminIpBans({ target, onClose }: { target: AdminMember | null; onClose: () => void }) {
  const [list, setList] = useState<IpBanList | null>(null)
  const [addresses, setAddresses] = useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [reason, setReason] = useState('')
  const [loadedTarget, setLoadedTarget] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(null); setMessage(null)
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  const loadList = async () => setList(await getIpBans())
  const loadAddresses = () => run(async () => {
    if (!target) return
    const values = await getMemberIpAddresses(target.id)
    setAddresses(values); setSelected(values.length === 1 ? values[0] : ''); setLoadedTarget(target.id)
  })
  return <section id="admin-ip-bans" className="admin-chart">
    <h3>IP ban yönetimi</h3>
    <p className="account-empty">Aynı ağı kullanan diğer kişiler de etkilenebilir. IP banını kaldırmak hesap banlarını kaldırmaz.</p>
    <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(loadList)}>Banları göster / yenile</button>
    {target && <div className="account-form">
      <h4>{target.displayName} · IP ban</h4>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void loadAddresses()}>Bağlı olduğu IP adreslerini getir</button>
      {loadedTarget === target.id && (addresses.length === 0
        ? <p>Bu hesap şu anda bağlı değil.</p>
        : <label>IP adresi
          <select value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="">Seç</option>{addresses.map((address) => <option key={address} value={address}>{address}</option>)}
          </select>
        </label>)}
      <label>Ban nedeni <textarea value={reason} minLength={5} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" className="delete-room-button" disabled={busy || loadedTarget !== target.id || !selected || reason.trim().length < 5}
        onClick={() => {
          if (!window.confirm('Bu IP adresindeki tüm hesaplar ve aynı ağı kullanan kişiler engellenecek. Devam edilsin mi?')) return
          void run(async () => { await createIpBan(target.id, selected, reason.trim()); setMessage('IP ve ilgili hesaplar engellendi.'); setReason(''); setSelected(''); setLoadedTarget(null); await loadList() })
        }}>IP ban uygula</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Vazgeç</button>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {list && <>
      <h4>IP banları</h4>
      {list.ips.length === 0 ? <p>IP banı yok.</p> : <ul>{list.ips.map((ban) => <li key={ban.address}>
        <strong>{ban.address}</strong> · {ban.reason} · Hedef: {ban.targetAccountId}
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(async () => { await removeIpBan(ban.address); await loadList() })}>IP banını kaldır</button>
      </li>)}</ul>}
      <h4>IP kaynaklı hesap banları</h4>
      {list.accounts.length === 0 ? <p>Hesap banı yok.</p> : <ul>{list.accounts.map((ban) => <li key={ban.accountId}>
        <strong>{ban.accountId}</strong> · {ban.address} · {ban.fromBannedIp ? 'Banlı ağdan giriş / aynı ağ' : 'Asıl hedef'} · {ban.reason}
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(async () => { await removeIpAccountBan(ban.accountId); await loadList() })}>Hesap banını kaldır</button>
      </li>)}</ul>}
    </>}
  </section>
}
