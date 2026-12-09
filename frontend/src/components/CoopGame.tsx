import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { GamePlayerState, GamePlayerUpdate, Member } from '../lib/types'
import type { GamePlayerHandler } from '../lib/useRoom'
import { COOP_GAME_HEIGHT, COOP_GAME_PLATFORMS, COOP_GAME_WIDTH, initialCoopPlayer, stepCoopPlayer } from '../lib/coopGame'

type Props = {
  members: Member[]
  me: string
  onPlayer: (handler: GamePlayerHandler) => () => void
  sendPlayer: (state: GamePlayerUpdate) => Promise<void | undefined>
  onClose: () => void
}

type Input = { left: boolean; right: boolean; jump: boolean }
type Player = GamePlayerUpdate

export function CoopGame({ members, me, onPlayer, sendPlayer, onClose }: Props) {
  const playerIndex = Math.max(0, members.findIndex((member) => member.connectionId === me))
  const otherMember = members.find((member) => member.connectionId !== me)
  const isEmber = playerIndex === 0
  const playerRef = useRef<Player>(initialCoopPlayer(playerIndex))
  const otherRef = useRef<GamePlayerState | null>(null)
  const inputRef = useRef<Input>({ left: false, right: false, jump: false })
  const [player, setPlayer] = useState<Player>(() => initialCoopPlayer(playerIndex))
  const [other, setOther] = useState<GamePlayerState | null>(null)
  const [message, setMessage] = useState('İki kişi de hazır olunca parkur başlayacak.')

  useEffect(() => {
    otherRef.current = null
  }, [otherMember?.connectionId])

  useEffect(() => onPlayer((state) => {
    if (state.connectionId !== otherMember?.connectionId) return
    otherRef.current = state
    setOther(state)
  }), [onPlayer, otherMember?.connectionId])
  const currentOther = other?.connectionId === otherMember?.connectionId ? other : null

  useEffect(() => {
    let frame = 0
    let lastFrameAt = performance.now()
    let lastPublishedAt = 0
    let lastRenderedAt = 0

    const publish = (state: Player) => {
      void sendPlayer(state).catch(() => undefined)
    }

    const animate = (now: number) => {
      const dt = Math.min((now - lastFrameAt) / 1000, 0.04)
      lastFrameAt = now
      const current = playerRef.current
      const remote = otherRef.current
      const bothReady = members.length === 2 && current.ready && remote?.ready === true

      if (bothReady && !current.won && remote) {
        const result = stepCoopPlayer(current, remote, dt, inputRef.current, isEmber, playerIndex)
        playerRef.current = result.player
        if (result.died) setMessage('Dikkat! Başlangıca döndün; birlikte devam edin.')
        else if (result.player.won) setMessage('Harika! İkiniz de geçidi aştınız.')
        else if (result.player.gateUnlocked) setMessage('Geçit açıldı! İkiniz de çıkışa ulaşın.')
        else setMessage('Aynı anda kendi renkli düğmenize basın.')
      }

      if (now - lastRenderedAt > 35) {
        setPlayer({ ...playerRef.current })
        setOther(otherRef.current)
        lastRenderedAt = now
      }
      if (members.length === 2 && current.ready && now - lastPublishedAt > (bothReady ? 50 : 500)) {
        publish(playerRef.current)
        lastPublishedAt = now
      }
      frame = requestAnimationFrame(animate)
    }

    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [isEmber, members.length, playerIndex, sendPlayer])

  const start = () => {
    const next = { ...playerRef.current, ready: true }
    playerRef.current = next
    setPlayer(next)
    setMessage(currentOther?.ready ? 'Başlayın! İki düğmeye aynı anda basıp çıkışa ulaşın.' : 'Hazırsın. Diğer oyuncu bekleniyor…')
    void sendPlayer(next).catch(() => undefined)
  }

  const handleKey = (event: KeyboardEvent<HTMLDivElement>, pressed: boolean) => {
    const key = event.key.toLowerCase()
    const controls = isEmber
      ? { left: 'a', right: 'd', jump: 'w' }
      : { left: 'arrowleft', right: 'arrowright', jump: 'arrowup' }
    if (key === controls.left || key === controls.right || key === controls.jump) {
      event.preventDefault()
      if (key === controls.left) inputRef.current.left = pressed
      if (key === controls.right) inputRef.current.right = pressed
      if (key === controls.jump) inputRef.current.jump = pressed
    }
  }

  const setTouchInput = (event: PointerEvent<HTMLButtonElement>, action: keyof Input, pressed: boolean) => {
    event.preventDefault()
    inputRef.current[action] = pressed
  }

  const remotePlayer = currentOther ?? {
    ...initialCoopPlayer(playerIndex === 0 ? 1 : 0),
    connectionId: otherMember?.connectionId ?? '',
    updatedAt: 0,
  }
  const bothReady = members.length === 2 && player.ready && currentOther?.ready === true
  const won = player.won && currentOther?.won === true
  const displayMessage = members.length < 2 ? 'Arkadaşının odaya katılması bekleniyor.' : message

  return (
    <section className="coop-game" aria-label="İki kişilik özel oda oyunu">
      <header className="coop-game-heading">
        <div>
          <p className="eyebrow">ÖZEL ODA · 2 OYUNCU</p>
          <h2>İkili Element Parkuru</h2>
          <p>Kor ve Akış birlikte düğmelere basıp geçitten çıkmalı.</p>
        </div>
        <span className={`coop-game-status${bothReady ? ' is-playing' : ''}`} role="status">
          {won ? 'Tamamlandı' : bothReady ? 'Canlı oyun' : members.length < 2 ? 'Oyuncu bekleniyor' : 'Hazırlık'}
        </span>
        <button className="ghost-button" onClick={onClose}>Kapat</button>
      </header>

      <div
        className="coop-game-stage"
        role="application"
        aria-label={`Oyun alanı. Sen ${isEmber ? 'Kor' : 'Akış'} karakterisin. ${isEmber ? 'A ve D ile hareket et, W ile zıpla.' : 'Sol ve sağ oklarla hareket et, yukarı okla zıpla.'}`}
        tabIndex={0}
        onKeyDown={(event) => handleKey(event, true)}
        onKeyUp={(event) => handleKey(event, false)}
        onBlur={() => { inputRef.current = { left: false, right: false, jump: false } }}
      >
        <div className="coop-game-stars" aria-hidden="true" />
        <div className="coop-game-hazard coop-game-lava" aria-label="Kor havuzu" />
        <div className="coop-game-hazard coop-game-water" aria-label="Akış havuzu" />
        {COOP_GAME_PLATFORMS.map((platform, index) => (
          <div
            aria-hidden="true"
            className="coop-game-platform"
            key={index}
            style={{ left: `${platform.left / COOP_GAME_WIDTH * 100}%`, top: `${platform.top / COOP_GAME_HEIGHT * 100}%`, width: `${(platform.right - platform.left) / COOP_GAME_WIDTH * 100}%` }}
          />
        ))}
        <div className={`coop-game-switch coop-game-switch-ember${player.gateUnlocked || currentOther?.gateUnlocked ? ' active' : ''}`} aria-hidden="true">K</div>
        <div className={`coop-game-switch coop-game-switch-flow${player.gateUnlocked || currentOther?.gateUnlocked ? ' active' : ''}`} aria-hidden="true">A</div>
        <div className={`coop-game-gate${player.gateUnlocked || currentOther?.gateUnlocked ? ' open' : ''}`} aria-hidden="true" />
        <div className="coop-game-exit" aria-hidden="true">✦</div>
        <div className={`coop-game-character coop-game-character-ember${isEmber ? ' is-you' : ''}`} style={{ left: `${player.x / COOP_GAME_WIDTH * 100}%`, top: `${player.y / COOP_GAME_HEIGHT * 100}%` }}>
          <span>K</span><small>{isEmber ? 'Sen · Kor' : 'Kor'}</small>
        </div>
        <div className={`coop-game-character coop-game-character-flow${!isEmber ? ' is-you' : ''}`} style={{ left: `${remotePlayer.x / COOP_GAME_WIDTH * 100}%`, top: `${remotePlayer.y / COOP_GAME_HEIGHT * 100}%` }}>
          <span>A</span><small>{!isEmber ? 'Sen · Akış' : 'Akış'}</small>
        </div>
        {!bothReady && (
          <div className="coop-game-overlay">
            <strong>{members.length < 2 ? 'Arkadaşın bekleniyor' : 'Birlikte oynamaya hazır mısın?'}</strong>
            <span>{displayMessage}</span>
          </div>
        )}
        {won && <div className="coop-game-win" role="status">Takım çalışması! Parkuru tamamladınız ✦</div>}
      </div>

      <div className="coop-game-footer">
        <p>{displayMessage}</p>
        {!player.ready && (
          <button className="primary-button" disabled={members.length !== 2} onClick={start}>
            {members.length === 2 ? 'Hazırım' : 'İkinci oyuncu bekleniyor'}
          </button>
        )}
      </div>
      <div className="coop-game-controls" aria-label="Dokunmatik oyun kontrolleri">
        <span>{isEmber ? 'Kor · A / D / W' : 'Akış · ← / → / ↑'}</span>
        <div>
          {(['left', 'right', 'jump'] as const).map((action) => (
            <button
              aria-label={action === 'left' ? 'Sola git' : action === 'right' ? 'Sağa git' : 'Zıpla'}
              className={action === 'jump' ? 'jump-control' : ''}
              key={action}
              onContextMenu={(event) => event.preventDefault()}
              onPointerCancel={(event) => setTouchInput(event, action, false)}
              onPointerDown={(event) => setTouchInput(event, action, true)}
              onPointerLeave={(event) => setTouchInput(event, action, false)}
              onPointerUp={(event) => setTouchInput(event, action, false)}
              type="button"
            >
              {action === 'left' ? '←' : action === 'right' ? '→' : '↑'}
            </button>
          ))}
        </div>
        <small>{won ? 'Yeniden oynamak için odadan çıkıp tekrar katılın.' : 'Bilgisayarda oyun alanına tıklayıp kendi tuşlarını kullan.'}</small>
      </div>
    </section>
  )
}
