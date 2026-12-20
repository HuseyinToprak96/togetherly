import { useCallback, useEffect, useMemo, useState } from 'react'
import { getAdminControlRoom, getAdminPublicRooms, getCurrentAccount, getModerationReports, getPublicRoomReportAlerts, setAdminPublicRoomClosed, type AdminPublicRoom, type ModerationReport, type PublicRoomReportSummary } from '../lib/api'
import { GAMES, type GameId } from '../lib/games'
import { useCall } from '../lib/useCall'
import { useRoom } from '../lib/useRoom'
import type { Member } from '../lib/types'
import { AdminGamePreview } from './AdminGamePreview'
import { requiresRoomAttention } from '../lib/roomReportAlerts'
import './AdminControlRoom.css'

type Props = {
  isPrimaryAdmin: boolean
  canViewReports: boolean
  onEnterRoom: (joinCode: string, returnToAdminRoomCode?: string, isAdminControlRoom?: boolean) => Promise<boolean>
}

function RemoteRoomMedia({ member, stream }: { member: Member; stream: MediaStream }) {
  const hasVideo = member.cam && stream.getVideoTracks().some((track) => track.readyState === 'live')
  return <article className="admin-room-monitor-participant">
    {hasVideo
      ? <video autoPlay playsInline controls ref={(element) => {
        if (element && element.srcObject !== stream) element.srcObject = stream
      }} />
      : <audio autoPlay controls ref={(element) => {
        if (element && element.srcObject !== stream) element.srcObject = stream
      }} />}
    <span>{member.displayName}</span>
  </article>
}

function AdminRoomMonitorConnection({ joinCode, displayName, onStop }: {
  joinCode: string
  displayName: string
  onStop: (error?: string) => void
}) {
  const liveRoom = useRoom(joinCode, displayName, true)
  const visibleMembers = useMemo(() => (liveRoom.room?.members ?? []).filter((member) =>
    !member.isHiddenFromListeners && !liveRoom.hiddenPeerConnectionIds.includes(member.connectionId)), [
    liveRoom.hiddenPeerConnectionIds,
    liveRoom.room?.members,
  ])
  const visiblePeerIds = useMemo(
    () => new Set(visibleMembers.map((member) => member.connectionId)),
    [visibleMembers],
  )
  const subscribeToRoomSignals = liveRoom.onSignal
  const onVisibleSignal = useCallback((handler: Parameters<typeof liveRoom.onSignal>[0]) =>
    subscribeToRoomSignals((from, payload) => {
      if (visiblePeerIds.has(from)) handler(from, payload)
    }), [subscribeToRoomSignals, visiblePeerIds])
  const call = useCall({
    me: liveRoom.room?.you,
    members: visibleMembers,
    signal: liveRoom.signal,
    onSignal: onVisibleSignal,
    setMedia: liveRoom.setMedia,
    allowCamera: false,
    allowMicrophone: false,
    signalingReady: liveRoom.status === 'online',
  })

  const stop = async () => {
    try {
      if (liveRoom.status === 'online') await liveRoom.leave()
      onStop()
    } catch (reason) {
      onStop(reason instanceof Error ? reason.message : 'Odadan ayrılma işlemi başarısız oldu.')
    }
  }

  return <section className="admin-room-monitor" aria-label="Public oda canlı izleme">
    <header>
      <strong>Görünür admin katılımı</strong>
      <button type="button" className="ghost-button" onClick={() => void stop()}>Dinlemeyi bitir</button>
    </header>
    {liveRoom.error && <p className="form-error" role="alert">{liveRoom.error}</p>}
    {liveRoom.status !== 'online'
      ? <p className="account-empty">{liveRoom.status === 'connecting' ? 'Odaya bağlanılıyor…' : 'Oda bağlantısı yeniden kuruluyor…'}</p>
      : <div className="admin-room-monitor-participants">
        {visibleMembers.map((member) => {
          const stream = call.streams[member.connectionId]
          const hasLiveMedia = stream?.getTracks().some((track) => track.readyState === 'live')
          return stream && hasLiveMedia && (member.mic || member.cam)
            ? <RemoteRoomMedia key={member.connectionId} member={member} stream={stream} />
            : <article className="admin-room-monitor-participant admin-room-monitor-listener" key={member.connectionId}>
              <span>{member.displayName}</span><small>{member.cam ? 'Kamera açık' : member.mic ? 'Mikrofon açık' : 'Dinleyici'}</small>
            </article>
        })}
      </div>}
    <p className="admin-room-monitor-notice">Mikrofonun ve kameran kapalı; odadaki katılımcılar seni admin olarak görür.</p>
  </section>
}

function AdminRoomMonitor({ joinCode, onStop }: { joinCode: string; onStop: (error?: string) => void }) {
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getCurrentAccount().then((account) => {
      if (active) setDisplayName(account.displayName)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Admin hesabı alınamadı.')
    })
    return () => { active = false }
  }, [])

  if (error) return <p className="form-error" role="alert">{error}</p>
  if (!displayName) return <p className="account-empty">Admin hesabı yükleniyor…</p>
  return <AdminRoomMonitorConnection joinCode={joinCode} displayName={displayName} onStop={onStop} />
}

export function AdminControlRoom({ isPrimaryAdmin, canViewReports, onEnterRoom }: Props) {
  const [rooms, setRooms] = useState<AdminPublicRoom[] | null>(null)
  const [adminRoom, setAdminRoom] = useState<AdminPublicRoom | null>(null)
  const [reports, setReports] = useState<ModerationReport[] | null>(null)
  const [roomAlerts, setRoomAlerts] = useState<PublicRoomReportSummary[] | null>(null)
  const [selectedRoom, setSelectedRoom] = useState<AdminPublicRoom | null>(null)
  const [loadingError, setLoadingError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [monitoringRoomId, setMonitoringRoomId] = useState<string | null>(null)
  const [previewGame, setPreviewGame] = useState<GameId | null>(null)

  useEffect(() => {
    let active = true
    let request = 0
    const refresh = async () => {
      const currentRequest = ++request
      try {
        const [roomData, reportData, alertData, adminRoomData] = await Promise.all([
          getAdminPublicRooms(),
          canViewReports ? getModerationReports() : Promise.resolve(null),
          canViewReports ? getPublicRoomReportAlerts() : Promise.resolve(null),
          getAdminControlRoom(),
        ])
        if (!active || currentRequest !== request) return
        setRooms(roomData)
        setReports(reportData)
        setRoomAlerts(alertData)
        setAdminRoom(adminRoomData)
        setLoadingError(null)
        setSelectedRoom((current) => current ? roomData.find((room) => room.id === current.id) ?? null : null)
      } catch (error) {
        if (active && currentRequest === request)
          setLoadingError(error instanceof Error ? error.message : 'Yönetim odası verileri alınamadı.')
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 15000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [canViewReports])

  const reportCounts = useMemo(() => {
    const counts = new Map<string, { accountId: string; displayName: string; count: number }>()
    for (const report of reports ?? []) {
      const entry = counts.get(report.targetAccountId)
      if (entry) entry.count += 1
      else counts.set(report.targetAccountId, {
        accountId: report.targetAccountId,
        displayName: report.targetDisplayName,
        count: 1,
      })
    }
    return [...counts.values()].sort((a, b) => b.count - a.count)
  }, [reports])

  const closeRoom = async (room: AdminPublicRoom) => {
    if (busy || room.isClosed) return
    if (!window.confirm(`${room.name} kapatılacak ve odadaki kullanıcılar çıkarılacak. Devam edilsin mi?`)) return
    setBusy(true)
    setActionError(null)
    try {
      await setAdminPublicRoomClosed(room.id, true)
      setRooms((current) => current?.map((item) => item.id === room.id
        ? { ...item, isClosed: true, memberCount: 0, occupiedSeats: 0 } : item) ?? null)
      setSelectedRoom((current) => current?.id === room.id
        ? { ...current, isClosed: true, memberCount: 0, occupiedSeats: 0 } : current)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Oda kapatılamadı.')
    } finally {
      setBusy(false)
    }
  }

  const enterRoom = async (room: AdminPublicRoom) => {
    if (busy || room.isClosed) return
    setBusy(true)
    setActionError(null)
    try {
      if (await onEnterRoom(room.joinCode, adminRoom?.joinCode)) setSelectedRoom(null)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Odaya katılınamadı.')
    } finally {
      setBusy(false)
    }
  }

  const startMonitoring = (room: AdminPublicRoom) => {
    if (busy || room.isClosed) return
    setActionError(null)
    setMonitoringRoomId(room.id)
  }

  const closeSelectedRoom = () => {
    setMonitoringRoomId(null)
    setSelectedRoom(null)
  }

  const roomReports = reports?.filter((report) => report.roomId === selectedRoom?.id) ?? []
  const selectedAlert = roomAlerts?.find((alert) => alert.roomId === selectedRoom?.id)
  const roomReportCounts = new Map<string, { name: string; count: number }>()
  for (const report of roomReports) {
    const entry = roomReportCounts.get(report.targetAccountId)
    if (entry) entry.count += 1
    else roomReportCounts.set(report.targetAccountId, { name: report.targetDisplayName, count: 1 })
  }

  return (
    <section className="admin-control-room" aria-labelledby="admin-control-room-title">
      <header className="admin-control-room-heading">
        <div>
          <p className="admin-control-room-eyebrow">ADMIN ONLY · {isPrimaryAdmin ? 'ASİL ADMIN' : 'YÖNETİCİ'}</p>
          <h2 id="admin-control-room-title">Public oda yönetimi</h2>
          <p>Public odaların canlı özeti, rapor yoğunluğu ve oyun arayüzü önizlemeleri.</p>
        </div>
        <button type="button" className="primary-button" disabled={!adminRoom}
          onClick={() => adminRoom && void onEnterRoom(adminRoom.joinCode, undefined, true)}>
          Yönetim odasına gir
        </button>
        <span className="admin-control-room-lock" aria-label="Yalnızca adminler görebilir">🔒 Admin erişimi</span>
      </header>

      <div className="admin-control-room-stats">
        <article><span>Açık public oda</span><strong>{rooms?.filter((room) => !room.isClosed).length ?? '—'}</strong></article>
        <article><span>Odada bulunan kişi</span><strong>{rooms?.reduce((total, room) => total + room.memberCount, 0) ?? '—'}</strong></article>
        {canViewReports && <article><span>Raporlanan hesap</span><strong>{reportCounts.length || (reports ? 0 : '—')}</strong></article>}
        {canViewReports && <article><span>Toplam rapor</span><strong>{reports?.length ?? '—'}</strong></article>}
      </div>

      <section className="admin-control-room-games" aria-labelledby="admin-control-games-title">
        <div className="admin-control-room-subheading">
          <div><h3 id="admin-control-games-title">Oyun önizlemeleri</h3><p>Örnek veriler · canlı oyun değildir</p></div>
        </div>
        <div className="admin-control-room-game-grid">
          {GAMES.map((game) => (
            <button type="button" className="admin-control-room-game" key={game.id}
              onClick={() => setPreviewGame(game.id)}>
              <span className="admin-control-room-game-icon" aria-hidden="true">{game.icon}</span>
              <div><strong>{game.name}</strong><small>{game.description}</small></div>
              <b aria-hidden="true">›</b>
            </button>
          ))}
        </div>
      </section>
      {previewGame && <section className="admin-game-preview" aria-label="Örnek oyun önizlemesi">
        <header><p>Örnek verilerle salt okunur önizleme. Canlı oyun değildir.</p>
          <button type="button" className="ghost-button" onClick={() => setPreviewGame(null)}>Önizlemeyi kapat</button>
        </header>
        <div className="admin-game-preview-content" inert><AdminGamePreview game={previewGame} /></div>
      </section>}

      <section className="admin-control-room-live" aria-labelledby="admin-control-live-title">
        <div className="admin-control-room-subheading">
          <div><h3 id="admin-control-live-title">Public odalar</h3><p>Bir odayı seçerek raporları ve moderasyon seçeneklerini aç.</p></div>
        </div>
        {loadingError && <p className="form-error" role="alert">{loadingError}</p>}
        {!rooms ? <p className="account-empty">Oda verileri yükleniyor…</p> : rooms.length === 0
          ? <p className="account-empty">Public oda bulunamadı.</p>
          : <div className="admin-control-room-list">
            {[...rooms].sort((a, b) => Number(a.isClosed) - Number(b.isClosed) ||
              b.memberCount - a.memberCount || a.name.localeCompare(b.name, 'tr')).map((room) => (
              <button type="button" className="admin-control-room-row" key={room.id} onClick={() => {
                setSelectedRoom(room)
                setActionError(null)
              }}>
                <span className={`admin-control-room-status${room.isClosed ? ' closed' : ''}`} aria-hidden="true" />
                <span className="admin-control-room-row-copy">
                  <strong>{room.name}</strong>
                  <small>{room.category || 'Topluluk'} · {room.activeGame || (room.canUseYouTube ? 'YouTube' : 'Sohbet')}</small>
                </span>
                <span className="admin-control-room-row-meta">
                  <strong>{room.memberCount}</strong><small>kişi</small>
                </span>
                {canViewReports && <span className="admin-control-room-report-count">
                  {roomAlerts?.find((alert) => alert.roomId === room.id &&
                    alert.targets.some((target) => requiresRoomAttention(target.reporterCount, alert.participantCount)))
                    ? '⚠ Müdahale değerlendirilmeli'
                    : reports ? `${reports.filter((report) => report.roomId === room.id).length} rapor` : 'Raporlar…'}
                </span>}
                <span aria-hidden="true">›</span>
              </button>
            ))}
          </div>}
        {reports && reportCounts.length > 0 && <div className="admin-control-room-reports">
          <h4>En çok raporlanan hesaplar</h4>
          {reportCounts.slice(0, 5).map((entry) => <div className="admin-control-room-report-person" key={entry.accountId}>
            <span>{entry.displayName}</span><strong>{entry.count} rapor</strong>
          </div>)}
        </div>}
      </section>

      {selectedRoom && <div className="admin-control-room-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) closeSelectedRoom()
      }}>
        <section className={`admin-control-room-dialog${monitoringRoomId === selectedRoom.id ? ' monitoring' : ''}`} role="dialog" aria-modal="true"
          aria-labelledby="admin-control-room-dialog-title">
          <header>
            <div><p className="admin-control-room-eyebrow">PUBLIC ODA · {selectedRoom.isClosed ? 'KAPALI' : 'AÇIK'}</p>
              <h3 id="admin-control-room-dialog-title">{selectedRoom.name}</h3></div>
            <button type="button" className="ghost-button" aria-label="Pencereyi kapat"
              onClick={closeSelectedRoom} disabled={busy}>×</button>
          </header>
          {actionError && <p className="form-error" role="alert">{actionError}</p>}
          <div className="admin-control-room-dialog-stats">
            <span><strong>{selectedRoom.memberCount}</strong> odada</span>
            <span><strong>{selectedRoom.occupiedSeats}/{selectedRoom.seatCount}</strong> koltuk</span>
            {canViewReports && <span><strong>{roomReports.length}</strong> bu odadan rapor</span>}
          </div>
          <p className="admin-control-room-dialog-activity">
            {selectedRoom.category || 'Topluluk'} · {selectedRoom.activeGame || (selectedRoom.canUseYouTube ? 'YouTube açık' : 'Sohbet odası')}
          </p>
          {monitoringRoomId === selectedRoom.id
            ? <AdminRoomMonitor joinCode={selectedRoom.joinCode} onStop={(error) => {
              if (error) setActionError(error)
              setMonitoringRoomId(null)
            }} />
            : <p className="admin-control-room-visible-note">Dinlemeye başladığında admin hesabın odada görünür. Gizli dinleme yapılmaz; başka bir cihazdaki oda oturumun sonlandırılır.</p>}
          {canViewReports && <div className="admin-control-room-dialog-reports">
            <h4>Mevcut katılımcıların açık raporları</h4>
            {selectedAlert && selectedAlert.targets.map((target) => (
              <div className="admin-control-room-report-person" key={target.accountId}>
                <span>{target.displayName}</span>
                <strong>{target.reporterCount}/{selectedAlert.participantCount} kişi
                  {requiresRoomAttention(target.reporterCount, selectedAlert.participantCount)
                    ? ' · ⚠ Müdahale değerlendirilmeli' : ''}</strong>
              </div>
            ))}
            <p className="account-empty">Aynı kişinin tekrarları bir kez sayılır; uyarı otomatik ceza uygulamaz.</p>
            <h4>Odayla ilişkili rapor geçmişi</h4>
            {roomReportCounts.size === 0 ? <p className="account-empty">Bu odayla ilişkili rapor yok.</p>
              : [...roomReportCounts.entries()].sort((a, b) => b[1].count - a[1].count).map(([accountId, entry]) => (
                <div className="admin-control-room-report-person" key={accountId}>
                  <span>{entry.name}</span><strong>{entry.count} rapor</strong>
                </div>
              ))}
          </div>}
          <footer>
            <button type="button" className="secondary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => void closeRoom(selectedRoom)}>{busy ? 'İşleniyor…' : 'Odayı kapat'}</button>
            {monitoringRoomId !== selectedRoom.id && <button type="button" className="primary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => startMonitoring(selectedRoom)}>Dinle ve görüntüle</button>}
            {monitoringRoomId !== selectedRoom.id && <button type="button" className="secondary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => void enterRoom(selectedRoom)}>{busy ? 'İşleniyor…' : 'Bu odaya geç'}</button>}
          </footer>
        </section>
      </div>}
    </section>
  )
}
