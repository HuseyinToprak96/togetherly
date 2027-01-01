import { TransientError } from './TransientError'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import { API_BASE, AUTH_TOKEN_KEY, deviceHubUrl, errorMessage, getCurrentAccount, getFriends, getOperationTariffs, getTargetSocialTariffs, getWallet, type Friend } from '../lib/api'
import { displayErrorMessage } from '../lib/errorPresentation'
import { Avatar } from '../lib/Avatar'
import { DEFAULT_AVATAR_ID } from '../lib/avatars'
import { useCall } from '../lib/useCall'
import { useMinimizedBarPosition } from '../lib/useMinimizedBarPosition'
import type { SignalHandler, SignalPayload } from '../lib/useRoom'
import type { Member } from '../lib/types'
import { CameraPreviewDialog, MediaElement } from './CallPanel'
import { Icon as MemberActionIcon } from './Icons'
import { useSocialFeatures } from '../lib/socialFeatures'

type CallMember = { id: string; name: string; avatarId?: string | null; cam: boolean; participationId: string }
type CallState = { callId: string; expiresAt: number | null; participants: CallMember[] }
type Call = {
  id: string
  friendId: string
  friendName: string
  avatarId?: string | null
  invitationId?: string
  phase: 'preparing' | 'incoming' | 'ringing' | 'connecting' | 'active'
  participants: CallMember[]
  durationMinutes?: number | null
  expiresAt?: number | null
  price?: number
}
type OutputAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }
const RESUME_CALL_AUDIO = 'togetherly:resume-private-call-audio'

function RemoteAudio({ stream, outputId, onError }: { stream: MediaStream; outputId: string; onError: (message: string) => void }) {
  const ref = useRef<OutputAudio>(null)
  useEffect(() => {
    const audio = ref.current
    if (!audio) return
    audio.srcObject = stream
    const play = () => void audio.play().catch(() => onError('Ses otomatik başlatılamadı. Sağ üstteki hoparlör simgesine dokun.'))
    play()
    stream.addEventListener('addtrack', play)
    window.addEventListener(RESUME_CALL_AUDIO, play)
    return () => {
      stream.removeEventListener('addtrack', play)
      window.removeEventListener(RESUME_CALL_AUDIO, play)
      audio.srcObject = null
    }
  }, [stream, onError])
  useEffect(() => {
    const audio = ref.current
    if (!audio?.setSinkId) return
    void audio.setSinkId(outputId).catch((e: unknown) => onError(errorMessage(e)))
  }, [outputId, onError])
  return <audio ref={ref} autoPlay />
}

export function PrivateCall({ onCallStatusChange, onBeforeAccept }: {
  onCallStatusChange: (active: boolean) => void
  onBeforeAccept: () => Promise<void>
}) {
  const { features } = useSocialFeatures()
  const [hasSession, setHasSession] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [accountId, setAccountId] = useState<string | null>(null)
  const [call, setCall] = useState<Call | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [retryCall, setRetryCall] = useState<Pick<Friend, 'id' | 'displayName' | 'avatarId'> | null>(null)
  const [callConnectionReady, setCallConnectionReady] = useState(false)
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviting, setInviting] = useState<string | null>(null)
  const [pendingInvites, setPendingInvites] = useState<{ id: string; friendId: string; name: string }[]>([])
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [outputId, setOutputId] = useState('default')
  const [now, setNow] = useState(0)
  const [minimized, setMinimized] = useState(false)
  const minimizedPosition = useMinimizedBarPosition<HTMLDivElement>(minimized)
  const [speakerEnabled, setSpeakerEnabled] = useState(false)
  const [cameraPrice, setCameraPrice] = useState(0)
  const [cameraPaid, setCameraPaid] = useState(false)
  const current = useRef<Call | null>(null)
  const connection = useRef<HubConnection | null>(null)
  const generation = useRef(0)
  const starting = useRef<string | null>(null)
  const invitingRef = useRef<string | null>(null)
  const inviteNames = useRef(new Map<string, string>())
  const serverCamera = useRef(false)
  const previousOutputId = useRef('default')
  const cameraPriceRef = useRef(0)
  const signalHandlers = useRef(new Set<SignalHandler>())
  const pendingSignals = useRef<{ callId: string; from: string; payload: SignalPayload }[]>([])
  const knownParticipants = useRef(new Set<string>())
  const signalSelf = useRef<string | null>(null)
  const mediaRef = useRef<ReturnType<typeof useCall> | null>(null)
  const accountIdRef = useRef(accountId)
  useEffect(() => { accountIdRef.current = accountId }, [accountId])

  const updateCall = useCallback((next: Call | null) => {
    current.current = next
    onCallStatusChange(Boolean(next && next.phase !== 'incoming'))
    setCall(next)
  }, [onCallStatusChange])
  const showError = useCallback((detail: string) => setMessage(detail), [])
  const signal = useCallback(async (targetId: string, payload: SignalPayload) => {
    const active = current.current
    const hub = connection.current
    if (!active || !hub || hub.state !== HubConnectionState.Connected)
      throw new Error('Arama bağlantısı kurulamadı.')
    const target = active.participants.find((member) => member.participationId === targetId)
    if (!target) throw new Error('Katılımcı arama odasından ayrıldı.')
    try {
      await hub.invoke('SignalTo', active.id, target.id, payload)
    } catch (e) {
      showError(errorMessage(e))
      throw e
    }
  }, [showError])
  const flushSignals = useCallback(() => {
    const active = current.current
    const self = active?.participants.find((member) => member.id === accountIdRef.current)
    if (!active || !self || signalSelf.current !== self.participationId || signalHandlers.current.size === 0) return
    const remaining: typeof pendingSignals.current = []
    for (const pending of pendingSignals.current) {
      if (pending.callId !== active.id) continue
      if (active.participants.some((member) => member.participationId === pending.from))
        signalHandlers.current.forEach((handler) => handler(pending.from, pending.payload))
      else if (!knownParticipants.current.has(pending.from)) remaining.push(pending)
    }
    pendingSignals.current = remaining
  }, [])
  const onSignal = useCallback((handler: SignalHandler) => {
    signalHandlers.current.add(handler)
    signalSelf.current = current.current?.participants.find((member) => member.id === accountIdRef.current)?.participationId ?? null
    flushSignals()
    return () => { signalHandlers.current.delete(handler); if (signalHandlers.current.size === 0) signalSelf.current = null }
  }, [flushSignals])
  const setMedia = useCallback(async (_mic: boolean, cam: boolean) => {
    if (serverCamera.current === cam) return
    const active = current.current
    const hub = connection.current
    if (!active || !hub || hub.state !== HubConnectionState.Connected) {
      if (cam) throw new Error('Arama bağlantısı hazır değil.')
      serverCamera.current = false
      return
    }
    const balance = await hub.invoke<number>('SetCamera', active.id, cam, cam ? cameraPriceRef.current : null)
    if (current.current?.id !== active.id) throw new Error('Arama sona erdi.')
    serverCamera.current = cam
    if (cam) setCameraPaid(true)
    window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance }))
  }, [])
  const members = useMemo<Member[]>(() => (call?.participants ?? []).map((member) => ({
    connectionId: member.participationId,
    displayName: member.name,
    accountId: member.id,
    avatarId: member.avatarId,
    mic: true,
    cam: member.cam,
    isHost: false,
  })), [call?.participants])
  const media = useCall({
    me: call?.participants.find((member) => member.id === accountId)?.participationId,
    members,
    signal,
    onSignal,
    setMedia,
    allowCamera: Boolean(call && (call.phase === 'connecting' || call.phase === 'active')),
    allowMicrophone: hasSession,
  })
  useEffect(() => { mediaRef.current = media }, [media])

  const reset = useCallback((notice?: string, keepRetry = false) => {
    generation.current++
    mediaRef.current?.resetCall()
    serverCamera.current = false
    setCameraPaid(false)
    setCameraPrice(0)
    cameraPriceRef.current = 0
    pendingSignals.current = []
    knownParticipants.current.clear()
    signalSelf.current = null
    setFriends(null)
    setInviteOpen(false)
    setInviting(null)
    invitingRef.current = null
    setPendingInvites([])
    inviteNames.current.clear()
    setOutputs([])
    setOutputId('default')
    setSpeakerEnabled(false)
    previousOutputId.current = 'default'
    setMinimized(false)
    updateCall(null)
    if (!keepRetry) setRetryCall(null)
    if (notice) setMessage(notice)
  }, [updateCall])

  useEffect(() => {
    const syncSession = () => setHasSession(Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
    window.addEventListener('togetherly:session-changed', syncSession)
    window.addEventListener('storage', syncSession)
    return () => {
      window.removeEventListener('togetherly:session-changed', syncSession)
      window.removeEventListener('storage', syncSession)
    }
  }, [])

  useEffect(() => {
    if (!hasSession) return
    let cancelled = false
    getCurrentAccount()
      .then((account) => { if (!cancelled) setAccountId(account.id) })
      .catch((e: unknown) => { if (!cancelled) setMessage(errorMessage(e)) })
    return () => { cancelled = true; setAccountId(null) }
  }, [hasSession])

  useEffect(() => {
    if (!call?.expiresAt) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [call?.expiresAt])

  useEffect(() => {
    if (!hasSession) return
    let disposed = false
    let retry = 0
    // oxlint-disable-next-line react/set-state-in-effect -- Reset connection readiness before opening a new hub.
    setCallConnectionReady(false)
    const hub = new HubConnectionBuilder()
      .withUrl(deviceHubUrl(`${API_BASE}/hubs/private-call`), { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000])
      .configureLogging(LogLevel.Error)
      .build()
    hub.on('accessBlocked', (detail: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:access-blocked', { detail })))
    connection.current = hub
    const incoming = (event: { callId: string; friendId: string; friendName: string; avatarId?: string | null; durationMinutes?: number | null; invitationId?: string }) => {
      if (!event?.callId || !event.friendId || !event.friendName || current.current) return
      setMessage(null)
      updateCall({ id: event.callId, friendId: event.friendId, friendName: event.friendName, avatarId: event.avatarId,
        invitationId: event.invitationId, durationMinutes: event.durationMinutes, phase: 'incoming', participants: [] })
    }
    hub.on('incomingCall', incoming)
    hub.on('incomingGroupCall', incoming)
    hub.on('callAnsweredElsewhere', (id: string) => {
      if (current.current?.id === id) reset('Arama başka bir sekmede yanıtlandı.')
    })
    hub.on('callEnded', (id: string) => {
      if (current.current?.id === id) reset('Arama sona erdi.')
    })
    hub.on('callDisabled', (id: string) => {
      if (current.current?.id === id) reset('Aramalar yönetici tarafından kapatıldı.')
    })
    hub.on('callExpired', (id: string) => {
      if (current.current?.id === id) reset('Arama süresi doldu.')
    })
    hub.on('callPaymentFailed', (id: string, detail: string) => {
      if (current.current?.id === id) reset(detail)
    })
    hub.on('callBillingPending', (id: string) => {
      if (current.current?.id === id) setMessage('Arama ödemesi doğrulanıyor.')
    })
    hub.on('callHistoryFailed', (id: string) => {
      if (current.current?.id === id) setMessage('Arama geçmişi kaydedilemedi; yeniden denenecek.')
    })
    hub.on('callInvitationPaymentFailed', (id: string, detail: string) => {
      if (current.current?.id === id) setMessage(detail)
    })
    hub.on('callInvitationSent', (id: string, invitationId: string, friendId: string) => {
      if (current.current?.id !== id) return
      setPendingInvites((previous) => [...previous.filter((item) => item.friendId !== friendId),
        { id: invitationId, friendId, name: inviteNames.current.get(friendId) ?? 'Arkadaşın' }])
    })
    hub.on('callInvitationCancelled', (id: string, friendId: string) => {
      if (current.current?.id !== id) return
      setPendingInvites((previous) => previous.filter((item) => item.friendId !== friendId))
      setMessage('Arama daveti kabul edilmedi veya iptal edildi.')
    })
    hub.on('missedCallReceived', () => window.dispatchEvent(new Event('togetherly:missed-call')))
    hub.on('avatarsReset', (accountIds: string[]) => {
      const active = current.current
      if (!active) return
      const ids = new Set(accountIds)
      updateCall({
        ...active,
        avatarId: ids.has(active.friendId) ? DEFAULT_AVATAR_ID : active.avatarId,
        participants: active.participants.map((member) => ids.has(member.id) ? { ...member, avatarId: DEFAULT_AVATAR_ID } : member),
      })
    })
    hub.on('callAccepted', (id: string, expiresAt: number | null) => {
      if (current.current?.id !== id) return
      if ((current.current.price ?? 0) > 0) {
        void getWallet().then(({ balance }) => window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
          .catch((e: unknown) => setMessage(errorMessage(e)))
      }
      setNow(Date.now())
      updateCall({ ...current.current, phase: 'connecting', expiresAt })
    })
    hub.on('callMembers', (state: CallState) => {
      if (!state?.callId || current.current?.id !== state.callId) return
      setNow(Date.now())
      updateCall({ ...current.current, participants: state.participants, expiresAt: state.expiresAt, phase: 'active' })
      setPendingInvites((previous) => previous.filter((item) => !state.participants.some((member) => member.id === item.friendId)))
      state.participants.forEach((member) => knownParticipants.current.add(member.participationId))
      flushSignals()
      void getWallet().then(({ balance }) => window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
        .catch((e: unknown) => setMessage(errorMessage(e)))
    })
    hub.on('groupCallSignal', (id: string, _fromAccount: string, from: string, payload: SignalPayload) => {
      if (current.current?.id !== id) return
      if (knownParticipants.current.has(from) && !current.current.participants.some((member) => member.participationId === from)) return
      if (pendingSignals.current.length >= 128) { setMessage('Arama sinyal kuyruğu doldu.'); return }
      pendingSignals.current.push({ callId: id, from, payload })
      flushSignals()
    })
    const lostConnection = () => {
      const active = current.current
      setCallConnectionReady(false)
      if (!active) return
      if (active.phase !== 'incoming')
        setRetryCall({ id: active.friendId, displayName: active.friendName, avatarId: active.avatarId })
      reset('Arama bağlantısı kesildi.', active.phase !== 'incoming')
    }
    hub.onreconnecting(lostConnection)
    hub.onreconnected(() => setCallConnectionReady(true))
    hub.onclose(() => {
      lostConnection()
      if (!disposed) retry = window.setTimeout(startConnection, 5000)
    })
    function startConnection() {
      if (disposed || hub.state !== HubConnectionState.Disconnected) return
      void hub.start().then(() => {
        if (!disposed) setCallConnectionReady(true)
      }).catch(() => {
        setCallConnectionReady(false)
        if (!disposed) retry = window.setTimeout(startConnection, 5000)
      })
    }
    startConnection()
    return () => {
      disposed = true
      window.clearTimeout(retry)
      reset()
      connection.current = null
      void hub.stop()
    }
  }, [hasSession, flushSignals, reset, updateCall])

  const retryPreviousCall = async () => {
    if (!retryCall || !callConnectionReady) return
    try {
      const friend = (await getFriends()).friends.find((item) => item.id === retryCall.id)
      if (!friend) throw new Error('Arkadaşın artık arkadaş listende değil.')
      if (!friend.isOnline) { setMessage('Arkadaşın şu anda çevrim dışı. Yeniden aramak için çevrim içi olmasını bekle.'); return }
      setRetryCall(null)
      window.dispatchEvent(new CustomEvent('togetherly:start-private-call', { detail: friend }))
    } catch (e) {
      setMessage(errorMessage(e))
    }
  }

  useEffect(() => {
    const start = (event: Event) => {
      const friend = (event as CustomEvent<Friend>).detail
      const hub = connection.current
      if (!friend?.id || !friend.displayName) return
      if (!friend.isOnline) { setMessage('Çevrim dışı kişileri arayamazsın.'); return }
      if (!accountIdRef.current) { setMessage('Hesap bilgileri henüz hazır değil.'); return }
      if (current.current) { setMessage('Önce mevcut aramayı bitir.'); return }
      if (!hub || hub.state !== HubConnectionState.Connected) { setMessage('Arama bağlantısı hazır değil. Biraz sonra tekrar dene.'); return }
      if (!globalThis.crypto?.randomUUID) { setMessage('Arama için HTTPS üzerinden güvenli bağlantı gerekli.'); return }
      const id = crypto.randomUUID()
      const revision = ++generation.current
      setMessage(null)
      updateCall({ id, friendId: friend.id, friendName: friend.displayName, avatarId: friend.avatarId, phase: 'preparing', participants: [] })
      void (async () => {
        try {
          const { durationMinutes, price } = (await getTargetSocialTariffs(friend.id)).calls
          if (generation.current !== revision || current.current?.id !== id) return
          const priceText = price === 0 ? 'Ücretsiz' : `${price} altın; yalnızca yanıtlanırsa alınır`
          const durationText = durationMinutes === null ? 'sınırsız' : `${durationMinutes} dakika`
          if ((price > 0 || durationMinutes !== null) && !window.confirm(`${priceText}. Süre: ${durationText}. Devam edilsin mi?`)) { reset(); return }
          updateCall({ ...current.current, durationMinutes, price })
          if (!await mediaRef.current?.toggleMic()) throw new Error('Mikrofon açılamadı.')
          if (generation.current !== revision || current.current?.id !== id) return
          starting.current = id
          try {
            const started = await hub.invoke<boolean>('StartWithTariff', id, friend.id, durationMinutes, price)
            if (!started) { if (generation.current === revision) reset('Çevrim dışı kişileri arayamazsın.'); return }
            if (generation.current !== revision || current.current?.id !== id) { await hub.invoke('End', id); return }
            if (current.current.phase === 'preparing') updateCall({ ...current.current, phase: 'ringing' })
          } finally { if (starting.current === id) starting.current = null }
        } catch (e) {
          if (generation.current === revision) reset(errorMessage(e))
          else setMessage(errorMessage(e))
        }
      })()
    }
    window.addEventListener('togetherly:start-private-call', start)
    return () => window.removeEventListener('togetherly:start-private-call', start)
  }, [reset, updateCall])

  const end = async () => {
    const active = current.current
    const hub = connection.current
    if (!active) return
    reset()
    if (active.phase === 'preparing' || starting.current === active.id) return
    if (!hub || hub.state !== HubConnectionState.Connected) { setMessage('Arama bağlantısı kesildi.'); return }
    try {
      if (active.phase === 'incoming' && active.invitationId) await hub.invoke('DeclineInvitation', active.invitationId)
      else await hub.invoke('End', active.id)
    } catch (e) { setMessage(errorMessage(e)) }
  }

  const accept = async () => {
    const incoming = current.current
    const hub = connection.current
    if (!incoming || incoming.phase !== 'incoming' || !hub || hub.state !== HubConnectionState.Connected || !accountId) return
    const revision = ++generation.current
    updateCall({ ...incoming, phase: 'connecting' })
    try {
      await onBeforeAccept()
      if (generation.current !== revision || current.current?.id !== incoming.id) return
      if (!await mediaRef.current?.toggleMic()) throw new Error('Mikrofon açılamadı.')
      if (generation.current !== revision || current.current?.id !== incoming.id) return
      if (incoming.invitationId) {
        const state = await hub.invoke<CallState>('AcceptInvitation', incoming.invitationId)
        if (generation.current !== revision || current.current?.id !== incoming.id) { await hub.invoke('End', incoming.id); return }
        updateCall({ ...current.current, participants: state.participants, expiresAt: state.expiresAt, phase: 'active' })
      } else {
        const expiresAt = await hub.invoke<number | null>('Accept', incoming.id)
        if (generation.current !== revision || current.current?.id !== incoming.id) { await hub.invoke('End', incoming.id); return }
        setNow(Date.now())
        updateCall({ ...current.current, expiresAt })
      }

    } catch (e) {
      if (generation.current !== revision) return
      if (incoming.invitationId) {
        mediaRef.current?.resetCall()
        updateCall(incoming)
        setMessage(errorMessage(e))
      } else {
        try { await hub.invoke('End', incoming.id) } catch (endError) { console.error('Arama kapatılamadı.', endError) }
        reset(errorMessage(e))
      }
    }
  }

  const openInvites = async () => {
    setInviteOpen(true)
    setFriends(null)
    try { setFriends((await getFriends()).friends) }
    catch (e) { setMessage(errorMessage(e)) }
  }
  const invite = async (friend: Friend) => {
    const active = current.current
    const hub = connection.current
    if (!active || !hub || hub.state !== HubConnectionState.Connected || invitingRef.current) return
    invitingRef.current = friend.id
    inviteNames.current.set(friend.id, friend.displayName)
    setInviting(friend.id)
    try {
      const { callInvitation: price } = await getTargetSocialTariffs(friend.id)
      if (current.current?.id !== active.id) return
      if (price > 0 && !window.confirm(`${friend.displayName} katılırsa senden ${price} altın alınacak. Davet edilsin mi?`)) return
      const sent = await hub.invoke<string | null>('Invite', active.id, friend.id, price)
      setMessage(sent ? (price > 0 ? 'Davet gönderildi; ücret yalnızca katılırsa alınır.' : 'Davet gönderildi.') : 'Arkadaşın çevrimdışı.')
      if (sent) setInviteOpen(false)
    } catch (e) { setMessage(errorMessage(e)) }
    finally { invitingRef.current = null; setInviting(null) }
  }
  const toggleCamera = async () => {
    if (media.cam) { media.toggleCam(); return }
    try {
      const activeId = current.current?.id
      const { camera } = await getOperationTariffs()
      if (!activeId || current.current?.id !== activeId) return
      cameraPriceRef.current = camera
      setCameraPrice(camera)
      media.toggleCam()
    } catch (e) { setMessage(errorMessage(e)) }
  }
  const cancelInvite = async (invitationId: string) => {
    const hub = connection.current
    if (!hub || hub.state !== HubConnectionState.Connected) { setMessage('Arama bağlantısı kesildi.'); return }
    try { await hub.invoke('CancelInvitation', invitationId) }
    catch (e) { setMessage(errorMessage(e)) }
  }

  useEffect(() => {
    if (!call?.id || call.phase === 'incoming' || !navigator.mediaDevices?.enumerateDevices) return
    let cancelled = false
    navigator.mediaDevices.enumerateDevices()
      .then((devices) => { if (!cancelled) setOutputs(devices.filter((device) => device.kind === 'audiooutput')) })
      .catch((e: unknown) => { if (!cancelled) setMessage(errorMessage(e)) })
    return () => { cancelled = true }
  }, [call?.id, call?.phase])

  const toggleSpeaker = () => {
    window.dispatchEvent(new Event(RESUME_CALL_AUDIO))
    if (!outputSupported) return
    if (speakerEnabled) {
      setOutputId(previousOutputId.current)
      setSpeakerEnabled(false)
      return
    }
    previousOutputId.current = outputId
    const speaker = outputs.find((device) => /speaker|hoparlör/i.test(device.label))
    setOutputId(speaker?.deviceId ?? 'default')
    setSpeakerEnabled(true)
  }
  const outputSupported = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype
  const participants = call?.participants ?? []
  const compactPair = participants.length === 2 && participants.some((participant) => participant.id === accountId) &&
    !media.cam && participants.every((participant) => !participant.cam)
  const remainingCallSeconds = call?.expiresAt != null
    ? Math.max(0, Math.ceil((call.expiresAt - now) / 1000))
    : null

  return (
    <>
      {Object.entries(media.streams).map(([id, stream]) => <RemoteAudio key={id} stream={stream} outputId={outputId} onError={showError} />)}
      {retryCall && <div className="private-call-retry" role="status" aria-live="polite">
        <span>{retryCall.displayName} ile arama kesildi.</span>
        <button type="button" className="secondary-button" disabled={!callConnectionReady} onClick={() => void retryPreviousCall()}>
          {callConnectionReady ? 'Yeniden ara' : 'Bağlantı bekleniyor…'}
        </button>
        <button type="button" className="ghost-button" onClick={() => setRetryCall(null)} aria-label="Yeniden arama bildirimini kapat">×</button>
      </div>}
      {message && <TransientError message={message} onDismiss={() => setMessage(null)} showDismissButton={false}><div className="private-call-message" role="status">{message}<button onClick={() => setMessage(null)} aria-label="Bildirimi kapat">×</button></div></TransientError>}
      {!message && !media.previewOpen && media.error && <TransientError message={media.error} onDismiss={media.clearError} showDismissButton={false}>
        <div className="private-call-message" role="alert">{displayErrorMessage(media.error)}
          <button onClick={media.clearError} aria-label="Bildirimi kapat">×</button></div>
      </TransientError>}
      {call && (
        <div ref={minimizedPosition.barRef} style={minimizedPosition.style} className={`private-call-backdrop${minimized ? ' is-minimized' : ''}`}>
          <section className={`private-call-dialog${participants.length > 0 ? ' group-call-dialog' : ''}`} role="dialog" aria-modal={minimized ? undefined : true} aria-label="Özel arama">
            {minimized ? (
              <div className="minimized-call-bar">
                <button type="button" className="minimized-room-drag" aria-label="Arama penceresini yukarı veya aşağı taşı"
                  title="Yukarı veya aşağı sürükle" {...minimizedPosition.dragHandlers}>
                  <span aria-hidden="true">⋮⋮</span>
                </button>
                <span className="live-dot" aria-hidden="true" />
                <div className="minimized-call-info">
                  <strong>{participants.length > 0 ? `${participants.length} kişiyle arama` : call.friendName}</strong>
                  <small>{remainingCallSeconds !== null ? `Kalan süre: ${remainingCallSeconds} saniye` :
                    call.phase === 'incoming' ? 'Gelen arama' : call.phase === 'ringing' ? 'Aranıyor…' : 'Arama devam ediyor'}</small>
                </div>
                <button type="button" className={`call-button icon-call-button${speakerEnabled ? ' on' : ''}`}
                  disabled={participants.length === 0} onClick={toggleSpeaker}
                  aria-label={!outputSupported ? 'Sesi etkinleştir' : speakerEnabled ? 'Ahizeye al' : 'Hoparlöre al'}
                  title={!outputSupported ? 'Sesi etkinleştir; ses çıkışı cihaz ayarlarından seçilir.' : speakerEnabled ? 'Ahizeye al' : 'Hoparlöre al'}>
                  <span aria-hidden="true">{speakerEnabled ? '🔊' : '🔈'}</span>
                </button>
                <button type="button" className="call-button icon-call-button" onClick={() => setMinimized(false)}
                  aria-label="Aramayı büyüt" title="Aramayı büyüt"><span aria-hidden="true">□</span></button>
                <button type="button" className="call-button icon-call-button danger" onClick={() => void end()}
                  aria-label="Aramayı kapat" title="Aramayı kapat"><span aria-hidden="true">×</span></button>
              </div>
            ) : <>
            <div className="private-call-window-controls">
              <button type="button" className="ghost-button" onClick={() => setMinimized((value) => !value)}
                aria-label="Aramayı küçült" title="Aramayı küçült">−
              </button>
              <button type="button" className={`call-button icon-call-button${speakerEnabled ? ' on' : ''}`}
                disabled={participants.length === 0} onClick={toggleSpeaker}
                aria-label={!outputSupported ? 'Sesi etkinleştir' : speakerEnabled ? 'Ahizeye al' : 'Hoparlöre al'}
                title={!outputSupported ? 'Sesi etkinleştir; ses çıkışı cihaz ayarlarından seçilir.' : speakerEnabled ? 'Ahizeye al' : 'Hoparlöre al'}>
                <span aria-hidden="true">{speakerEnabled ? '🔊' : '🔈'}</span>
              </button>
              <button type="button" className="call-button icon-call-button danger" onClick={() => void end()}
                aria-label="Aramayı kapat" title="Aramayı kapat">
                <span aria-hidden="true">×</span>
              </button>
            </div>
            {participants.length > 0 ? (
              <div className={`private-call-grid count-${participants.length}${compactPair ? ' is-compact-pair' : ''}`}>
                {participants.map((participant) => {
                  const self = participant.id === accountId
                  const stream = self ? media.localStream : media.streams[participant.participationId]
                  return <div className={`private-call-tile${self ? ' is-self' : ''}`} key={participant.id}>
                    {participant.cam && stream?.getVideoTracks().length
                      ? <MediaElement stream={stream} kind="video" muted />
                      : <Avatar avatarId={participant.avatarId} name={participant.name} fillFrame={compactPair} />}
                    <span>{self ? compactPair ? 'Sen' : `${participant.name} (sen)` : participant.name}</span>
                  </div>
                })}
              </div>
            ) : <><Avatar avatarId={call.avatarId} name={call.friendName} /><h2>{call.friendName}</h2></>}
            <p>{call.phase === 'incoming' ? call.invitationId ? 'Grup araması daveti' : 'Gelen arama' : call.phase === 'preparing' ? 'Mikrofon hazırlanıyor…' : call.phase === 'ringing' ? 'Aranıyor…' : call.phase === 'connecting' ? 'Bağlanıyor…' : 'Sesli / görüntülü arama'}</p>
            {call.expiresAt
              ? <small role="timer" aria-label={`Kalan süre ${remainingCallSeconds} saniye`}>Kalan süre: {remainingCallSeconds} saniye</small>
              : call.durationMinutes != null && <small>Süre: {call.durationMinutes} dakika</small>}
            {call.phase === 'incoming' ? (
              <div className="private-call-actions"><button className="primary-button" disabled={!accountId} onClick={() => void accept()}>Yanıtla</button><button className="delete-room-button" onClick={() => void end()}>Reddet</button></div>
            ) : (
              <div className="private-call-actions">
                <button type="button" className={`call-button icon-call-button${media.mic ? ' on' : ''}`}
                  disabled={media.micBusy} onClick={() => void media.toggleMic()} aria-pressed={media.mic}
                  aria-label={media.micBusy ? 'Mikrofon izni bekleniyor' : media.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
                  title={media.micBusy ? 'Mikrofon izni bekleniyor' : media.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}>
                  <MemberActionIcon name={media.mic ? 'microphone' : 'microphone-off'} />
                </button>
                <button className={`call-button icon-call-button${media.cam ? ' on' : ''}`} disabled={media.camBusy || participants.length < 2}
                  onClick={() => void toggleCamera()} aria-pressed={media.cam} aria-label={media.cam ? 'Kamerayı kapat' : 'Kamerayı aç'} title={media.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}>
                  <MemberActionIcon name={media.cam ? 'camera' : 'camera-off'} />
                </button>
                {media.cam && <button className="call-button icon-call-button" disabled={media.camBusy} onClick={media.switchCamera} aria-label="Kamerayı değiştir" title="Kamerayı değiştir">⇄</button>}
                {!minimized && participants.length >= 2 && <button type="button" className="call-button icon-call-button"
                  disabled={participants.length >= 4} onClick={() => void openInvites()} aria-label="Kişi ekle"
                  title={participants.length >= 4 ? 'Aramaya en fazla 4 kişi katılabilir.' : 'Kişi ekle'}
                  aria-expanded={inviteOpen} aria-controls="private-call-invite-list">
                  <MemberActionIcon name="add-person" />
                </button>}
              </div>
            )}
            {!minimized && pendingInvites.length > 0 && <div className="private-call-invites">
              {pendingInvites.map((item) => <div key={item.id}>
                <span>{item.name} · davet bekliyor </span>
                <button className="ghost-button" onClick={() => void cancelInvite(item.id)}>Daveti iptal et</button>
              </div>)}
            </div>}
            {!minimized && inviteOpen && <div className="private-call-invites" id="private-call-invite-list">
              <strong>Arkadaş davet et</strong>
              {friends === null ? <p>Arkadaşlar yükleniyor…</p> : friends.filter((friend) => !participants.some((participant) => participant.id === friend.id) && !pendingInvites.some((item) => item.friendId === friend.id)).map((friend) => (
                <button className="secondary-button" key={friend.id} disabled={Boolean(inviting) || !friend.isOnline} onClick={() => void invite(friend)}>
                  {friend.displayName}{friend.isOnline ? '' : ' · çevrimdışı'}
                </button>
              ))}
              <button className="ghost-button" onClick={() => setInviteOpen(false)}>Kapat</button>
            </div>}
            </>}
          </section>
          <CameraPreviewDialog call={media} priceHint={!features?.gold || cameraPaid || cameraPrice === 0 ? 'Bu paylaşım ücretsizdir.' : `İlk paylaşım ${cameraPrice} altın; bu katılımda tekrar açmak ücretsizdir.`} />
        </div>
      )}
    </>
  )
}
