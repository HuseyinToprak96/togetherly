import { useCallback, useEffect, useRef, useState } from 'react'
import { getIceServers } from './api'
import type { Member } from './types'
import type { SignalHandler, SignalPayload } from './useRoom'

type Peer = {
  pc: RTCPeerConnection
  polite: boolean
  makingOffer: boolean
  ignoreOffer: boolean
  senders: Map<string, RTCRtpSender>
  stream: MediaStream | null
  queue: Promise<void>
}

type CallOptions = {
  me: string | undefined
  members: Member[]
  signal: (to: string, payload: SignalPayload) => void
  onSignal: (handler: SignalHandler) => () => void
  setMedia: (mic: boolean, cam: boolean) => Promise<void>
  allowCamera: boolean
  allowMicrophone: boolean
}

/**
 * Mesh WebRTC voice/video call between room members (fine for small rooms).
 * Signaling goes through the SignalR hub; media flows peer-to-peer using free public STUN (and optional TURN).
 */
export function useCall({ me, members, signal, onSignal, setMedia, allowCamera, allowMicrophone }: CallOptions) {
  const [mic, setMic] = useState(false)
  const [cam, setCam] = useState(false)
  const [busy, setBusy] = useState({ mic: false, cam: false })
  const [error, setError] = useState<string | null>(null)
  const [streams, setStreams] = useState<Record<string, MediaStream>>({})
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const peers = useRef(new Map<string, Peer>())
  const local = useRef(new MediaStream())
  const iceServers = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }])
  const membersRef = useRef(members)
  const media = useRef({ mic: false, cam: false })
  const toggling = useRef({ audio: false, video: false })
  const mediaGeneration = useRef({ audio: 0, video: 0 })
  const microphoneAllowed = useRef(allowMicrophone)
  const cameraAllowed = useRef(allowCamera)

  useEffect(() => { microphoneAllowed.current = allowMicrophone }, [allowMicrophone])
  useEffect(() => { cameraAllowed.current = allowCamera }, [allowCamera])

  useEffect(() => {
    void getIceServers().then((servers) => (iceServers.current = servers))
  }, [])

  const refreshStreams = useCallback(() => {
    const next: Record<string, MediaStream> = {}
    peers.current.forEach((peer, id) => {
      if (peer.stream && peer.stream.getTracks().length > 0) next[id] = peer.stream
    })
    setStreams(next)
  }, [])

  const closePeer = useCallback(
    (id: string) => {
      peers.current.get(id)?.pc.close()
      peers.current.delete(id)
      refreshStreams()
    },
    [refreshStreams],
  )

  const getPeer = useCallback(
    (id: string): Peer => {
      const existing = peers.current.get(id)
      if (existing) return existing
      const pc = new RTCPeerConnection({ iceServers: iceServers.current })
      const peer: Peer = { pc, polite: (me ?? '') < id, makingOffer: false, ignoreOffer: false, senders: new Map(), stream: null, queue: Promise.resolve() }
      peers.current.set(id, peer)

      pc.onnegotiationneeded = async () => {
        try {
          peer.makingOffer = true
          await pc.setLocalDescription()
          signal(id, { description: pc.localDescription!.toJSON() })
        } catch (e) {
          console.warn('WebRTC offer failed', e)
        } finally {
          peer.makingOffer = false
        }
      }
      pc.onicecandidate = ({ candidate }) => candidate && signal(id, { candidate: candidate.toJSON() })
      pc.ontrack = ({ track, streams: [stream] }) => {
        peer.stream = stream ?? peer.stream ?? new MediaStream()
        if (!peer.stream.getTracks().includes(track)) peer.stream.addTrack(track)
        peer.stream.onremovetrack = refreshStreams
        track.onunmute = refreshStreams
        track.onended = refreshStreams
        refreshStreams()
      }
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') pc.restartIce()
      }
      for (const track of local.current.getTracks()) peer.senders.set(track.id, pc.addTrack(track, local.current))
      return peer
    },
    [me, signal, refreshStreams],
  )

  // Perfect-negotiation handling of offers/answers/candidates from other members.
  useEffect(() => {
    if (!me) return
    return onSignal((from, payload) => {
      const peer = getPeer(from)
      const { pc } = peer
      peer.queue = peer.queue.then(async () => {
        try {
          if (payload.description) {
            const collision = payload.description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable')
            peer.ignoreOffer = !peer.polite && collision
            if (peer.ignoreOffer) return
            await pc.setRemoteDescription(payload.description)
            if (payload.description.type === 'offer') {
              await pc.setLocalDescription()
              signal(from, { description: pc.localDescription!.toJSON() })
            }
          } else if (payload.candidate) {
            try {
              await pc.addIceCandidate(payload.candidate)
            } catch (e) {
              if (!peer.ignoreOffer) throw e
            }
          }
        } catch (e) {
          console.warn('WebRTC signaling error', e)
        }
      })
    })
  }, [me, onSignal, getPeer, signal])

  // Keep peer connections in step with room membership.
  useEffect(() => {
    membersRef.current = members
    const ids = new Set(members.map((m) => m.connectionId))
    for (const id of [...peers.current.keys()]) if (!ids.has(id)) closePeer(id)
    if (local.current.getTracks().length > 0) for (const m of members) if (m.connectionId !== me) getPeer(m.connectionId)
  }, [members, me, closePeer, getPeer])

  // A reconnect gives us a new connection id; start over with fresh peers.
  useEffect(() => {
    const current = peers.current
    return () => {
      current.forEach((p) => p.pc.close())
      current.clear()
    }
  }, [me])

  useEffect(
    () => () => {
      local.current.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  const addTrack = (track: MediaStreamTrack) => {
    local.current.addTrack(track)
    for (const m of membersRef.current) {
      if (m.connectionId === me) continue
      const peer = getPeer(m.connectionId)
      if (!peer.senders.has(track.id)) peer.senders.set(track.id, peer.pc.addTrack(track, local.current))
    }
    setLocalStream(new MediaStream(local.current.getTracks()))
  }

  const removeTracks = useCallback((kind: 'audio' | 'video') => {
    mediaGeneration.current[kind]++
    for (const track of local.current.getTracks().filter((t) => t.kind === kind)) {
      track.stop()
      local.current.removeTrack(track)
      peers.current.forEach((peer) => {
        const sender = peer.senders.get(track.id)
        if (sender && peer.pc.signalingState !== 'closed') peer.pc.removeTrack(sender)
        peer.senders.delete(track.id)
      })
    }
    setLocalStream(local.current.getTracks().length ? new MediaStream(local.current.getTracks()) : null)
  }, [])

  const stopAllMedia = useCallback(() => {
    removeTracks('audio')
    removeTracks('video')
    media.current = { mic: false, cam: false }
    setMic(false)
    setCam(false)
  }, [removeTracks])
  const stopMicrophone = useCallback(() => {
    removeTracks('audio')
    media.current = { ...media.current, mic: false }
    setMic(false)
    setError('Ses süren doldu. Tekrar sese çıkabilirsin.')
  }, [removeTracks])

  useEffect(() => {
    if (allowCamera || !media.current.cam) return
    removeTracks('video')
    media.current = { ...media.current, cam: false }
    setCam(false)
    void setMedia(media.current.mic, false).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Kamera durumu güncellenemedi.'))
  }, [allowCamera, removeTracks, setMedia])

  useEffect(() => {
    if (allowMicrophone || !media.current.mic) return
    removeTracks('audio')
    media.current = { ...media.current, mic: false }
    setMic(false)
    void setMedia(false, media.current.cam).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Mikrofon durumu güncellenemedi.'))
  }, [allowMicrophone, removeTracks, setMedia])

  const toggle = async (kind: 'audio' | 'video') => {
    const isMic = kind === 'audio'
    if (!isMic && !allowCamera) return
    if (isMic && !allowMicrophone) return
    if (toggling.current[kind]) return
    toggling.current[kind] = true
    setBusy((current) => ({ ...current, [isMic ? 'mic' : 'cam']: true }))
    const on = isMic ? media.current.mic : media.current.cam
    const generation = mediaGeneration.current[kind]
    setError(null)
    let pendingStream: MediaStream | null = null
    try {
      if (on) {
        removeTracks(kind)
        media.current = isMic ? { ...media.current, mic: false } : { ...media.current, cam: false }
        setMic(media.current.mic)
        setCam(media.current.cam)
        await setMedia(media.current.mic, media.current.cam)
        return
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError('Kamera/mikrofon için site HTTPS üzerinden açılmalı.')
          return
        }
        const stream = await navigator.mediaDevices.getUserMedia(
          isMic ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } } : { video: { facingMode: 'user' } },
        )
        pendingStream = stream
        if (mediaGeneration.current[kind] !== generation || (isMic ? !microphoneAllowed.current : !cameraAllowed.current)) {
          stream.getTracks().forEach((track) => track.stop())
          setError(mediaGeneration.current[kind] !== generation ? 'Medya açma işlemi kesildi.' : isMic ? 'Mikrofon açmak için bir ses koltuğuna oturmalısın.' : 'Kamera izni kaldırıldı.')
          return
        }
        await setMedia(isMic ? true : media.current.mic, isMic ? media.current.cam : true)
        if (mediaGeneration.current[kind] !== generation || (isMic ? !microphoneAllowed.current : !cameraAllowed.current)) {
          stream.getTracks().forEach((track) => track.stop())
          await setMedia(isMic ? false : media.current.mic, isMic ? media.current.cam : false)
          return
        }
        stream.getTracks().forEach(addTrack)
        pendingStream = null
      }
      media.current = isMic ? { ...media.current, mic: true } : { ...media.current, cam: true }
      setMic(media.current.mic)
      setCam(media.current.cam)
    } catch (e) {
      pendingStream?.getTracks().forEach((track) => track.stop())
      setError(e instanceof DOMException
        ? isMic ? 'Mikrofon izni verilmedi veya mikrofon kullanılamıyor.' : 'Kamera izni verilmedi veya kamera kullanılamıyor.'
        : e instanceof Error ? e.message : isMic ? 'Mikrofon açılamadı.' : 'Kamera açılamadı.')
    } finally {
      toggling.current[kind] = false
      setBusy((current) => ({ ...current, [isMic ? 'mic' : 'cam']: false }))
    }
  }

  return {
    mic,
    cam,
    micBusy: busy.mic,
    camBusy: busy.cam,
    error,
    localStream,
    streams,
    toggleMic: () => void toggle('audio'),
    toggleCam: () => void toggle('video'),
    stopAllMedia,
    stopMicrophone,
    clearError: () => setError(null),
  }
}
