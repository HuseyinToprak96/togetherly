import { useEffect, useState } from 'react'
import { GAMES, type GameId } from '../lib/games'
import type { Member, TeamGamePairQueue, TeamGamePairTable } from '../lib/types'
import { Avatar } from '../lib/Avatar'
import { PublicGameParticipation } from './PublicGameParticipation'
import './PrivateTeamGameLobby.css'

type Props = {
  game: Extract<GameId, 'batak' | 'pisti' | 'draw-guess' | 'team-quiz' | 'team-ludo' | 'word-chain'>
  playerCount: number
  members?: Member[]
  isPublic?: boolean
  publicGameParticipantAccountIds?: string[]
  canStart: boolean
  connected: boolean
  onStart: () => void
  onSetPublicGameParticipation?: (participate: boolean) => Promise<void | undefined>
  onClose?: () => void
  pairMode?: boolean
  allowDirectPairPlay?: boolean
  directPairMode?: boolean
  flexiblePisti?: boolean
  supportsThreePlayers?: boolean
  autoStartPisti?: boolean
  pistiStartAt?: number | null
  pairQueue?: TeamGamePairQueue | null
  myAccountId?: string | null
  onPairConsent?: (consent: boolean) => Promise<void | undefined>
  pairTable?: TeamGamePairTable | null
  onPairReady?: (ready: boolean) => Promise<void | undefined>
  onPairRematch?: () => Promise<void | undefined>
  serverOffset?: number
  flagActive?: boolean
  flagFee?: number | null
  onPostFlag?: (expectedPrice: number) => Promise<void | undefined>
  onCancelFlag?: () => Promise<void | undefined>
}

export function PrivateTeamGameLobby({
  game, playerCount, members = [], canStart, connected, onStart, onClose, pairMode = false, allowDirectPairPlay = false,
  pairQueue, myAccountId,
  onPairConsent, flagActive = false, flagFee, onPostFlag, onCancelFlag, directPairMode = false,
  isPublic = false, publicGameParticipantAccountIds = [], onSetPublicGameParticipation, flexiblePisti = false,
  supportsThreePlayers = false, autoStartPisti = false, pistiStartAt = null,
  pairTable = null, onPairReady, onPairRematch, serverOffset = 0,
}: Props) {
  const [serverNow, setServerNow] = useState(() => Date.now() + serverOffset)
  const pairTableId = pairTable?.id
  const pairTableStarted = pairTable?.started
  useEffect(() => {
    if ((!pairTableId || pairTableStarted) && pistiStartAt == null) return
    const update = () => setServerNow(Date.now() + serverOffset)
    update()
    const interval = window.setInterval(update, 250)
    return () => window.clearInterval(interval)
  }, [pairTableId, pairTableStarted, pistiStartAt, serverOffset])
  const details = GAMES.find((item) => item.id === game)!
  const consented = pairQueue?.consentedPlayerIds ?? []
  const hasConsented = Boolean(myAccountId && consented.includes(myAccountId))
  const hasReady = Boolean(myAccountId && pairTable?.readyPlayerIds.includes(myAccountId))
  const myRoomIndex = pairTable?.rooms.findIndex((room) =>
    room.members.some((member) => member.accountId === myAccountId)) ?? -1
  const myTeamWins = myRoomIndex >= 0 ? pairTable?.roundWins[myRoomIndex] ?? 0 : 0
  const opponentTeamWins = myRoomIndex >= 0 ? pairTable?.roundWins[1 - myRoomIndex] ?? 0 : 0
  const rematchSeconds = pairTable
    ? Math.max(0, Math.ceil((pairTable.rematchAvailableAt - serverNow) / 1000))
    : 0
  const pistiCountdown = pistiStartAt == null
    ? null
    : Math.max(0, Math.ceil((pistiStartAt - serverNow) / 1000))
  const pistiPlayerCountValid = playerCount === 2 || playerCount === 4 || supportsThreePlayers && playerCount === 3
  const cardGame = game === 'pisti' || game === 'batak'
  const seats = pairMode ? 2 : 4
  const selectedMembers = isPublic
    ? publicGameParticipantAccountIds.map((id) => members.find((member) => member.accountId === id))
    : Array.from(new Map(members.filter((member) => member.accountId).map((member) => [member.accountId, member])).values())
  return <section className={`private-team-lobby${cardGame ? ' card-game-lobby' : ''}`} aria-labelledby="private-team-lobby-title">
    {cardGame ? <header className="card-game-lobby-header">
      <div><p className="private-team-lobby-eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME' :
        supportsThreePlayers ? '2, 3 VEYA 4 OYUNCU' : 'OYUN MASASI'}</p>
        <h2 id="private-team-lobby-title">{details.name}</h2><span>Oyuncular bekleniyor</span></div>
      <div className="card-game-lobby-count"><strong>{playerCount}<small> / {seats}</small></strong><span>OYUNCU</span></div>
    </header> : <>
    <div className="private-team-lobby-icon" aria-hidden="true"><span>{details.icon}</span></div>
    <p className="private-team-lobby-eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME' : supportsThreePlayers ? '2, 3 VEYA 4 OYUNCU' :
      flexiblePisti ? '2 VEYA 4 OYUNCU' : directPairMode ? '2 OYUNCU' : 'GRUP ODASI · 4 OYUNCU'}</p>
    <h2 id="private-team-lobby-title">{details.name}</h2>
    <p>{details.description}. {pairMode
      ? allowDirectPairPlay
        ? 'Başka bir ikili odayla eşleşebilir veya bu odada bire bir oynayabilirsiniz.'
        : 'İkiniz de onaylayınca aynı oyunu seçmiş başka bir ikili odayla eşleşeceksiniz.'
      : supportsThreePlayers ? 'İki kişi karşılıklı, üç kişi bireysel veya dört kişi iki takım halinde oynayabilir.' :
        flexiblePisti ? 'İki kişi karşılıklı veya dört kişi iki takım halinde oynayabilir.' :
        directPairMode ? 'İki oyuncu doğrudan karşılıklı oynayacak.' : 'Oyun başladığında odadaki dört oyuncu iki takıma ayrılır.'}</p>
    </>}
    {cardGame && <div className="card-game-lobby-table" aria-label={`${details.name} bekleme masası`}>
      <div className="card-game-lobby-players">
        {Array.from({ length: seats }, (_, index) => {
          const member = selectedMembers[index]
          const filled = index < playerCount
          return <div key={index} className={`card-game-lobby-player${filled ? ' is-ready' : ''}`}>
            {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="card-game-lobby-avatar" /> :
              <span className="card-game-lobby-avatar card-game-lobby-placeholder" aria-hidden="true">{filled ? '✓' : '+'}</span>}
            <span><strong>{member?.displayName ?? (filled ? 'Oyuncu' : 'Boş koltuk')}</strong>
              <small>{filled ? (pairMode ? 'Oda üyesi' : 'Katıldı') : 'Oyuncu bekleniyor'}</small></span>
          </div>
        })}
      </div>
      <div className="card-game-lobby-center" aria-hidden="true">
        <span className="card-game-lobby-card">♠</span><span className="card-game-lobby-card">♥</span>
        <strong>{game === 'pisti' ? 'PİŞTİ' : 'BATAK'}</strong>
        <small>♠ &nbsp; ♥ &nbsp; ♦ &nbsp; ♣</small>
      </div>
    </div>}
    {!cardGame && <>
    <div className="private-team-lobby-seats" aria-label={`${playerCount} oyuncu hazır`}>
      {Array.from({ length: pairMode || directPairMode && !flexiblePisti ? 2 : 4 }, (_, index) =>
        <span key={index} className={index < playerCount ? 'filled' : ''} aria-hidden="true">{index < playerCount ? '✓' : index + 1}</span>)}
    </div>
    <small>{pairMode
      ? playerCount < 2 ? `${2 - playerCount} oyuncu daha gerekli.` : 'İkiniz de odadasınız.'
      : flexiblePisti
        ? pistiPlayerCountValid ? `${playerCount} oyuncu hazır.` : supportsThreePlayers ? 'Oynamak için iki, üç veya dört oyuncu gerekli.' : 'Oynamak için iki veya dört oyuncu gerekli.'
      : directPairMode
        ? playerCount < 2 ? `${2 - playerCount} oyuncu daha gerekli.` : 'İki oyuncu hazır.'
        : playerCount < 4 ? `${4 - playerCount} oyuncu daha gerekli.` : 'Dört oyuncu hazır.'}</small>
    </>}
    {isPublic && !pairMode && onSetPublicGameParticipation && <PublicGameParticipation
      participantAccountIds={publicGameParticipantAccountIds}
      myAccountId={myAccountId}
      maxPlayers={directPairMode && !flexiblePisti ? 2 : 4}
      connected={connected}
      onChange={onSetPublicGameParticipation}
    />}
    {autoStartPisti && <p className="team-game-pair-consent" role="status" aria-live="polite">
      {pistiCountdown != null
        ? `Pişti ${pistiCountdown} saniye içinde başlayacak. Bu sırada üçüncü veya dördüncü oyuncu katılabilir.`
        : playerCount < 2
          ? 'İki oyuncu hazır olduğunda 10 saniyelik katılım süresi başlayacak.'
          : 'Pişti başlamak üzere.'}
    </p>}
    {pairMode && onPairConsent && <div className="team-game-pair-consent">
      <p role="status" aria-live="polite">
        {pairTable?.matchFinished
          ? `${myTeamWins > opponentTeamWins ? 'Senin takımın' : 'Rakip takım'} maçı kazandı!`
          : pairTable?.started ? 'Oyun başladı!' :
          pairTable?.countdown ? `Tüm oyuncular hazır · ${pairTable.countdown}` :
          pairTable ? hasReady ? `Tur ${pairTable.roundNumber} için hazırsın · diğer oyuncular bekleniyor.` :
            `Tur ${pairTable.roundNumber} · tüm oyuncular Başla demeli.` :
          consented.length === 2 ? 'İkiniz de onayladınız; karşı oda aranıyor.' :
          consented.length === 1 ? 'Bir oyuncu onayladı; diğer oyuncunun onayı bekleniyor.' :
            'İki oyuncunun da eşleşmeyi onaylaması gerekir.'}
      </p>
      {pairTable ? <>
        <p className="team-game-pair-series" role="status">
          Maç {pairTable.roundNumber}. tur · {myTeamWins} - {opponentTeamWins} tur galibiyeti
        </p>
        {pairTable.rooms.map((room, roomIndex) => <div className="team-game-pair-room" key={room.roomId}>
          <strong>{roomIndex === 0 ? 'Senin tarafın' : 'Rakip taraf'}</strong>
          <div className="team-game-pair-members">
            {room.members.map((member) => <span key={member.accountId}
              className={pairTable.readyPlayerIds.includes(member.accountId) ? 'is-ready' : ''}>
              {member.displayName}{pairTable.readyPlayerIds.includes(member.accountId) ? ' · Hazır' : ''}
            </span>)}
          </div>
        </div>)}
        <button type="button" className={hasReady ? 'secondary-button' : 'primary-button'}
          disabled={!connected || pairTable.started || pairTable.matchFinished || pairTable.countdown !== null ||
            !pairTable.players.some((player) => player.accountId === myAccountId)}
          onClick={() => void onPairReady?.(!hasReady)}>
          {pairTable.matchFinished ? 'Maç tamamlandı' : pairTable.started ? 'Oyun başladı' : pairTable.countdown !== null ? `${pairTable.countdown}...` :
            hasReady ? 'Hazırlığı geri al' : 'Başla'}
        </button>
        {!pairTable.started && onPairRematch && <button type="button" className="secondary-button"
          disabled={!connected || rematchSeconds > 0 || pairTable.countdown !== null}
          onClick={() => void onPairRematch()}>
          {rematchSeconds > 0 ? `Yeni rakip ara · ${rematchSeconds} sn` : pairTable.matchFinished ? 'Yeni rakip ara' : 'Tekrar eşleş'}
        </button>}
      </> : <button type="button" className={hasConsented ? 'secondary-button' : 'primary-button'}
          disabled={!connected || playerCount !== 2}
          onClick={() => void onPairConsent(!hasConsented)}>
          {hasConsented ? 'Onayı geri al' : 'Eşleşmeye katıl · Ücretsiz'}
        </button>}
      {allowDirectPairPlay && !pairTable && <button type="button" className="secondary-button"
        disabled={!connected || playerCount !== 2} onClick={onStart}>
        Bu odada 1'e 1 oyna
      </button>}
    </div>}
    {!pairMode && canStart && <button type="button" className="primary-button" disabled={!connected || (flexiblePisti ? !pistiPlayerCountValid : playerCount < (directPairMode ? 2 : 4))} onClick={onStart}>
      Oyunu başlat
    </button>}
    {!pairMode && !canStart && !autoStartPisti && <p className="private-team-lobby-wait">Odayı yöneten kişi oyunu başlatınca burada buluşacağız.</p>}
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
