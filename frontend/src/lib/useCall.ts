import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { getIceServers } from './api'
import { CameraPreview, type CameraFacing } from './cameraPreview'
import type { Member } from './types'
import type { SignalHandler, SignalPayload } from './useRoom'

const backgroundMicrophone = registerPlugin<{ setActive(options: { active: boolean }): Promise<void> }>('BackgroundMicrophone')

const setBackgroundMicrophoneActive = async (active: boolean) => {
  if (Capacitor.getPlatform() === 'android') await backgroundMicrophone.setActive({ active })
}

type Peer = {
  pc: RTCPeerConnection
  polite: boolean
  makingOffer: boolean
  ignoreOffer: boolean
  senders: Map<string, RTCRtpSender>
  stream: MediaStream | null
  queue: Promise<void>
  pendingCandidates: RTCIceCandidateInit[]
  recoveryTimer: number | null
  statsTimer: number | null
  audioStats: { packetsLost: number; packetsReceived: number } | null
  badAudioStreak: number
  audioRecoveryLevel: number
  lastAudioRecoveryAt: number
}

type CallOptions = {
  me: string | undefined
  members: Member[]
  signalPeerIds?: string[]
  audioOnlyPeerIds?: string[]
  mutedIncomingPeerIds?: string[]
  signal: (to: string, payload: SignalPayload) => Promise<void>
  onSignal: (handler: SignalHandler) => () => void
  setMedia: (mic: boolean, cam: boolean) => Promise<void>
  allowCamera: boolean
  allowMicrophone: boolean
  voicePosition?: boolean
  microphoneMuted?: boolean
  signalingReady?: boolean
  karaokeSinger?: boolean
}

export function microphoneAudioConstraints(karaokeSinger: boolean): MediaTrackConstraints {
  return {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: !karaokeSinger },
    autoGainControl: { ideal: !karaokeSinger },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  }
}

/**
 * Mesh WebRTC voice/video call between room members (fine for small rooms).
 * Signaling goes through the SignalR hub; media flows peer-to-peer using free public STUN (and optional TURN).
 */
export function useCall({ me, members, signalPeerIds, audioOnlyPeerIds, mutedIncomingPeerIds = [], signal, onSignal, setMedia, allowCamera, allowMicrophone, voicePosition, microphoneMuted = false, signalingReady, karaokeSinger = false }: CallOptions) {
  const [mic, setMic] = useState(false)
  const [cam, setCam] = useState(false)
  const [busy, setBusy] = useState({ mic: false, cam: false })
  const [error, setError] = useState<string | null>(null)
  const [streams, setStreams] = useState<Record<string, MediaStream>>({})
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({})
  const [speakingMembers, setSpeakingMembers] = useState<string[]>([])
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null)
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('user')
  const [preview] = useState(() => new CameraPreview((constraints) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera için site HTTPS üzerinden açılmalı.')
    return navigator.mediaDevices.getUserMedia(constraints)
  }))
  const peers = useRef(new Map<string, Peer>())
  const getPeerRef = useRef<(id: string) => Peer>((id) => {
    void id
    throw new Error('WebRTC peer oluşturucu henüz hazır değil.')
  })
  const local = useRef(new MediaStream())
  const iceServers = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }])
  const membersRef = useRef(members)
  const mutedIncomingPeersRef = useRef(mutedIncomingPeerIds)
  mutedIncomingPeersRef.current = mutedIncomingPeerIds
  const peerIds = useMemo(
    () => [...new Set([...members.map((member) => member.connectionId), ...(signalPeerIds ?? [])])],
    [members, signalPeerIds],
  )
  const peerIdsRef = useRef(peerIds)
  const audioOnlyPeersRef = useRef(audioOnlyPeerIds ?? [])
  const media = useRef({ mic: false, cam: false })
  const toggling = useRef({ audio: false, video: false })
  const mediaGeneration = useRef({ audio: 0, video: 0 })
  const microphoneAllowed = useRef(allowMicrophone)
  const cameraAllowed = useRef(allowCamera)
  const previousVoicePosition = useRef(voicePosition)
  const restoreMicrophone = useRef(false)
  const microphoneStop = useRef<Promise<boolean>>(Promise.resolve(true))
  const resumeMicrophone = useRef<() => Promise<boolean>>(async () => false)
  const backgroundMicrophoneGeneration = useRef<number | null>(null)

  useEffect(() => { microphoneAllowed.current = allowMicrophone }, [allowMicrophone])
  useEffect(() => { cameraAllowed.current = allowCamera }, [allowCamera])
  useEffect(() => { audioOnlyPeersRef.current = audioOnlyPeerIds ?? [] }, [audioOnlyPeerIds])

  useEffect(() => {
    if (!media.current.mic) return
    const track = local.current.getAudioTracks().find((item) => item.readyState === 'live')
    if (!track) return
    void track.applyConstraints(microphoneAudioConstraints(karaokeSinger)).catch((reason: unknown) => {
      console.warn('Karaoke microphone audio profile could not be applied.', reason)
      setError(reason instanceof Error
        ? `Mikrofon ses ayarı uygulanamadı: ${reason.message}`
        : 'Mikrofon ses ayarı uygulanamadı. Mikrofonu kapatıp yeniden aç.')
    })
  }, [karaokeSinger])

  useEffect(() => {
    void getIceServers().then((servers) => {
      iceServers.current = servers
      peers.current.forEach((peer) => peer.pc.setConfiguration({ iceServers: servers }))
    })
  }, [])

  const configureAudioSender = useCallback((pc: RTCPeerConnection, sender: RTCRtpSender, maxBitrate = 128_000) => {
    const transceiver = pc.getTransceivers().find((item) => item.sender === sender)
    const audioCapabilities = typeof RTCRtpSender.getCapabilities === 'function'
      ? RTCRtpSender.getCapabilities('audio')
      : null
    const opusCodecs = audioCapabilities?.codecs.filter((codec) =>
      codec.mimeType.toLowerCase() === 'audio/opus') ?? []
    try {
      if (opusCodecs.length > 0 && typeof transceiver?.setCodecPreferences === 'function')
        transceiver.setCodecPreferences(opusCodecs)
      const parameters = sender.getParameters()
      if (!parameters.encodings?.length) parameters.encodings = [{}]
      for (const encoding of parameters.encodings) {
        encoding.maxBitrate = maxBitrate
        encoding.priority = 'high'
        encoding.networkPriority = 'high'
      }
      void sender.setParameters(parameters).catch((reason: unknown) =>
        console.warn('Audio RTP preferences could not be applied.', reason))
    } catch (reason) {
      console.warn('Audio codec preferences could not be applied.', reason)
    }
  }, [])

  const refreshStreams = useCallback(() => {
    const next: Record<string, MediaStream> = {}
    peers.current.forEach((peer, id) => {
      if (peer.stream) {
        const liveTracks = peer.stream.getTracks().filter((track) => track.readyState === 'live')
        if (liveTracks.length > 0) next[id] = peer.stream
      }
    })
    setStreams(next)
  }, [])

  const closePeer = useCallback(
    (id: string) => {
      const peer = peers.current.get(id)
      if (!peer) return
      peers.current.delete(id)
      if (peer.recoveryTimer != null) window.clearTimeout(peer.recoveryTimer)
      if (peer.statsTimer != null && typeof window !== 'undefined' && typeof window.clearInterval === 'function')
        window.clearInterval(peer.statsTimer)
      peer.pc.close()
      setPeerStates((current) => {
        if (!(id in current)) return current
        const next = { ...current }
        delete next[id]
        return next
      })
      refreshStreams()
    },
    [refreshStreams],
  )

  const getPeer = useCallback(
    (id: string): Peer => {
      const existing = peers.current.get(id)
      if (existing) return existing
      const pc = new RTCPeerConnection({ iceServers: iceServers.current })
      const peer: Peer = {
        pc,
        polite: (me ?? '') < id,
        makingOffer: false,
        ignoreOffer: false,
        senders: new Map(),
        stream: null,
        queue: Promise.resolve(),
        pendingCandidates: [],
        recoveryTimer: null,
        statsTimer: null,
        audioStats: null,
        badAudioStreak: 0,
        audioRecoveryLevel: 0,
        lastAudioRecoveryAt: 0,
      }
      peers.current.set(id, peer)

      pc.onnegotiationneeded = async () => {
        try {
          if (pc.signalingState !== 'stable') return
          peer.makingOffer = true
          await pc.setLocalDescription()
          if (peers.current.get(id) !== peer || !pc.localDescription) return
          await signal(id, { description: pc.localDescription.toJSON() })
        } catch (e) {
          console.warn('WebRTC offer failed', e)
          setError(e instanceof Error ? e.message : 'Görüntülü bağlantı kurulamadı.')
        } finally {
          peer.makingOffer = false
        }
      }
      pc.onicecandidate = ({ candidate }) => {
        if (!candidate || peers.current.get(id) !== peer) return
        void signal(id, { candidate: candidate.toJSON() }).catch((e: unknown) => {
          console.warn('WebRTC ICE candidate signaling failed', e)
          setError(e instanceof Error ? e.message : 'Oda bağlantısı kurulamadı.')
        })
      }
      pc.ontrack = ({ track, streams: [stream] }) => {
        if (track.kind === 'audio')
          track.enabled = !mutedIncomingPeersRef.current.includes(id) &&
            !membersRef.current.find((member) => member.connectionId === id)?.isMuted
        peer.stream = stream ?? peer.stream ?? new MediaStream()
        if (!peer.stream.getTracks().includes(track)) peer.stream.addTrack(track)
        peer.stream.onremovetrack = refreshStreams
        track.onunmute = refreshStreams
        track.onended = () => {
          if (peer.stream?.getTracks().includes(track)) peer.stream.removeTrack(track)
          refreshStreams()
        }
        refreshStreams()
      }
      pc.onconnectionstatechange = () => {
        if (peers.current.get(id) !== peer) return
        setPeerStates((current) => ({ ...current, [id]: pc.connectionState }))
        if (peer.recoveryTimer !== null) {
          window.clearTimeout(peer.recoveryTimer)
          peer.recoveryTimer = null
        }
        if (pc.connectionState === 'disconnected') {
          pc.restartIce()
          peer.recoveryTimer = window.setTimeout(() => {
            if (peers.current.get(id)?.pc !== pc) return
            if (pc.connectionState === 'connected') return
            closePeer(id)
            if (peerIdsRef.current.includes(id) && id !== me) getPeerRef.current(id)
          }, 5000)
        } else if (pc.connectionState === 'failed') {
          closePeer(id)
          if (peerIdsRef.current.includes(id) && id !== me) getPeerRef.current(id)
        } else if (pc.connectionState === 'closed') {
          if (peers.current.get(id)?.pc === pc) {
            closePeer(id)
          }
        }
      }
      pc.addTransceiver('audio', { direction: 'recvonly' })
      for (const track of local.current.getTracks()) {
        if (track.kind === 'video' && (audioOnlyPeersRef.current.includes(id) ||
          !peerIdsRef.current.includes(id) && !membersRef.current.some((member) => member.connectionId === id))) continue
        const sender = pc.addTrack(track, local.current)
        peer.senders.set(track.id, sender)
        if (track.kind === 'audio') configureAudioSender(pc, sender)
      }
      if (typeof window !== 'undefined' && typeof window.setInterval === 'function' &&
          typeof pc.getStats === 'function') {
        peer.statsTimer = window.setInterval(() => {
          if (peers.current.get(id) !== peer || pc.connectionState !== 'connected')
            return
          void pc.getStats().then((stats) => {
            if (peers.current.get(id) !== peer || pc.connectionState !== 'connected') return
            let packetsLost = 0
            let packetsReceived = 0
            let jitterMs = 0
            let roundTripTimeMs = 0
            let hasAudioReport = false
            stats.forEach((report) => {
              if (report.type === 'inbound-rtp' &&
                  ((report as RTCInboundRtpStreamStats & { kind?: string; mediaType?: string }).kind === 'audio' ||
                   (report as RTCInboundRtpStreamStats & { kind?: string; mediaType?: string }).mediaType === 'audio')) {
                hasAudioReport = true
                packetsLost += (report as RTCInboundRtpStreamStats).packetsLost ?? 0
                packetsReceived += (report as RTCInboundRtpStreamStats).packetsReceived ?? 0
                jitterMs = Math.max(jitterMs, ((report as RTCInboundRtpStreamStats).jitter ?? 0) * 1000)
              }
              if (report.type === 'remote-inbound-rtp' &&
                  ((report as RTCInboundRtpStreamStats & { kind?: string; mediaType?: string }).kind === 'audio' ||
                   (report as RTCInboundRtpStreamStats & { kind?: string; mediaType?: string }).mediaType === 'audio')) {
                hasAudioReport = true
                const rtt = (report as RTCInboundRtpStreamStats & { roundTripTime?: number }).roundTripTime
                if (typeof rtt === 'number') roundTripTimeMs = Math.max(roundTripTimeMs, rtt * 1000)
              }
              if (report.type === 'candidate-pair' &&
                  (report as RTCIceCandidatePairStats).nominated &&
                  typeof (report as RTCIceCandidatePairStats).currentRoundTripTime === 'number') {
                roundTripTimeMs = Math.max(
                  roundTripTimeMs,
                  ((report as RTCIceCandidatePairStats).currentRoundTripTime ?? 0) * 1000,
                )
              }
            })

            if (!hasAudioReport) return
            const previous = peer.audioStats
            peer.audioStats = { packetsLost, packetsReceived }
            if (!previous) return

            const lostDelta = Math.max(0, packetsLost - previous.packetsLost)
            const receivedDelta = Math.max(0, packetsReceived - previous.packetsReceived)
            const lossRatio = receivedDelta + lostDelta > 0 ? lostDelta / (receivedDelta + lostDelta) : 0
            const severe = lossRatio >= 0.12 || roundTripTimeMs >= 400 || jitterMs >= 100
            const degraded = severe || lossRatio >= 0.06 || roundTripTimeMs >= 250 || jitterMs >= 50

            if (degraded) {
              peer.badAudioStreak++
              if (peer.badAudioStreak < 2) return
              const now = Date.now()
              if (now - peer.lastAudioRecoveryAt < 15_000) return
              peer.lastAudioRecoveryAt = now

              if (peer.audioRecoveryLevel === 0) {
                peer.audioRecoveryLevel = 1
                peer.senders.forEach((sender) => { if (sender.track?.kind === 'audio') configureAudioSender(pc, sender, 64_000) })
              } else if (peer.audioRecoveryLevel === 1) {
                peer.audioRecoveryLevel = 2
                try { pc.restartIce() } catch (reason) {
                  console.warn('Automatic WebRTC ICE recovery could not be started.', reason)
                }
              } else {
                closePeer(id)
                if (peerIdsRef.current.includes(id) && id !== me) getPeerRef.current(id)
              }
              return
            }

            if (peer.badAudioStreak > 0) peer.badAudioStreak = Math.max(0, peer.badAudioStreak - 1)
            if (peer.badAudioStreak === 0 && peer.audioRecoveryLevel > 0) {
              peer.audioRecoveryLevel = 0
              peer.senders.forEach((sender) => { if (sender.track?.kind === 'audio') configureAudioSender(pc, sender, 128_000) })
            }
          }).catch((reason: unknown) => {
            if (peers.current.get(id) === peer)
              console.warn('WebRTC audio health statistics could not be read.', reason)
          })
        }, 5000)
      }
      return peer
    },
    [me, signal, refreshStreams, configureAudioSender, closePeer],
  )

  useEffect(() => {
    getPeerRef.current = getPeer
  }, [getPeer])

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
            if (collision && peer.polite) {
              try {
                await pc.setLocalDescription({ type: 'rollback' })
                peer.makingOffer = false
              } catch (rollbackError) {
                console.warn('WebRTC offer collision rollback failed', rollbackError)
                return
              }
            }
            await pc.setRemoteDescription(payload.description)
            for (const candidate of peer.pendingCandidates.splice(0)) {
              try {
                await pc.addIceCandidate(candidate)
              } catch (e) {
                console.warn('Ignoring stale WebRTC ICE candidate', e)
              }
            }
            if (payload.description.type === 'offer') {
              await pc.setLocalDescription()
              if (peers.current.get(from) === peer && pc.localDescription)
                await signal(from, { description: pc.localDescription.toJSON() })
            }
          } else if (payload.candidate) {
            try {
              if (!pc.remoteDescription && !peer.ignoreOffer) peer.pendingCandidates.push(payload.candidate)
              else if (!peer.ignoreOffer) await pc.addIceCandidate(payload.candidate)
            } catch (e) {
              if (!peer.ignoreOffer) throw e
            }
          }
        } catch (e) {
          console.warn('WebRTC signaling error', e)
          setError(e instanceof Error ? e.message : 'Görüntülü bağlantı kurulamadı.')
        }
      })
    })
  }, [me, onSignal, getPeer, signal])

  // Keep peer connections in step with room membership.
  useEffect(() => {
    membersRef.current = members
    peerIdsRef.current = peerIds
    for (const [id, peer] of peers.current) {
      const muted = mutedIncomingPeerIds.includes(id) ||
        members.find((member) => member.connectionId === id)?.isMuted === true
      peer.stream?.getAudioTracks().forEach((track) => { track.enabled = !muted })
    }
    const ids = new Set(peerIds)
    for (const id of [...peers.current.keys()]) if (!ids.has(id)) closePeer(id)
    for (const id of peerIds) if (id !== me) getPeer(id)
  }, [members, peerIds, me, closePeer, getPeer, mutedIncomingPeerIds])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const Context = window.AudioContext
    if (!Context) return
    const context = new Context()
    const monitors = members.flatMap((member) => {
      if (!member.mic || member.isMuted) return []
      const stream = member.connectionId === me ? localStream : streams[member.connectionId]
      const tracks = stream?.getAudioTracks().filter((track) => track.readyState === 'live' && track.enabled) ?? []
      if (tracks.length === 0) return []
      const source = context.createMediaStreamSource(new MediaStream(tracks))
      const analyser = context.createAnalyser()
      const silentOutput = context.createGain()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.2
      silentOutput.gain.value = 0
      source.connect(analyser)
      analyser.connect(silentOutput)
      silentOutput.connect(context.destination)
      return [{
        connectionId: member.connectionId,
        source,
        analyser,
        silentOutput,
        samples: new Float32Array(analyser.fftSize),
        lastVoiceAt: Number.NEGATIVE_INFINITY,
      }]
    })
    void context.resume().catch((reason: unknown) => console.warn('Speaking detection audio context could not resume.', reason))
    const timer = window.setInterval(() => {
      const now = performance.now()
      const active: string[] = []
      for (const monitor of monitors) {
        monitor.analyser.getFloatTimeDomainData(monitor.samples)
        const sum = monitor.samples.reduce((total, sample) => total + sample * sample, 0)
        const rms = Math.sqrt(sum / monitor.samples.length)
        if (rms > 0.04) monitor.lastVoiceAt = now
        if (now - monitor.lastVoiceAt < 280) active.push(monitor.connectionId)
      }
      setSpeakingMembers((current) =>
        current.length === active.length && current.every((connectionId, index) => connectionId === active[index])
          ? current : active)
    }, 100)

    return () => {
      window.clearInterval(timer)
      for (const monitor of monitors) {
        monitor.source.disconnect()
        monitor.analyser.disconnect()
        monitor.silentOutput.disconnect()
      }
      void context.close().catch((reason: unknown) => console.warn('Speaking detection audio context could not close.', reason))
    }
  }, [members, me, streams, localStream])

  // A reconnect gives us a new connection id; start over with fresh peers.
  useEffect(() => {
    const current = peers.current
    return () => {
      current.forEach((p) => {
        if (p.recoveryTimer != null) window.clearTimeout(p.recoveryTimer)
        if (p.statsTimer != null && typeof window.clearInterval === 'function') window.clearInterval(p.statsTimer)
        p.pc.close()
      })
      current.clear()
    }
  }, [me])

  useEffect(
    () => () => {
      mediaGeneration.current.video++
      preview.close()
      local.current.getTracks().forEach((t) => t.stop())
      void setBackgroundMicrophoneActive(false)
    },
    [preview],
  )

  const addTrack = (track: MediaStreamTrack) => {
    local.current.addTrack(track)
    for (const id of peerIdsRef.current) {
      if (id === me) continue
      if (track.kind === 'video' && audioOnlyPeersRef.current.includes(id)) continue
      const peer = getPeer(id)
      if (!peer.senders.has(track.id)) {
        const sender = peer.pc.addTrack(track, local.current)
        peer.senders.set(track.id, sender)
        if (track.kind === 'audio') configureAudioSender(peer.pc, sender)
      }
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

  const cancelCameraPreview = useCallback(() => {
    mediaGeneration.current.video++
    preview.close()
    setPreviewStream(null)
    setPreviewOpen(false)
  }, [preview])

  const stopCamera = useCallback(() => {
    cancelCameraPreview()
    removeTracks('video')
    media.current = { ...media.current, cam: false }
    setCam(false)
  }, [cancelCameraPreview, removeTracks])
  const stopAllMedia = useCallback(() => {
    restoreMicrophone.current = false
    stopCamera()
    removeTracks('audio')
    media.current = { mic: false, cam: false }
    setMic(false)
    void setBackgroundMicrophoneActive(false).catch((e: unknown) =>
      setError(e instanceof Error ? e.message : 'Arka plan mikrofonu durdurulamadı.'))
  }, [stopCamera, removeTracks])
  const resetCall = useCallback(() => {
    stopAllMedia()
    peers.current.forEach((peer) => {
      if (peer.recoveryTimer != null) window.clearTimeout(peer.recoveryTimer)
      if (peer.statsTimer != null && typeof window.clearInterval === 'function') window.clearInterval(peer.statsTimer)
      peer.pc.close()
    })
    peers.current.clear()
    setStreams({})
    setPeerStates({})
  }, [stopAllMedia])
  const stopMicrophone = useCallback(() => {
    if (previousVoicePosition.current && microphoneAllowed.current && media.current.mic)
      restoreMicrophone.current = true
    removeTracks('audio')
    media.current = { ...media.current, mic: false }
    setMic(false)
    void setBackgroundMicrophoneActive(false).catch((e: unknown) =>
      setError(e instanceof Error ? e.message : 'Arka plan mikrofonu durdurulamadı.'))
    setError('Ses süren doldu. Tekrar sese çıkabilirsin.')
  }, [removeTracks])

  useEffect(() => {
    if (microphoneMuted || voicePosition === undefined) {
      restoreMicrophone.current = false
    } else if (previousVoicePosition.current !== false && !voicePosition && media.current.mic) {
      restoreMicrophone.current = true
    } else if (!previousVoicePosition.current && voicePosition && restoreMicrophone.current && allowMicrophone) {
      const generation = mediaGeneration.current.audio
      void microphoneStop.current.then((stopped) => {
        if (!restoreMicrophone.current || generation !== mediaGeneration.current.audio || !microphoneAllowed.current) return
        restoreMicrophone.current = false
        if (stopped && !media.current.mic) return resumeMicrophone.current()
      })
    }
    previousVoicePosition.current = voicePosition
  }, [voicePosition, microphoneMuted, allowMicrophone])

  useEffect(() => {
    if (allowCamera) return
    // Permission changes must close the device and its preview immediately.
    // oxlint-disable-next-line react/set-state-in-effect
    cancelCameraPreview()
    if (!media.current.cam) return
    removeTracks('video')
    media.current = { ...media.current, cam: false }
    setCam(false)
    void setMedia(media.current.mic, false).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Kamera durumu güncellenemedi.'))
  }, [allowCamera, cancelCameraPreview, removeTracks, setMedia])

  useEffect(() => {
    if (allowMicrophone) return
    if (!media.current.mic) {
      if (toggling.current.audio) mediaGeneration.current.audio++
      return
    }
    removeTracks('audio')
    media.current = { ...media.current, mic: false }
    setMic(false)
    microphoneStop.current = setMedia(false, media.current.cam).then(
      () => true,
      (e: unknown) => {
        setError(e instanceof Error ? e.message : 'Mikrofon durumu güncellenemedi.')
        return false
      },
    )
    void microphoneStop.current.then(() => setBackgroundMicrophoneActive(false)).catch((e: unknown) =>
      setError(e instanceof Error ? e.message : 'Arka plan mikrofonu durdurulamadı.'))
  }, [allowMicrophone, removeTracks, setMedia])

  useEffect(() => {
    if (!signalingReady || !me || (!media.current.mic && !media.current.cam)) return
    let cancelled = false
    const generation = { ...mediaGeneration.current }
    void setMedia(media.current.mic, media.current.cam).catch((e: unknown) => {
      if (cancelled || generation.audio !== mediaGeneration.current.audio || generation.video !== mediaGeneration.current.video) return
      stopAllMedia()
      setError(e instanceof Error ? e.message : 'Yeniden bağlantı sonrası mikrofon durumu bildirilemedi.')
    })
    return () => { cancelled = true }
  }, [signalingReady, me, setMedia, stopAllMedia])

  const toggle = async (kind: 'audio' | 'video') => {
    const isMic = kind === 'audio'
    if (!isMic && !allowCamera) return false
    if (isMic && !allowMicrophone) return false
    if (toggling.current[kind]) return false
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
        if (isMic) await setBackgroundMicrophoneActive(false)
        return true
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError('Kamera/mikrofon için site HTTPS üzerinden açılmalı.')
          return false
        }
        const stream = await navigator.mediaDevices.getUserMedia(
          isMic ? {
            audio: microphoneAudioConstraints(karaokeSinger),
          } : { video: { facingMode: 'user' } },
        )
        pendingStream = stream
        if (mediaGeneration.current[kind] !== generation || (isMic ? !microphoneAllowed.current : !cameraAllowed.current)) {
          stream.getTracks().forEach((track) => track.stop())
          setError(mediaGeneration.current[kind] !== generation ? 'Medya açma işlemi kesildi.' : isMic ? 'Mikrofon açmak için bir koltuğa oturmalısın.' : 'Kamera izni kaldırıldı.')
          return false
        }
        if (isMic) await setBackgroundMicrophoneActive(true)
        await setMedia(isMic ? true : media.current.mic, isMic ? media.current.cam : true)
        if (mediaGeneration.current[kind] !== generation || (isMic ? !microphoneAllowed.current : !cameraAllowed.current)) {
          stream.getTracks().forEach((track) => track.stop())
          await setMedia(isMic ? false : media.current.mic, isMic ? media.current.cam : false)
          if (isMic) await setBackgroundMicrophoneActive(false)
          return false
        }
        stream.getTracks().forEach(addTrack)
        pendingStream = null
      }
      media.current = isMic ? { ...media.current, mic: true } : { ...media.current, cam: true }
      if (isMic) microphoneStop.current = Promise.resolve(true)
      setMic(media.current.mic)
      setCam(media.current.cam)
      return true
    } catch (e) {
      pendingStream?.getTracks().forEach((track) => track.stop())
      let cleanupError: unknown = null
      if (isMic) {
        try { await setBackgroundMicrophoneActive(false) }
        catch (reason) { cleanupError = reason }
      }
      const message = e instanceof DOMException
        ? isMic ? 'Mikrofon izni verilmedi veya mikrofon kullanılamıyor.' : 'Kamera izni verilmedi veya kamera kullanılamıyor.'
        : e instanceof Error ? e.message : isMic ? 'Mikrofon açılamadı.' : 'Kamera açılamadı.'
      setError(cleanupError instanceof Error
        ? `${message} Arka plan mikrofonu durdurulamadı: ${cleanupError.message}`
        : message)
      return false
    } finally {
      toggling.current[kind] = false
      setBusy((current) => ({ ...current, [isMic ? 'mic' : 'cam']: false }))
    }
  }

  useEffect(() => { resumeMicrophone.current = () => toggle('audio') })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    let mutedTimer: number | null = null
    const clearMutedTimer = () => {
      if (mutedTimer !== null) window.clearTimeout(mutedTimer)
      mutedTimer = null
    }
    const recoverMicrophoneNow = (refreshAfterBackground = false) => {
      if (document.visibilityState !== 'visible' || !signalingReady || !microphoneAllowed.current || microphoneMuted ||
          !media.current.mic || toggling.current.audio) return
      if (!refreshAfterBackground && local.current.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted)) return
      backgroundMicrophoneGeneration.current = null
      removeTracks('audio')
      media.current = { ...media.current, mic: false }
      setMic(false)
      const generation = mediaGeneration.current.audio
      void resumeMicrophone.current().then(async (resumed) => {
        if (resumed || generation !== mediaGeneration.current.audio || media.current.mic || !microphoneAllowed.current) return
        try {
          await setMedia(false, media.current.cam)
        } catch (reason) {
          setError((current) => `${current ? `${current} ` : ''}${reason instanceof Error ? reason.message : 'Mikrofon durumu güncellenemedi.'}`)
        }
      })
    }
    const recoverMicrophone = () => {
      if (document.visibilityState !== 'visible') {
        if (Capacitor.getPlatform() !== 'web' && media.current.mic)
          backgroundMicrophoneGeneration.current = mediaGeneration.current.audio
        return
      }
      if (backgroundMicrophoneGeneration.current !== mediaGeneration.current.audio)
        backgroundMicrophoneGeneration.current = null
      if (!signalingReady || !microphoneAllowed.current || microphoneMuted ||
          !media.current.mic || toggling.current.audio) return
      if (backgroundMicrophoneGeneration.current !== null) {
        clearMutedTimer()
        recoverMicrophoneNow(true)
        return
      }
      const liveTracks = local.current.getAudioTracks().filter((track) => track.readyState === 'live')
      if (liveTracks.some((track) => !track.muted)) { clearMutedTimer(); return }
      if (liveTracks.length === 0) { clearMutedTimer(); recoverMicrophoneNow(); return }
      if (mutedTimer === null) mutedTimer = window.setTimeout(() => {
        mutedTimer = null
        recoverMicrophoneNow()
      }, 3000)
    }
    const tracks = local.current.getAudioTracks()
    tracks.forEach((track) => {
      track.addEventListener('ended', recoverMicrophone)
      track.addEventListener('mute', recoverMicrophone)
      track.addEventListener('unmute', clearMutedTimer)
    })
    document.addEventListener('visibilitychange', recoverMicrophone)
    window.addEventListener('pageshow', recoverMicrophone)
    window.addEventListener('focus', recoverMicrophone)
    recoverMicrophone()
    return () => {
      tracks.forEach((track) => {
        track.removeEventListener('ended', recoverMicrophone)
        track.removeEventListener('mute', recoverMicrophone)
        track.removeEventListener('unmute', clearMutedTimer)
      })
      clearMutedTimer()
      document.removeEventListener('visibilitychange', recoverMicrophone)
      window.removeEventListener('pageshow', recoverMicrophone)
      window.removeEventListener('focus', recoverMicrophone)
    }
  }, [allowMicrophone, microphoneMuted, signalingReady, localStream, removeTracks, setMedia])

  const openCameraPreview = async (facing: CameraFacing = 'user', exact = false) => {
    if (!cameraAllowed.current || toggling.current.video) return
    toggling.current.video = true
    setBusy((current) => ({ ...current, cam: true }))
    setPreviewOpen(true)
    setError(null)
    const generation = mediaGeneration.current.video
    try {
      const stream = await preview.open(facing, exact)
      if (!stream || generation !== mediaGeneration.current.video || !cameraAllowed.current) return
      setPreviewStream(stream)
      setCameraFacing(stream.getVideoTracks()[0]?.getSettings().facingMode === 'environment' ? 'environment' : facing)
    } catch (e) {
      if (generation !== mediaGeneration.current.video) return
      setPreviewStream(preview.current())
      setError(e instanceof DOMException
        ? exact ? 'Diğer kamera açılamadı veya cihazda bulunamadı.' : 'Kamera izni verilmedi veya kamera kullanılamıyor.'
        : e instanceof Error ? e.message : 'Kamera açılamadı.')
    } finally {
      toggling.current.video = false
      setBusy((current) => ({ ...current, cam: false }))
    }
  }

  const confirmCamera = async () => {
    const stream = preview.current()
    if (!stream || !cameraAllowed.current || toggling.current.video) return
    toggling.current.video = true
    setBusy((current) => ({ ...current, cam: true }))
    setError(null)
    const generation = mediaGeneration.current.video
    let serverEnabled = false
    let transferred: MediaStream | null = null
    try {
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live'))
        throw new Error('Kamera görüntüsü kullanılamıyor. Önizlemeyi yeniden aç.')
      await setMedia(media.current.mic, true)
      serverEnabled = true
      if (generation !== mediaGeneration.current.video || !cameraAllowed.current || preview.current() !== stream) {
        await setMedia(media.current.mic, false)
        serverEnabled = false
        return
      }
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live'))
        throw new Error('Kamera görüntüsü kullanılamıyor. Önizlemeyi yeniden aç.')
      transferred = preview.take()
      if (!transferred) throw new Error('Kamera önizlemesi artık kullanılamıyor.')
      transferred.getTracks().forEach(addTrack)
      media.current = { ...media.current, cam: true }
      setCam(true)
      setPreviewStream(null)
      setPreviewOpen(false)
    } catch (e) {
      if (transferred) {
        removeTracks('video')
        transferred.getTracks().forEach((track) => track.stop())
        setPreviewStream(null)
      }
      let rollbackError: unknown = null
      if (serverEnabled) {
        try { await setMedia(media.current.mic, false) }
        catch (error) { rollbackError = error }
      }
      if (generation === mediaGeneration.current.video || transferred || rollbackError)
        setError(rollbackError instanceof Error
          ? `Kamera kapatılamadı: ${rollbackError.message}`
          : e instanceof Error ? e.message : 'Kamera paylaşılamadı.')
    } finally {
      toggling.current.video = false
      setBusy((current) => ({ ...current, cam: false }))
    }
  }

  const switchCamera = async () => {
    if (toggling.current.video) return
    const next = cameraFacing === 'user' ? 'environment' : 'user'
    if (media.current.cam) {
      const generation = mediaGeneration.current.video
      if (!await toggle('video') || mediaGeneration.current.video !== generation + 1 || !cameraAllowed.current) return
    }
    await openCameraPreview(next, true)
  }

  return {
    mic,
    cam,
    micBusy: busy.mic,
    camBusy: busy.cam,
    error,
    localStream,
    streams,
    peerStates,
    speakingMembers,
    previewOpen,
    previewStream,
    cameraFacing,
    toggleMic: () => { restoreMicrophone.current = false; return toggle('audio') },
    toggleCam: () => { if (media.current.cam) void toggle('video'); else void openCameraPreview() },
    switchCamera: () => void switchCamera(),
    confirmCamera: () => void confirmCamera(),
    cancelCameraPreview,
    stopAllMedia,
    stopCamera,
    resetCall,
    stopMicrophone,
    clearError: () => setError(null),
  }
}
