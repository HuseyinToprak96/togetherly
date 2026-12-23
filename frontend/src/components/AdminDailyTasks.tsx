import { useEffect, useState } from 'react'
import { getAdminDailyTaskProgress, getAdminDailyTasks, setAdminDailyTasks, setAdminDailyTasksStatus,
  type AdminDailyTaskProgress, type DailyTaskDefinition } from '../lib/api'

const taskTypes = [
  ['public-room', 'Public odada süre'], ['group-room', 'Herkese açık özel odada süre'],
  ['music-room', 'Şarkı Dinle odasında süre'], ['friend-call', 'Farklı arkadaşları ara'],
  ['friend-message', 'Farklı kişilerle mesajlaş'], ['taboo', 'Tabu oyna'],
  ['okey101', '101 oyna'], ['pair-okey101', 'İkili odada 101 eşleşmesi'],
  ['pisti', 'Pişti oyna'], ['memory-match', 'Eşini Bul oyna'], ['flag-game', 'Bayrakla oyuna katıl'],
  ['backgammon', 'Tavla oyna'], ['batak', 'Batak oyna'], ['draw-guess', 'Çiz & Tahmin Et oyna'],
  ['team-quiz', 'Takım Bilgi Yarışması oyna'], ['team-ludo', 'Takım Ludo oyna'],
  ['word-chain', 'Kelime Zinciri oyna'], ['element-parkour', 'İkili Element Parkuru oyna'],
] as const
const isDuration = (type: string) => type.endsWith('-room')
const matchRewardTypes = ['okey101', 'pair-okey101', 'flag-game']

export function AdminDailyTasks() {
  const [tasks, setTasks] = useState<DailyTaskDefinition[] | null>(null)
  const [nextAt, setNextAt] = useState<number | null>(null)
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [progress, setProgress] = useState<AdminDailyTaskProgress | null>(null)
  const [cursors, setCursors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let active = true
    getAdminDailyTasks().then((settings) => {
      if (active) { setTasks(settings.next); setNextAt(settings.nextAt); setEnabled(settings.enabled) }
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Görev ayarları alınamadı.')
    })
    return () => { active = false }
  }, [])
  const update = (index: number, patch: Partial<DailyTaskDefinition>) => {
    setSaved(false)
    setTasks((current) => current?.map((task, position) => position === index ? { ...task, ...patch } : task) ?? null)
  }
  const move = (index: number, direction: number) => {
    setSaved(false)
    setTasks((current) => {
      if (!current) return null
      const next = [...current]
      const target = index + direction
      if (target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }
  const save = async () => {
    if (!tasks) return
    if (tasks.length !== 10 || tasks.some((task) =>
      !Number.isInteger(task.target) || task.target < 1 || task.target > (isDuration(task.type) ? 86400 : 10000) ||
      isDuration(task.type) && (task.target < 60 || task.target % 60 !== 0) ||
      !Number.isInteger(task.rewardAmount) || task.rewardAmount < 1 || task.rewardAmount > 10000 ||
      task.reward === 'pair-match' && !matchRewardTypes.includes(task.type) ||
      task.type === 'friend-call' && (!Number.isInteger(task.callMinutes) || task.callMinutes < 1 || task.callMinutes > 1440))) {
      setError('Süre hedefi 1–1440 dakika; diğer hedefler ve ödüller 1–10000 arasında olmalı.')
      return
    }
    setBusy(true); setError(null); setSaved(false)
    try {
      const result = await setAdminDailyTasks(tasks)
      setTasks(result.next); setNextAt(result.nextAt); setSaved(true)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Görevler kaydedilemedi.') }
    finally { setBusy(false) }
  }
  const toggle = async () => {
    if (enabled === null) return
    setBusy(true); setError(null)
    try { setEnabled((await setAdminDailyTasksStatus(!enabled)).enabled) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Görev durumu değiştirilemedi.') }
    finally { setBusy(false) }
  }
  const loadProgress = async (before?: string, nextCursors = cursors) => {
    setBusy(true); setError(null)
    try { setProgress(await getAdminDailyTaskProgress(before)); setCursors(nextCursors) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'İlerlemeler alınamadı.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section admin-daily-tasks">
    <h2>Günlük görevler</h2>
    <p className="account-empty">On görevi ve ödüllerini sırayla belirle. Değişiklikler sonraki Türkiye saatiyle 12.00'de başlar; değiştirilmezse liste tekrarlanır.</p>
    <button className="secondary-button" type="button" disabled={busy || enabled === null} onClick={() => void toggle()}>
      {enabled ? 'Görevleri kapat' : 'Görevleri aç'}
    </button>
    {enabled === false && <p className="account-empty">Görevler kapalı; ilerleme ve ödül kazanımı durduruldu.</p>}
    {nextAt !== null && <p className="account-empty">Sonraki liste: {new Date(nextAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p role="status">Görevler sonraki yenilenme için kaydedildi.</p>}
    {!tasks ? <p className="account-empty">Görevler yükleniyor…</p> : <>
      <div className="admin-daily-task-list">{tasks.map((task, index) => <fieldset className="admin-daily-task" key={index}>
        <legend>{index + 1}. görev</legend>
        <label>Görev türü
          <select value={task.type} onChange={(event) => {
            const type = event.target.value
            update(index, { type, target: isDuration(type) ? 900 : 1, callMinutes: type === 'friend-call' ? 5 : 0,
              ...(task.reward === 'pair-match' && !matchRewardTypes.includes(type) ? { reward: 'voice' } : {}) })
          }}>
            {taskTypes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label>{isDuration(task.type) ? 'Hedef (dakika)' : 'Hedef sayı'}
          <input type="number" min="1" max={isDuration(task.type) ? '1440' : '10000'} step="1"
            value={isDuration(task.type) ? task.target / 60 : task.target}
            onChange={(event) => update(index, { target: Number(event.target.value) * (isDuration(task.type) ? 60 : 1) })} />
        </label>
        {task.type === 'friend-call' && <label>Her arama en az (dakika)
          <input type="number" min="1" max="1440" step="1" value={task.callMinutes}
            onChange={(event) => update(index, { callMinutes: Number(event.target.value) })} />
        </label>}
        <label>Ödül
          <select value={task.reward} onChange={(event) => update(index, { reward: event.target.value })}>
            <option value="friend">Arkadaş ekleme hakkı</option>
            <option value="extension">Süre uzatma hakkı</option>
            <option value="voice">Sese çıkma hakkı</option>
            <option value="pair-match" disabled={!matchRewardTypes.includes(task.type)}>Ücretsiz eşleştirme hakkı</option>
          </select>
        </label>
        <label>Ödül adedi
          <input type="number" min="1" max="10000" step="1" value={task.rewardAmount}
            onChange={(event) => update(index, { rewardAmount: Number(event.target.value) })} />
        </label>
        <div className="admin-daily-task-order">
          <button type="button" className="secondary-button" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`${index + 1}. görevi yukarı taşı`}>↑</button>
          <button type="button" className="secondary-button" disabled={index === tasks.length - 1} onClick={() => move(index, 1)} aria-label={`${index + 1}. görevi aşağı taşı`}>↓</button>
        </div>
      </fieldset>)}</div>
      <button className="primary-button" type="button" disabled={busy} onClick={() => void save()}>Sonraki günün görevlerini kaydet</button>
    </>}
    <h3>Kullanıcı ilerlemeleri</h3>
    <p className="account-empty">Bu dönemde görev etkinliği kaydedilen üyeler gösterilir.</p>
    <button className="secondary-button" type="button" disabled={busy} onClick={() => void loadProgress(undefined, [])}>İlerlemeleri yükle</button>
    {progress && <>
      {progress.users.length === 0 && <p className="account-empty">Bu sayfada etkinlik bulunamadı.</p>}
      {progress.users.map((user) => <article className="admin-item" key={user.accountId}>
        <div className="owned-room-info"><strong>{user.displayName}</strong>
          <small>{user.progress.completed}/10 görev tamamlandı · Aktif görev ilerlemesi: {user.progress.current}</small></div>
      </article>)}
      <div className="admin-daily-task-order">
        <button className="secondary-button" type="button" disabled={busy || cursors.length === 0} onClick={() => {
          const previous = cursors.slice(0, -1)
          void loadProgress(previous.at(-1), previous)
        }}>Önceki</button>
        <button className="secondary-button" type="button" disabled={busy || !progress.nextBefore} onClick={() => {
          if (progress.nextBefore) void loadProgress(progress.nextBefore, [...cursors, progress.nextBefore])
        }}>Sonraki</button>
      </div>
    </>}
  </section>
}
