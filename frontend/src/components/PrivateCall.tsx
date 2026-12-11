import { useEffect, useRef, useState } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import { API_BASE, AUTH_TOKEN_KEY, errorMessage, getIceServers, getSocialTariffs, getWallet, type Friend } from '../lib/api'
import { Avatar } from '../lib/avatars'

type Call = {
  id: string
  friendId: string
  friendName: string
  avatarId?: string | null
  phase: 'preparing' | 'incoming' | 'ringing' | 'connecting' | 'active'
  durationMinutes?: number | null
  expiresAt?: number | null
  price?: number
}
type CallSignal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
type OutputAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }
type OutputDevices = MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> }

export function PrivateCall() {
  const [hasSession, setHasSession] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [call, setCall] = useState<Call | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [mediaReady, setMediaReady] = useState(false)
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [outputId, setOutputId] = useState('default')
  const [outputSupported, setOutputSupported] = useState(false)
  const [now, setNow] = useState(0)
  const current = useRef<Call | null>(null)
  const connection = useRef<HubConnection | null>(null)
  const peer = useRef<RTCPeerConnection | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const audio = useRef<OutputAudio>(null)
  const generation = useRef(0)
  const signalQueue = useRef(Promise.resolve())
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([])
  const starting = useRef<string | null>(null)

  const updateCall = (next: Call | null) => {
    current.current = next
    setCall(next)
  }

  const reset = (notice?: string) => {
    generation.current++
    peer.current?.close()
    peer.current = null
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
    if (audio.current) audio.current.srcObject = null
    pendingCandidates.current = []
    signalQueue.current = Promise.resolve()
    setMuted(false)
    setMediaReady(false)
    setOutputs([])
    setOutputId('default')
    updateCall(null)
    if (notice) setMessage(notice)
  }

  const setPhase = (id: string, phase: Call['phase']) => {
    if (current.current?.id === id) updateCall({ ...current.current, phase })
  }

  useEffect(() => {
    if (!call?.expiresAt) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [call?.expiresAt])

  const end = async () => {
    const active = current.current
    const hub = connection.current
    if (!active) return
    reset()
    if (active.phase === 'preparing' || starting.current === active.id) return
    if (hub?.state !== HubConnectionState.Connected) {
      setMessage('Arama bağlantısı kesildi.')
      return
    }
    try { await hub.invoke('End', active.id) }
    catch (e) { setMessage(errorMessage(e)) }
  }

  const prepare = async (id: string, revision: number) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Arama için HTTPS ve mikrofon desteği gerekli.')
    const local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    if (generation.current !== revision || current.current?.id !== id) {
      local.getTracks().forEach((track) => track.stop())
      return false
    }
    stream.current = local
    const servers = await getIceServers()
    if (generation.current !== revision || current.current?.id !== id) return false
    const pc = new RTCPeerConnection({ iceServers: servers })
    peer.current = pc
    local.getTracks().forEach((track) => pc.addTrack(track, local))
    setMediaReady(true)
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || connection.current?.state !== HubConnectionState.Connected) return
      void connection.current.invoke('Signal', id, { candidate: candidate.toJSON() })
        .catch((e: unknown) => setMessage(errorMessage(e)))
    }
    pc.ontrack = ({ track, streams }) => {
      const element = audio.current
      if (!element) return
      const remote = streams[0] ?? new MediaStream([track])
      element.srcObject = remote
      void element.play().catch(() => setMessage('Ses otomatik başlatılamadı. Ses aç düğmesine dokun.'))
    }
    pc.onconnectionstatechange = () => {
      if (current.current?.id !== id) return
      if (pc.connectionState === 'connected') setPhase(id, 'active')
      if (pc.connectionState === 'failed') setMessage('Ses bağlantısı kurulamadı. Ağ bağlantını kontrol et.')
    }
    setOutputSupported(typeof audio.current?.setSinkId === 'function')
    if (navigator.mediaDevices.enumerateDevices) {
      try { setOutputs((await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audiooutput')) }
      catch (e) { setMessage(e instanceof Error ? e.message : 'Ses çıkışları alınamadı.') }
    }
    return generation.current === revision && current.current?.id === id
  }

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
    let disposed = false
    let retry = 0
    const hub = new HubConnectionBuilder()
      .withUrl(`${API_BASE}/hubs/private-call`, { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000])
      .configureLogging(LogLevel.Error)
      .build()
    connection.current = hub
    hub.on('incomingCall', (event: { callId: string; friendId: string; friendName: string; avatarId?: string | null; durationMinutes?: number | null }) => {
      if (!event?.callId || !event.friendId || !event.friendName || current.current) return
      setMessage(null)
      updateCall({ id: event.callId, friendId: event.friendId, friendName: event.friendName, avatarId: event.avatarId, durationMinutes: event.durationMinutes, phase: 'incoming' })
    })
    hub.on('callAnsweredElsewhere', (id: string) => {
      if (current.current?.id === id) reset('Arama başka bir sekmede yanıtlandı.')
    })
    hub.on('callEnded', (id: string) => {
      if (current.current?.id === id) reset('Arama sona erdi.')
    })
    hub.on('callDisabled', (id: string) => {
      if (current.current?.id === id) reset('Bire bir aramalar yönetici tarafından kapatıldı.')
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
    hub.on('missedCallReceived', () => { window.dispatchEvent(new Event('togetherly:missed-call')) })
    hub.on('callAccepted', (id: string, expiresAt: number | null) => {
      const pc = peer.current
      if (current.current?.id !== id || !pc) return
      if ((current.current.price ?? 0) > 0) {
        void getWallet().then(({ balance }) => window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
          .catch((e: unknown) => setMessage(e instanceof Error ? e.message : 'Altın bakiyesi yenilenemedi.'))
      }
      setNow(Date.now())
      updateCall({ ...current.current, phase: 'connecting', expiresAt })
      void (async () => {
        await pc.setLocalDescription(await pc.createOffer())
        await hub.invoke('Signal', id, { description: pc.localDescription?.toJSON() })
      })().catch((e: unknown) => {
        setMessage(errorMessage(e))
        void end()
      })
    })
    hub.on('callSignal', (id: string, payload: CallSignal) => {
      if (current.current?.id !== id || !peer.current) return
      signalQueue.current = signalQueue.current.then(async () => {
        const pc = peer.current
        if (!pc || current.current?.id !== id) return
        if (payload.description) {
          await pc.setRemoteDescription(payload.description)
          for (const candidate of pendingCandidates.current.splice(0)) await pc.addIceCandidate(candidate)
          if (payload.description.type === 'offer') {
            await pc.setLocalDescription(await pc.createAnswer())
            await hub.invoke('Signal', id, { description: pc.localDescription?.toJSON() })
          }
        } else if (payload.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(payload.candidate)
          else pendingCandidates.current.push(payload.candidate)
        }
      }).catch((e: unknown) => setMessage(errorMessage(e)))
    })
    const lostConnection = () => {
      if (current.current) reset('Arama bağlantısı kesildi.')
    }
    hub.onreconnecting(lostConnection)
    hub.onclose(() => {
      lostConnection()
      if (!disposed) retry = window.setTimeout(startConnection, 5000)
    })
    function startConnection() {
      if (disposed || hub.state !== HubConnectionState.Disconnected) return
      void hub.start().catch(() => {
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
  }, [hasSession])

  useEffect(() => {
    const start = (event: Event) => {
      const friend = (event as CustomEvent<Friend>).detail
      const hub = connection.current
      if (!friend?.id || !friend.displayName) return
      if (current.current) { setMessage('Önce mevcut aramayı bitir.'); return }
      if (!hub || hub.state !== HubConnectionState.Connected) { setMessage('Arama bağlantısı hazır değil. Biraz sonra tekrar dene.'); return }
      if (!globalThis.crypto?.randomUUID) { setMessage('Arama için HTTPS üzerinden güvenli bağlantı gerekli.'); return }
      const id = crypto.randomUUID()
      const revision = ++generation.current
      setMessage(null)
      updateCall({ id, friendId: friend.id, friendName: friend.displayName, avatarId: friend.avatarId, phase: 'preparing' })
      void (async () => {
        try {
          const { durationMinutes, price } = (await getSocialTariffs())['private-calls']
          if (generation.current !== revision || current.current?.id !== id) return
          const priceText = price === 0 ? 'Ücretsiz' : `${price} altın; yalnızca yanıtlanırsa alınır`
          const durationText = durationMinutes === null ? 'sınırsız' : `${durationMinutes} dakika`
          if ((price > 0 || durationMinutes !== null) && !window.confirm(`${priceText}. Süre: ${durationText}. Devam edilsin mi?`)) {
            reset()
            return
          }
          updateCall({ ...current.current, durationMinutes, price })
          if (!await prepare(id, revision)) return
          starting.current = id
          try {
            const started = await hub.invoke<boolean>('StartWithTariff', id, friend.id, durationMinutes, price)
            if (!started) {
              if (generation.current === revision) reset('Arkadaşın çevrimdışı; cevapsız arama bildirimi bırakıldı.')
              return
            }
            if (generation.current !== revision || current.current?.id !== id) {
              await hub.invoke('End', id)
              return
            }
            if (current.current.phase === 'preparing') setPhase(id, 'ringing')
          } finally {
            if (starting.current === id) starting.current = null
          }
        } catch (e) {
          if (generation.current === revision) reset(errorMessage(e))
          else setMessage(errorMessage(e))
        }
      })()
    }
    window.addEventListener('togetherly:start-private-call', start)
    return () => window.removeEventListener('togetherly:start-private-call', start)
  }, [])

  const accept = async () => {
    const incoming = current.current
    const hub = connection.current
    if (!incoming || incoming.phase !== 'incoming' || !hub || hub.state !== HubConnectionState.Connected) return
    const revision = ++generation.current
    setPhase(incoming.id, 'connecting')
    try {
      if (!await prepare(incoming.id, revision)) return
      const expiresAt = await hub.invoke<number | null>('Accept', incoming.id)
      if (current.current?.id === incoming.id) {
        setNow(Date.now())
        updateCall({ ...current.current, expiresAt })
      }
    } catch (e) {
      if (generation.current === revision) {
        try { await hub.invoke('End', incoming.id) } catch (endError) { console.error('Arama kapatılamadı.', endError) }
        reset(errorMessage(e))
      }
    }
  }

  const chooseOutput = async (id: string) => {
    try {
      if (!audio.current?.setSinkId) throw new Error('Bu tarayıcı ses çıkışı seçimini desteklemiyor.')
      await audio.current.setSinkId(id)
      setOutputId(id)
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Ses çıkışı değiştirilemedi.') }
  }

  const requestOutput = async () => {
    try {
      const devices = navigator.mediaDevices as OutputDevices
      if (!devices.selectAudioOutput) throw new Error('Bu tarayıcı ses çıkışı seçimini desteklemiyor.')
      const device = await devices.selectAudioOutput()
      setOutputs((await devices.enumerateDevices()).filter((item) => item.kind === 'audiooutput'))
      await chooseOutput(device.deviceId)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotAllowedError'))
        setMessage(e instanceof Error ? e.message : 'Ses çıkışı seçilemedi.')
    }
  }

  return (
    <>
      <audio ref={audio} autoPlay />
      {message && <div className="private-call-message" role="status">{message}<button onClick={() => setMessage(null)} aria-label="Kapat">×</button></div>}
      {call && (
        <div className="private-call-backdrop">
          <section className="private-call-dialog" role="dialog" aria-modal="true" aria-label={`${call.friendName} ile arama`}>
            <Avatar avatarId={call.avatarId} name={call.friendName} />
            <h2>{call.friendName}</h2>
            <p>{call.phase === 'incoming' ? 'Gelen arama' : call.phase === 'preparing' ? 'Mikrofon hazırlanıyor…' : call.phase === 'ringing' ? 'Aranıyor…' : call.phase === 'connecting' ? 'Bağlanıyor…' : 'Sesli arama'}</p>
            {call.expiresAt
              ? <small>Kalan süre: {Math.max(0, Math.ceil((call.expiresAt - now) / 1000))} saniye</small>
              : call.durationMinutes != null && <small>Süre: {call.durationMinutes} dakika</small>}
            {call.phase === 'incoming' ? (
              <div className="private-call-actions"><button className="primary-button" onClick={() => void accept()}>Yanıtla</button><button className="delete-room-button" onClick={() => void end()}>Reddet</button></div>
            ) : (
              <div className="private-call-actions">
                <button className="secondary-button" disabled={!mediaReady} onClick={() => {
                  const next = !muted
                  stream.current?.getAudioTracks().forEach((track) => { track.enabled = !next })
                  setMuted(next)
                }}>{muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}</button>
                <button className="delete-room-button" onClick={() => void end()}>Kapat</button>
              </div>
            )}
            {mediaReady && outputSupported ? (
              <div className="private-call-output">
                <label htmlFor="private-call-output">Ahize / hoparlör</label>
                <select id="private-call-output" value={outputId} onChange={(event) => void chooseOutput(event.target.value)}>
                  <option value="default">Sistem varsayılanı</option>
                  {outputs.filter((device) => device.deviceId !== 'default').map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `Ses çıkışı ${index + 1}`}</option>)}
                </select>
                {'selectAudioOutput' in navigator.mediaDevices && <button className="secondary-button" onClick={() => void requestOutput()}>Ses çıkışı seç</button>}
              </div>
            ) : mediaReady && <small>Ses çıkışı cihazın sistem ayarlarından seçilir.</small>}
            {mediaReady && <button className="ghost-button" onClick={() => void audio.current?.play().catch(() => setMessage('Ses başlatılamadı.'))}>Ses aç</button>}
          </section>
        </div>
      )}
    </>
  )
}
