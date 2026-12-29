import { useCallback, useEffect, useMemo, useState } from 'react'
import { getActivityAudit, getAdminControlRoom, getAdminPrivateRooms, getAdminPublicRooms, getCurrentAccount, getModerationReports, getPublicRoomReportAlerts, setAdminPrivateRoomTestGames, setAdminPublicRoomClosed, type ActivityAuditEntry, type AdminPublicRoom, type ModerationReport, type PublicRoomReportSummary } from '../lib/api'
import { GAMES, type GameId } from '../lib/games'
import { Avatar } from '../lib/Avatar'
import { publicRoomTheme } from '../lib/publicRoomThemes'
import { useCall } from '../lib/useCall'
import { useRoom } from '../lib/useRoom'
import type { Member } from '../lib/types'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'
import { RoomMembersCarousel } from './RoomMembersCarousel'
import { AdminGamePreview } from './AdminGamePreview'
import { requiresRoomAttention } from '../lib/roomReportAlerts'
import './AdminControlRoom.css'

type Props = {
  isPrimaryAdmin: boolean
  canViewReports: boolean
  controlRoomCode?: string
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

function PublicRoomVoicePreview({ room }: { room: AdminPublicRoom }) {
  const voiceMembers = room.voiceMembers ?? []
  return <div className="room-voice-preview">
    <RoomCardCounts voiceCount={room.voiceCount ?? 0} voiceCapacity={room.voiceCapacity}
      listenerCount={room.listenerCount ?? 0} cameraCount={room.cameraCount}
      activity={room.activity ? <RoomActivityBadge activity={room.activity} /> : null} />
    {room.currentTrackTitle && <div className="room-now-playing" title={room.currentTrackTitle}
      aria-label={`Şimdi çalıyor: ${room.currentTrackTitle}`}>
      <span className="room-now-playing-label" aria-hidden="true">Şimdi çalıyor</span>
      <span className="room-now-playing-window" aria-hidden="true">
        <span className="room-now-playing-track"><span>{room.currentTrackTitle}</span><span>{room.currentTrackTitle}</span></span>
      </span>
    </div>}
    {room.voiceCapacity != null && room.voiceCapacity > 0 ? <RoomMembersCarousel members={voiceMembers} capacity={room.voiceCapacity} />
      : voiceMembers.length > 0 && <div className="room-voice-members" role="region" tabIndex={0} aria-label="Sesteki kişiler">
      {voiceMembers.map((member, index) => <span className="room-voice-member" key={`${member.displayName}-${index}`}>
        <Avatar avatarId={member.avatarId} name={member.displayName} /><span>{member.displayName}</span>
      </span>)}
    </div>}
  </div>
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
    {liveRoom.room?.chat && <section className="admin-room-monitor-chat" aria-label="Yöneticiye özel oda sohbet geçmişi">
      <h4>Oda sohbeti · yönetici görünümü</h4>
      {liveRoom.room.chat.length === 0 ? <p className="account-empty">Bu odada henüz mesaj yok.</p>
        : <ol>{liveRoom.room.chat.map((message) => <li key={message.id} className={message.isDeleted ? 'deleted' : ''}>
          <time dateTime={new Date(message.sentAt).toISOString()}>{new Date(message.sentAt).toLocaleTimeString('tr-TR')}</time>
          <span><strong>{message.displayName}</strong><small>{message.isDeleted ? `Silinmiş mesaj: ${message.text}` : message.text}</small></span>
        </li>)}</ol>}
    </section>}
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

export function AdminControlRoom({ isPrimaryAdmin, canViewReports, onEnterRoom, controlRoomCode }: Props) {
  const [rooms, setRooms] = useState<AdminPublicRoom[] | null>(null)
  const [privateRooms, setPrivateRooms] = useState<AdminPublicRoom[] | null>(null)
  const [adminRoom, setAdminRoom] = useState<AdminPublicRoom | null>(null)
  const [reports, setReports] = useState<ModerationReport[] | null>(null)
  const [roomAlerts, setRoomAlerts] = useState<PublicRoomReportSummary[] | null>(null)
  const [selectedRoom, setSelectedRoom] = useState<AdminPublicRoom | null>(null)
  const [loadingError, setLoadingError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [monitoringRoomId, setMonitoringRoomId] = useState<string | null>(null)
  const [previewGame, setPreviewGame] = useState<GameId | null>(null)
  const [activityDate, setActivityDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [activityDateBounds] = useState(() => ({
    today: new Date().toISOString().slice(0, 10),
    oldest: new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10),
  }))
  const [activityEntries, setActivityEntries] = useState<{
    roomId: string; date: string; entries: ActivityAuditEntry[]; nextCursor: string | null; writeFailures: number
  } | null>(null)
  const [activityError, setActivityError] = useState<{ roomId: string; date: string; message: string } | null>(null)
  const [activityLoadingMore, setActivityLoadingMore] = useState(false)
  const selectedRoomId = selectedRoom?.id

  useEffect(() => {
    let active = true
    let request = 0
    const refresh = async () => {
      const currentRequest = ++request
      const [roomResult, privateRoomResult, reportResult, alertResult, adminRoomResult] = await Promise.allSettled([
        getAdminPublicRooms(),
        isPrimaryAdmin ? getAdminPrivateRooms() : Promise.resolve([]),
        canViewReports ? getModerationReports() : Promise.resolve(null),
        canViewReports ? getPublicRoomReportAlerts() : Promise.resolve(null),
        controlRoomCode ? Promise.resolve(null) : getAdminControlRoom(),
      ])
      if (!active || currentRequest !== request) return
      const errors: string[] = []
      const failure = (label: string, reason: unknown) =>
        errors.push(`${label}: ${reason instanceof Error ? reason.message : 'Veriler alınamadı.'}`)
      if (roomResult.status === 'fulfilled') {
        setRooms(roomResult.value)
      } else {
        failure('Public odalar', roomResult.reason)
      }
      if (privateRoomResult.status === 'fulfilled') setPrivateRooms(privateRoomResult.value)
      else failure('Özel odalar', privateRoomResult.reason)
      if (roomResult.status === 'fulfilled' && privateRoomResult.status === 'fulfilled') {
        setSelectedRoom((current) => current
          ? [...roomResult.value, ...privateRoomResult.value].find((room) => room.id === current.id) ?? null
          : null)
      }
      if (reportResult.status === 'fulfilled') setReports(reportResult.value)
      else failure('Raporlar', reportResult.reason)
      if (alertResult.status === 'fulfilled') setRoomAlerts(alertResult.value)
      else failure('Rapor uyarıları', alertResult.reason)
      if (adminRoomResult.status === 'fulfilled') setAdminRoom(adminRoomResult.value)
      else failure('Yönetim odası', adminRoomResult.reason)
      setLoadingError(errors.length ? errors.join(' ') : null)
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 15000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [canViewReports, controlRoomCode, isPrimaryAdmin])

  useEffect(() => {
    if (!selectedRoomId || selectedRoom?.isPublic === false) return
    let active = true
    const refresh = async () => {
      try {
        const page = await getActivityAudit(activityDate, '', selectedRoomId, false)
        if (active) {
          setActivityEntries((current) => {
            const sameQuery = current?.roomId === selectedRoomId && current.date === activityDate
            const latestIds = new Set(page.entries.map((entry) => entry.id))
            const olderEntries = sameQuery ? current.entries.filter((entry) => !latestIds.has(entry.id)) : []
            return {
              roomId: selectedRoomId,
              date: activityDate,
              entries: [...page.entries, ...olderEntries],
              nextCursor: sameQuery ? current.nextCursor : page.nextCursor,
              writeFailures: page.writeFailures,
            }
          })
          setActivityError(null)
        }
      } catch (error) {
        if (active) {
          setActivityError({ roomId: selectedRoomId, date: activityDate,
            message: error instanceof Error ? error.message : 'Oda işlem günlüğü alınamadı.' })
        }
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [selectedRoomId, selectedRoom?.isPublic, activityDate])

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

  const setRoomTestGames = async (room: AdminPublicRoom, game: GameId, enabled: boolean) => {
    if (busy || room.isClosed) return
    const testGameIds = new Set(room.testGameIds ?? [])
    if (enabled) testGameIds.add(game)
    else testGameIds.delete(game)
    const nextTestGameIds = [...testGameIds]
    setBusy(true)
    setActionError(null)
    try {
      await setAdminPrivateRoomTestGames(room.id, nextTestGameIds)
      setPrivateRooms((current) => current?.map((item) => item.id === room.id
        ? { ...item, testGameIds: nextTestGameIds } : item) ?? null)
      setSelectedRoom((current) => current?.id === room.id
        ? { ...current, testGameIds: nextTestGameIds } : current)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Oda oyun listesi güncellenemedi.')
    } finally {
      setBusy(false)
    }
  }

  const enterRoom = async (room: AdminPublicRoom) => {
    if (busy || room.isClosed) return
    setBusy(true)
    setActionError(null)
    try {
      if (await onEnterRoom(room.joinCode, controlRoomCode ?? adminRoom?.joinCode)) setSelectedRoom(null)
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
  const currentActivityEntries = selectedRoom && activityEntries?.roomId === selectedRoom.id && activityEntries.date === activityDate
    ? activityEntries : null
  const currentActivityError = selectedRoom && activityError?.roomId === selectedRoom.id && activityError.date === activityDate
    ? activityError.message : null
  const loadOlderActivity = async () => {
    if (!selectedRoom || !currentActivityEntries?.nextCursor || activityLoadingMore) return
    setActivityLoadingMore(true)
    try {
      const page = await getActivityAudit(activityDate, '', selectedRoom.id, false, currentActivityEntries.nextCursor)
      setActivityEntries((current) => {
        if (!current || current.roomId !== selectedRoom.id || current.date !== activityDate) return current
        const existingIds = new Set(current.entries.map((entry) => entry.id))
        return {
          ...current,
          entries: [...current.entries, ...page.entries.filter((entry) => !existingIds.has(entry.id))],
          nextCursor: page.nextCursor,
          writeFailures: page.writeFailures,
        }
      })
    } catch (error) {
      setActivityError({ roomId: selectedRoom.id, date: activityDate,
        message: error instanceof Error ? error.message : 'Eski oda işlemleri alınamadı.' })
    } finally {
      setActivityLoadingMore(false)
    }
  }

  return (
    <section className="admin-control-room" aria-labelledby="admin-control-room-title">
      <header className="admin-control-room-heading">
        <div>
          <p className="admin-control-room-eyebrow">ADMIN ONLY · {isPrimaryAdmin ? 'ASİL ADMIN' : 'YÖNETİCİ'}</p>
          <h2 id="admin-control-room-title">Public oda yönetimi</h2>
          <p>Public odaların canlı özeti, rapor yoğunluğu ve oyun arayüzü önizlemeleri.</p>
        </div>
        {!controlRoomCode && <button type="button" className="primary-button" disabled={!adminRoom}
          onClick={() => adminRoom && void onEnterRoom(adminRoom.joinCode, undefined, true)}>
          Yönetim odasına gir
        </button>}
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
        <header><p>Etkileşimli yerel simülasyon · canlı odaya ve gerçek kullanıcılara bağlı değildir.</p>
          <button type="button" className="ghost-button" onClick={() => setPreviewGame(null)}>Önizlemeyi kapat</button>
        </header>
        <div className="admin-game-preview-content"><AdminGamePreview key={previewGame} game={previewGame} /></div>
      </section>}

      <section className="admin-control-room-live" aria-labelledby="admin-control-live-title">
        <div className="admin-control-room-subheading">
          <div><h3 id="admin-control-live-title">Public odalar</h3><p>Kullanıcıların gördüğü kartı, katılımcıları, raporları ve oda hareketlerini incele.</p></div>
        </div>
        {loadingError && <p className="form-error" role="alert">{loadingError}</p>}
        {!rooms ? <p className="account-empty">{loadingError ? 'Oda verileri alınamadı.' : 'Oda verileri yükleniyor…'}</p> : rooms.length === 0
          ? <p className="account-empty">Public oda bulunamadı.</p>
          : <>
          <div className="admin-control-room-card-grid" aria-label="Kullanıcıların gördüğü public oda kartları">
            {[...rooms].filter((room) => !room.isClosed).sort((a, b) => b.memberCount - a.memberCount || a.name.localeCompare(b.name, 'tr')).map((room) => {
              const theme = publicRoomTheme(room.category, room.id)
              const reportAlert = roomAlerts?.find((alert) => alert.roomId === room.id &&
                alert.targets.some((target) => requiresRoomAttention(target.reporterCount, alert.participantCount)))
              return <button type="button" className={`public-room admin-control-room-card ${theme?.className ?? 'topic-default'}`}
                key={room.id} onClick={() => { setSelectedRoom(room); setActionError(null) }}>
                <span className="public-room-icon" aria-hidden="true">{theme?.icon ?? '☻'}</span>
                <span className="public-room-info">
                  <small className="public-room-category">{room.category || 'Topluluk'}</small>
                  <strong>{room.name}</strong>
                  <PublicRoomVoicePreview room={room} />
                  {reportAlert && <span className="admin-control-room-card-meta">⚠ Rapor yoğunluğu yüksek</span>}
                </span>
              </button>
            })}
          </div>
          <div className="admin-control-room-list">
            {[...rooms].sort((a, b) => Number(a.isClosed) - Number(b.isClosed) ||
              b.memberCount - a.memberCount || a.name.localeCompare(b.name, 'tr')).map((room) => (
              <button type="button" className="admin-control-room-row" key={room.id} onClick={() => {
                setSelectedRoom(room)
                setActionError(null)
              }}>
                <span className={`admin-control-room-status${room.isClosed ? ' closed' : ''}`} aria-hidden="true" />
                <span className="admin-control-room-row-copy">
                  <strong>{room.name}</strong>
                  <small>{room.ownerAccountId ? 'Kullanıcı odası' : 'Platform odası'} · {room.category || 'Topluluk'} · {room.activeGame || (room.canUseYouTube ? 'YouTube' : 'Sohbet')}</small>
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
          </div>
          </>}
        {reports && reportCounts.length > 0 && <div className="admin-control-room-reports">
          <h4>En çok raporlanan hesaplar</h4>
          {reportCounts.slice(0, 5).map((entry) => <div className="admin-control-room-report-person" key={entry.accountId}>
            <span>{entry.displayName}</span><strong>{entry.count} rapor</strong>
          </div>)}
        </div>}
      </section>

      {isPrimaryAdmin && <section className="admin-control-room-live" aria-labelledby="admin-private-rooms-title">
        <div className="admin-control-room-subheading">
          <div><h3 id="admin-private-rooms-title">Açık özel odalar</h3>
            <p>Yalnızca asil admin görür. Açık özel grup ve ikili odalara oda oyun listesi için test oyunu ekleyebilirsin.</p></div>
        </div>
        {!privateRooms ? <p className="account-empty">Özel oda listesi yükleniyor…</p>
          : privateRooms.length === 0 ? <p className="account-empty">Şu anda açık özel oda yok.</p>
            : <div className="admin-control-room-list">
              {privateRooms.map((room) => <button type="button" className="admin-control-room-row" key={room.id}
                onClick={() => { setSelectedRoom(room); setActionError(null) }}>
                <span className="admin-control-room-status" aria-hidden="true" />
                <span className="admin-control-room-row-copy">
                  <strong>{room.name}</strong>
                  <small>{room.isOneToOne ? 'İkili özel oda' : 'Özel grup odası'} · {room.activeGame || 'Sohbet'}</small>
                </span>
                <span className="admin-control-room-row-meta"><strong>{room.memberCount}</strong><small>kişi</small></span>
                <span aria-hidden="true">›</span>
              </button>)}
            </div>}
      </section>}

      {selectedRoom && <div className="admin-control-room-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) closeSelectedRoom()
      }}>
        <section className={`admin-control-room-dialog${monitoringRoomId === selectedRoom.id ? ' monitoring' : ''}`} role="dialog" aria-modal="true"
          aria-labelledby="admin-control-room-dialog-title">
          <header>
            <div><p className="admin-control-room-eyebrow">{selectedRoom.isPublic === false
              ? `ÖZEL ODA · ${selectedRoom.isOneToOne ? 'İKİLİ' : 'GRUP'}`
              : 'PUBLIC ODA'} · {selectedRoom.isClosed ? 'KAPALI' : 'AÇIK'}</p>
              <h3 id="admin-control-room-dialog-title">{selectedRoom.name}</h3></div>
            <button type="button" className="ghost-button" aria-label="Pencereyi kapat"
              onClick={closeSelectedRoom} disabled={busy}>×</button>
          </header>
          {actionError && <p className="form-error" role="alert">{actionError}</p>}
          <div className="admin-control-room-dialog-stats">
            <span><strong>{selectedRoom.memberCount}</strong> odada</span>
            <span><strong>{selectedRoom.occupiedSeats}/{selectedRoom.seatCount}</strong> koltuk</span>
            {canViewReports && selectedRoom.isPublic !== false && <span><strong>{roomReports.length}</strong> bu odadan rapor</span>}
          </div>
          <p className="admin-control-room-dialog-activity">
            {selectedRoom.category || 'Topluluk'} · {selectedRoom.activeGame || (selectedRoom.canUseYouTube ? 'YouTube açık' : 'Sohbet odası')}
          </p>
          <section className="admin-control-room-game-control" aria-label="Oda oyun listesi">
            <div>
              <h4>Oda oyun listesi</h4>
              <p>Seçilen oyunlar bu odanın Oyunlar menüsüne eklenir; mevcut oyunu başlatmaz veya global ayarı değiştirmez.</p>
            </div>
            <div className="admin-control-room-test-games">
              {GAMES.filter((game) => selectedRoom.isOneToOne || game.id !== 'element-parkour').map((game) => {
                const isTestGame = selectedRoom.testGameIds?.includes(game.id) ?? false
                return <label key={game.id}>
                  <input type="checkbox" checked={isTestGame} disabled={busy || selectedRoom.isClosed}
                    onChange={(event) => void setRoomTestGames(selectedRoom, game.id, event.target.checked)} />
                  <span><strong>{game.name}</strong><small>{isTestGame ? 'Bu odanın listesine eklendi' : 'Bu odaya ekle'}</small></span>
                </label>
              })}
            </div>
          </section>
          <section className="admin-control-room-dialog-participants" aria-label="Oda katılımcıları">
            <h4>Katılımcılar · {selectedRoom.participants?.length ?? 0}</h4>
            {(selectedRoom.participants ?? []).length === 0 ? <p className="account-empty">Şu anda odada görünen katılımcı yok.</p>
              : <div>{selectedRoom.participants?.map((member, index) => <article key={`${member.displayName}-${index}`}>
                <Avatar avatarId={member.avatarId} name={member.displayName} className="admin-control-room-card-avatar" />
                <span><strong>{member.displayName}</strong><small>{member.isInVoice ? 'Konuşma koltuğunda' : member.seatIndex != null ? 'Koltukta' : 'Dinleyici'}
                  {member.mic ? ' · Mikrofon açık' : ''}{member.cam ? ' · Kamera açık' : ''}</small></span>
              </article>)}</div>}
          </section>
          {selectedRoom.isPublic !== false && <section className="admin-control-room-room-timeline" aria-label="Oda işlem zaman çizelgesi">
            <div className="admin-control-room-subheading">
              <div><h4>Odadaki işlemler</h4><p>SignalR oda aksiyonları · sohbet içeriği kaydedilmez · 5 saniyede yenilenir</p></div>
              <label>Tarih (UTC) <input type="date" min={activityDateBounds.oldest}
                max={activityDateBounds.today} value={activityDate} onChange={(event) => setActivityDate(event.target.value)} /></label>
            </div>
            {!isPrimaryAdmin && <p className="account-empty">Yöneticilerin işlemleri gösterilmez.</p>}
            {currentActivityError && <p className="form-error" role="alert">{currentActivityError}</p>}
            {currentActivityEntries?.writeFailures ? <p className="form-error" role="alert">
              Sunucu çalışırken {currentActivityEntries.writeFailures} işlem günlüğü yazılamadı.
            </p> : null}
            {!currentActivityEntries ? <p className="account-empty">İşlem günlüğü yükleniyor…</p>
              : currentActivityEntries.entries.length === 0 ? <p className="account-empty">Bu tarihte bu odada kaydedilmiş işlem yok.</p>
                : <ol className="admin-control-room-timeline">
                  {currentActivityEntries.entries.map((entry) => <li key={entry.id} className={entry.outcome === 'error' ? 'failed' : ''}>
                    <time dateTime={new Date(entry.timestamp).toISOString()}>{new Date(entry.timestamp).toISOString().slice(11, 19)}</time>
                    <span><strong>{entry.accountName ?? 'Bilinmeyen kullanıcı'}</strong><small>{entry.action}</small></span>
                    <b>{entry.outcome === 'error' ? 'Hata' : entry.outcome === 'success' ? 'Başarılı' : 'Bildirim'}</b>
                  </li>)}
                </ol>}
            {currentActivityEntries?.nextCursor && <button type="button" className="secondary-button"
              disabled={activityLoadingMore} onClick={() => void loadOlderActivity()}>
              {activityLoadingMore ? 'Yükleniyor…' : 'Daha eski işlemleri yükle'}
            </button>}
          </section>}
          {selectedRoom.isPublic !== false && monitoringRoomId === selectedRoom.id
            ? <AdminRoomMonitor joinCode={selectedRoom.joinCode} onStop={(error) => {
              if (error) setActionError(error)
              setMonitoringRoomId(null)
            }} />
            : selectedRoom.isPublic !== false && <p className="admin-control-room-visible-note">Dinlemeye başladığında admin hesabın odada görünür. Yönetim odasındaki bağlantın korunur; diğer oda oturumların sonlandırılır.</p>}
          {canViewReports && selectedRoom.isPublic !== false && <div className="admin-control-room-dialog-reports">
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
            {selectedRoom.isPublic !== false && selectedRoom.canManage !== false && <button type="button" className="secondary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => void closeRoom(selectedRoom)}>{busy ? 'İşleniyor…' : 'Odayı kapat'}</button>}
            {selectedRoom.isPublic !== false && monitoringRoomId !== selectedRoom.id && <button type="button" className="primary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => startMonitoring(selectedRoom)}>Dinle ve görüntüle</button>}
            {selectedRoom.isPublic !== false && monitoringRoomId !== selectedRoom.id && <button type="button" className="secondary-button" disabled={busy || selectedRoom.isClosed}
              onClick={() => void enterRoom(selectedRoom)}>{busy ? 'İşleniyor…' : 'Bu odaya geç'}</button>}
          </footer>
        </section>
      </div>}
    </section>
  )
}
