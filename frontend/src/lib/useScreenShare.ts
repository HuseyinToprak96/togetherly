import { useCallback, useEffect, useRef, useState } from 'react'
import { getIceServers } from './api'
import type { Member, ScreenShare } from './types'
import type { ScreenSignalHandler, ScreenSignalPayload } from './useRoom'

type ScreenPeer = {
  pc: RTCPeerConnection
  shareId: string
  stream: MediaStream | null
  pendingCandidates: RTCIceCandidateInit[]
  queue: Promise<void>
}

type Options = {
  enabled: boolean
  me: string | undefined
  share: ScreenShare | null | undefined
  members: Member[]
  getShare: () => ScreenShare | null
  startShare: () => Promise<ScreenShare>
  stopShare: (shareId: string) => Promise<void>
  signal: (to: string, shareId: string, payload: ScreenSignalPayload) => Promise<void>
  onSignal: (handler: ScreenSignalHandler) => () => void
}

export function useScreenShare({ enabled, me, share, members, getShare, startShare, stopShare, signal, onSignal }: Options) {
  const [media, setMedia] = useState<{ shareId: string; stream: MediaStream } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const local = useRef<MediaStream | null>(null)
  const ownShare = useRef<string | null>(null)
  const peers = useRef(new Map<string, ScreenPeer>())
  const iceServers = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }])
  const generation = useRef(0)
  const starting = useRef(false)

  useEffect(() => {
    if (!enabled) return
    void getIceServers().then((servers) => { iceServers.current = servers })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Bağlantı sunucuları alınamadı.'))
  }, [enabled])

  const closePeers = useCallback(() => {
    peers.current.forEach((peer) => peer.pc.close())
    peers.current.clear()
  }, [])

  const stopLocal = useCallback(() => {
    local.current?.getTracks().forEach((track) => track.stop())
    local.current = null
    ownShare.current = null
    closePeers()
    setMedia(null)
  }, [closePeers])

  useEffect(() => () => {
    generation.current++
    local.current?.getTracks().forEach((track) => track.stop())
    closePeers()
  }, [closePeers])

  useEffect(() => {
    if (enabled) return
    generation.current++
    // Stop captured tracks and clear their displayed stream as one operation.
    // oxlint-disable-next-line react/set-state-in-effect
    stopLocal()
  }, [enabled, stopLocal])

  useEffect(() => {
    const connected = new Set(members.map((member) => member.connectionId))
    for (const [id, peer] of peers.current) {
      if (!connected.has(id)) {
        peer.pc.close()
        peers.current.delete(id)
      }
    }
  }, [members])

  const send = useCallback((to: string, shareId: string, payload: ScreenSignalPayload) => {
    void signal(to, shareId, payload).catch((reason: unknown) => {
      if (getShare()?.shareId === shareId)
        setError(reason instanceof Error ? reason.message : 'Ekran paylaşımı bağlantısı kurulamadı.')
    })
  }, [getShare, signal])

  const createPeer = useCallback((id: string, shareId: string) => {
    const pc = new RTCPeerConnection({ iceServers: iceServers.current })
    const peer: ScreenPeer = { pc, shareId, stream: null, pendingCandidates: [], queue: Promise.resolve() }
    peers.current.set(id, peer)
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && getShare()?.shareId === shareId && peers.current.get(id) === peer)
        send(id, shareId, { candidate: candidate.toJSON() })
    }
    pc.ontrack = ({ track, streams: [incoming] }) => {
      if (getShare()?.shareId !== shareId || peers.current.get(id) !== peer) return
      peer.stream ??= incoming ?? new MediaStream()
      if (!peer.stream.getTracks().includes(track)) peer.stream.addTrack(track)
      setMedia({ shareId, stream: peer.stream })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && peers.current.get(id) === peer)
        setError('Ekran paylaşımı bağlantısı kesildi. Paylaşımı yeniden başlatmayı deneyin.')
    }
    return peer
  }, [getShare, send])

  useEffect(() => {
    if (!enabled || !me) return
    return onSignal((from, shareId, payload) => {
      const current = getShare()
      if (!current || current.shareId !== shareId) return
      const presenting = current.connectionId === me
      if (presenting && payload.ready) {
        const source = local.current
        if (!source) return
        peers.current.get(from)?.pc.close()
        const peer = createPeer(from, shareId)
        source.getTracks().forEach((track) => peer.pc.addTrack(track, source))
        peer.queue = peer.queue.then(async () => {
          await peer.pc.setLocalDescription(await peer.pc.createOffer())
          if (peer.pc.localDescription) send(from, shareId, { description: peer.pc.localDescription.toJSON() })
        }).catch((reason: unknown) => {
          if (getShare()?.shareId === shareId && peers.current.get(from) === peer)
            setError(reason instanceof Error ? reason.message : 'Ekran paylaşımı başlatılamadı.')
        })
        return
      }
      if ((!presenting && from !== current.connectionId) || payload.ready) return
      const peer = peers.current.get(from) ?? (presenting ? null : createPeer(from, shareId))
      if (!peer) return
      peer.queue = peer.queue.then(async () => {
        if (payload.description) {
          await peer.pc.setRemoteDescription(payload.description)
          for (const candidate of peer.pendingCandidates.splice(0)) await peer.pc.addIceCandidate(candidate)
          if (payload.description.type === 'offer') {
            await peer.pc.setLocalDescription(await peer.pc.createAnswer())
            if (peer.pc.localDescription) send(from, shareId, { description: peer.pc.localDescription.toJSON() })
          }
        } else if (payload.candidate) {
          if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(payload.candidate)
          else peer.pendingCandidates.push(payload.candidate)
        }
      }).catch((reason: unknown) => {
        if (getShare()?.shareId === shareId && peers.current.get(from) === peer)
          setError(reason instanceof Error ? reason.message : 'Ekran paylaşımı bağlantısı kurulamadı.')
      })
    })
  }, [enabled, me, onSignal, getShare, createPeer, send])

  useEffect(() => {
    const currentShare = getShare()
    for (const [id, peer] of peers.current) {
      if (peer.shareId !== currentShare?.shareId) {
        peer.pc.close()
        peers.current.delete(id)
      }
    }
    if (ownShare.current && currentShare?.shareId !== ownShare.current) {
      generation.current++
      // The server ended this share; stop its tracks before clearing the display.
      // oxlint-disable-next-line react/set-state-in-effect
      stopLocal()
    } else if (!currentShare) {
      // A remotely ended share must no longer expose its received stream.
      // oxlint-disable-next-line react/set-state-in-effect
      setMedia(null)
    }
    if (enabled && me && share && share.shareId === currentShare?.shareId && share.connectionId !== me)
      send(share.connectionId, share.shareId, { ready: true })
  }, [enabled, me, share, getShare, send, stopLocal])

  const start = async () => {
    if (!enabled || starting.current || getShare()) return
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Bu tarayıcı ekran paylaşımını desteklemiyor veya site HTTPS üzerinden açılmamış.')
      return
    }
    starting.current = true
    setBusy(true)
    setError(null)
    const currentGeneration = generation.current
    let captured: MediaStream | null = null
    try {
      captured = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      const video = captured.getVideoTracks()[0]
      if (!video || video.readyState !== 'live') throw new Error('Paylaşılacak ekran alınamadı.')
      if (currentGeneration !== generation.current) {
        captured.getTracks().forEach((track) => track.stop())
        return
      }
      if (getShare()) {
        captured.getTracks().forEach((track) => track.stop())
        setError('Odada zaten bir ekran paylaşılıyor.')
        return
      }
      local.current = captured
      const started = await startShare()
      if (currentGeneration !== generation.current || video.readyState !== 'live' || getShare()?.shareId !== started.shareId) {
        captured.getTracks().forEach((track) => track.stop())
        local.current = null
        if (getShare()?.shareId === started.shareId) await stopShare(started.shareId)
        return
      }
      ownShare.current = started.shareId
      setMedia({ shareId: started.shareId, stream: captured })
      video.onended = () => {
        stopLocal()
        if (getShare()?.shareId !== started.shareId) return
        void stopShare(started.shareId).catch((reason: unknown) =>
          setError(reason instanceof Error ? reason.message : 'Ekran paylaşımı durdurulamadı.'))
      }
    } catch (reason) {
      captured?.getTracks().forEach((track) => track.stop())
      local.current = null
      const current = getShare()
      let cleanupError: unknown = null
      if (current && current.connectionId === me) {
        try { await stopShare(current.shareId) }
        catch (error) { cleanupError = error }
      }
      if (!current || current.connectionId === me) closePeers()
      const message = reason instanceof Error ? reason.message : 'Ekran paylaşımı başlatılamadı.'
      setError(cleanupError instanceof Error ? `${message} Paylaşım durdurulamadı: ${cleanupError.message}` : message)
    } finally {
      starting.current = false
      setBusy(false)
    }
  }

  const stop = async () => {
    const current = getShare()
    if (!current || busy) return
    setBusy(true)
    setError(null)
    if (current.connectionId === me) stopLocal()
    try { await stopShare(current.shareId) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Ekran paylaşımı durdurulamadı.') }
    finally { setBusy(false) }
  }

  return { stream: media && media.shareId === share?.shareId ? media.stream : null, busy, error, start, stop, clearError: () => setError(null) }
}
