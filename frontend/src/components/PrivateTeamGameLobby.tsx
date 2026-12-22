import { GAMES, type GameId } from '../lib/games'
import type { TeamGamePairQueue } from '../lib/types'
import { PublicGameParticipation } from './PublicGameParticipation'
import './PrivateTeamGameLobby.css'

type Props = {
  game: Extract<GameId, 'batak' | 'pisti' | 'draw-guess' | 'team-quiz' | 'team-ludo' | 'word-chain'>
  playerCount: number
  isPublic?: boolean
  publicGameParticipantAccountIds?: string[]
  canStart: boolean
  connected: boolean
  onStart: () => void
  onSetPublicGameParticipation?: (participate: boolean) => Promise<void | undefined>
  onClose?: () => void
  pairMode?: boolean
  directPairMode?: boolean
  flexiblePisti?: boolean
  pairQueue?: TeamGamePairQueue | null
  myAccountId?: string | null
  onPairConsent?: (consent: boolean) => Promise<void | undefined>
  flagActive?: boolean
  flagFee?: number | null
  onPostFlag?: (expectedPrice: number) => Promise<void | undefined>
  onCancelFlag?: () => Promise<void | undefined>
}

export function PrivateTeamGameLobby({
  game, playerCount, canStart, connected, onStart, onClose, pairMode = false, pairQueue, myAccountId,
  onPairConsent, flagActive = false, flagFee, onPostFlag, onCancelFlag, directPairMode = false,
  isPublic = false, publicGameParticipantAccountIds = [], onSetPublicGameParticipation, flexiblePisti = false,
}: Props) {
  const details = GAMES.find((item) => item.id === game)!
  const consented = pairQueue?.consentedPlayerIds ?? []
  const hasConsented = Boolean(myAccountId && consented.includes(myAccountId))
  return <section className="private-team-lobby" aria-labelledby="private-team-lobby-title">
    <div className="private-team-lobby-icon" aria-hidden="true"><span>{details.icon}</span></div>
    <p className="private-team-lobby-eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME' : flexiblePisti ? '2 VEYA 4 OYUNCU' : directPairMode ? '2 OYUNCU' : 'GRUP ODASI · 4 OYUNCU'}</p>
    <h2 id="private-team-lobby-title">{details.name}</h2>
    <p>{details.description}. {pairMode
      ? 'İkiniz de onaylayınca aynı oyunu seçmiş başka bir ikili odayla eşleşeceksiniz.'
      : flexiblePisti ? 'İki kişi karşılıklı veya dört kişi iki takım halinde oynayabilir.' :
        directPairMode ? 'İki oyuncu doğrudan karşılıklı oynayacak.' : 'Oyun başladığında odadaki dört oyuncu iki takıma ayrılır.'}</p>
    <div className="private-team-lobby-seats" aria-label={`${playerCount} oyuncu hazır`}>
      {Array.from({ length: pairMode || directPairMode && !flexiblePisti ? 2 : 4 }, (_, index) =>
        <span key={index} className={index < playerCount ? 'filled' : ''} aria-hidden="true">{index < playerCount ? '✓' : index + 1}</span>)}
    </div>
    <small>{pairMode
      ? playerCount < 2 ? `${2 - playerCount} oyuncu daha gerekli.` : 'İkiniz de odadasınız.'
      : flexiblePisti
        ? playerCount === 2 || playerCount === 4 ? `${playerCount} oyuncu hazır.` : 'Oynamak için iki veya dört oyuncu gerekli.'
      : directPairMode
        ? playerCount < 2 ? `${2 - playerCount} oyuncu daha gerekli.` : 'İki oyuncu hazır.'
        : playerCount < 4 ? `${4 - playerCount} oyuncu daha gerekli.` : 'Dört oyuncu hazır.'}</small>
    {isPublic && !pairMode && onSetPublicGameParticipation && <PublicGameParticipation
      participantAccountIds={publicGameParticipantAccountIds}
      myAccountId={myAccountId}
      maxPlayers={directPairMode && !flexiblePisti ? 2 : 4}
      connected={connected}
      onChange={onSetPublicGameParticipation}
    />}
    {pairMode && onPairConsent && <div className="team-game-pair-consent">
      <p role="status" aria-live="polite">
        {consented.length === 2 ? 'İkiniz de onayladınız; karşı oda aranıyor.' :
          consented.length === 1 ? 'Bir oyuncu onayladı; diğer oyuncunun onayı bekleniyor.' :
            'İki oyuncunun da eşleşmeyi onaylaması gerekir.'}
      </p>
      <button type="button" className={hasConsented ? 'secondary-button' : 'primary-button'}
        disabled={!connected || playerCount !== 2}
        onClick={() => void onPairConsent(!hasConsented)}>
        {hasConsented ? 'Onayı geri al' : 'Eşleşmeye katıl · Ücretsiz'}
      </button>
    </div>}
    {!pairMode && canStart && <button type="button" className="primary-button" disabled={!connected || (flexiblePisti ? playerCount !== 2 && playerCount !== 4 : playerCount < (directPairMode ? 2 : 4))} onClick={onStart}>
      Oyunu başlat
    </button>}
    {!pairMode && !canStart && <p className="private-team-lobby-wait">Odayı yöneten kişi oyunu başlatınca burada buluşacağız.</p>}
    {onPostFlag && onCancelFlag && <div className="private-team-lobby-flag">
      {flagActive
        ? <button type="button" className="secondary-button" disabled={!connected} onClick={() => void onCancelFlag()}>Bayrağı kaldır</button>
        : <button type="button" className="primary-button" disabled={!connected || typeof flagFee !== 'number'}
          onClick={() => {
            if (typeof flagFee !== 'number') return
            if (flagFee > 0 && !window.confirm(`Eşleşme bayrağı için ${flagFee} Altın ödenecek. Bayrak kaldırılırsa ücret iade edilmeyecek. Devam edilsin mi?`)) return
            void onPostFlag(flagFee)
          }}>
          {typeof flagFee !== 'number' ? 'Bayrak ücreti yükleniyor…' : flagFee > 0 ? `Eşleşme bayrağı gönder (${flagFee} Altın)` : 'Eşleşme bayrağı gönder'}
        </button>}
    </div>}
    {onClose && <button type="button" className="secondary-button" onClick={onClose}>Odaya dön</button>}
  </section>
}
