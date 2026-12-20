import { GAMES, type GameId } from '../lib/games'
import './PrivateTeamGameLobby.css'

type Props = {
  game: Extract<GameId, 'batak' | 'pisti' | 'draw-guess' | 'team-quiz' | 'team-ludo' | 'word-chain'>
  playerCount: number
  canStart: boolean
  connected: boolean
  onStart: () => void
  onClose?: () => void
}

export function PrivateTeamGameLobby({ game, playerCount, canStart, connected, onStart, onClose }: Props) {
  const details = GAMES.find((item) => item.id === game)!
  return <section className="private-team-lobby" aria-labelledby="private-team-lobby-title">
    <div className="private-team-lobby-icon" aria-hidden="true"><span>{details.icon}</span></div>
    <p className="private-team-lobby-eyebrow">ÖZEL ODA · 4 OYUNCU · ÜCRETSİZ</p>
    <h2 id="private-team-lobby-title">{details.name}</h2>
    <p>{details.description}. Oyun başladığında odadaki dört oyuncu iki takıma ayrılır.</p>
    <div className="private-team-lobby-seats" aria-label={`${playerCount} oyuncu hazır`}>
      {Array.from({ length: 4 }, (_, index) =>
        <span key={index} className={index < playerCount ? 'filled' : ''} aria-hidden="true">{index < playerCount ? '✓' : index + 1}</span>)}
    </div>
    <small>{playerCount < 4 ? `${4 - playerCount} oyuncu daha gerekli.` : 'Dört oyuncu hazır.'}</small>
    {canStart && <button type="button" className="primary-button" disabled={!connected || playerCount < 4} onClick={onStart}>
      Oyunu başlat
    </button>}
    {!canStart && <p className="private-team-lobby-wait">Odayı yöneten kişi oyunu başlatınca burada buluşacağız.</p>}
    {onClose && <button type="button" className="secondary-button" onClick={onClose}>Odaya dön</button>}
  </section>
}
