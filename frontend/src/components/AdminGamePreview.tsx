import { useState } from 'react'
import { Backgammon } from './Backgammon'
import { BatakTable, type BatakTableView } from './BatakTable'
import { CoopGame } from './CoopGame'
import { ColorTurnTable } from './ColorTurnTable'
import { DrawGuessTable, type DrawGuessView } from './DrawGuessTable'
import { MemoryMatch } from './MemoryMatch'
import { Okey101Table } from './Okey101Table'
import { TabooGame } from './TabooGame'
import { TeamLudoTable, type TeamLudoView } from './TeamLudoTable'
import { TeamPistiTable, type PistiView } from './TeamPistiTable'
import { TeamQuizTable, type TeamQuizView } from './TeamQuizTable'
import { WordChainTable, type WordChainView } from './WordChainTable'
import type { GameId } from '../lib/games'
import type { BackgammonState, ColorTurnCard, ColorTurnView, GamePlayerState, Member, MemoryMatchState, Okey101Color, Okey101State, TabooPlayer, TabooState } from '../lib/types'
import { initialCoopPlayer } from '../lib/coopGame'
import './AdminControlRoom.css'

const members: Member[] = ['Deniz', 'Ece', 'Can', 'Ada'].map((displayName, index) => ({
  accountId: `preview-${index}`, connectionId: `preview-${index}`, displayName,
  mic: false, cam: false, isHost: index === 0, seatIndex: index,
}))
const ids = members.map((member) => member.accountId!)
const initialColorTurnHands: ColorTurnCard[][] = [
  [{ id: 1, color: 'red', kind: 'number', number: 3 }, { id: 2, color: 'yellow', kind: 'number', number: 7 },
    { id: 3, color: null, kind: 'wild' }, { id: 4, color: 'green', kind: 'reverse' }],
  [{ id: 5, color: 'blue', kind: 'skip' }, { id: 6, color: 'blue', kind: 'number', number: 6 }],
  [{ id: 7, color: 'yellow', kind: 'skip' }, { id: 8, color: 'blue', kind: 'draw-two' }, { id: 9, color: 'red', kind: 'number', number: 8 }],
  [{ id: 10, color: null, kind: 'wild-four' }],
]
const scores: [number, number] = [12, 9]
const cards = [
  { id: 'card-1', suit: 'hearts' as const, rank: 7 },
  { id: 'card-2', suit: 'spades' as const, rank: 11 },
  { id: 'card-3', suit: 'clubs' as const, rank: 4 },
  { id: 'card-4', suit: 'diamonds' as const, rank: 10 },
]
const initialBackgammon: BackgammonState = {
  players: ids.slice(0, 2), board: [1, 0, 0, 0, 0, -3, 0, -3, 0, 0, 0, 5, -5, 0, 0, 0, 3, 0, 5, 0, 0, 0, 0, -2],
  bar: [1, 2], off: [0, 0], turn: 0, dice: [], lastRoll: [], winner: null, mars: false,
  message: 'Örnek oyun durumu', legalMoves: [],
}
const initialMemory: MemoryMatchState = {
  players: ids.slice(0, 2), cards: [
    { value: 0, matched: true }, { value: 0, matched: true },
    { value: 1, matched: true }, { value: 1, matched: true },
    { value: 2, matched: true }, { value: 2, matched: true },
    { value: 3, matched: false }, { value: 4, matched: false },
    { value: null, matched: false }, { value: null, matched: false },
    { value: null, matched: false }, { value: null, matched: false },
    { value: null, matched: false }, { value: null, matched: false },
    { value: null, matched: false }, { value: null, matched: false },
  ],
  scores: [3, 2], turn: 0, waiting: false, finished: false, winner: null,
  roundEndsAt: Date.now() + 75_000,
}
const memoryPairValues = [0, 0, 1, 1, 2, 2, 3, 4, 4, 3, 5, 5, 6, 6, 7, 7]
const tabooPlayers: TabooPlayer[] = members.map((member, index) => ({
  connectionId: member.connectionId, displayName: member.displayName, avatarId: null, team: index % 2,
}))
const initialTaboo: TabooState = {
  players: tabooPlayers, scores, currentTeam: 0, currentClueGiver: ids[0],
  currentClueGiverName: members[0].displayName, word: 'Deniz', forbiddenWords: ['Su', 'Dalga', 'Mavi'],
  isClueGiver: true, canBuzz: false, turnEndsAt: Date.now() + 60_000, finished: false, turnNumber: 1,
  result: null, transitionEndsAt: null, pausedAt: null, waitingForPlayers: false, manuallyPaused: false,
}
const initialBatak: BatakTableView = {
  round: 2, phase: 'auction', players: ids.map((accountId) => ({ accountId, cardCount: 9, tricks: 1 })),
  turn: ids[0], teamScores: scores, teamTricks: [2, 1], highestBid: 8, bidder: ids[0], trump: null,
  trick: [], hand: cards, legalCardIds: [],
}
const initialPisti: PistiView = {
  round: 1, phase: 'playing', players: ids.map((accountId) => ({ accountId, cardCount: 4 })),
  turn: ids[0], teamScores: [0, 0], captured: [0, 0], stockCount: 32,
  pile: [null, null, null, { id: 'preview-table-7', suit: 'clubs', rank: 7 }],
  hand: cards, lastCapture: null,
}
const initialDrawGuess: DrawGuessView = {
  round: 2, phase: 'drawing', players: ids.map((accountId) => ({ accountId, score: 3 })),
  currentArtist: ids[0], currentTeam: 0, teamScores: scores, prompt: 'Ev',
  strokes: [{ color: '#3e79d7', width: 5, points: [{ x: 25, y: 48 }, { x: 50, y: 20 }, { x: 75, y: 48 }, { x: 75, y: 80 }, { x: 25, y: 80 }, { x: 25, y: 48 }] }],
  guessedBy: [],
}
const initialQuiz: TeamQuizView = {
  round: 2, phase: 'answering', players: ids.map((accountId) => ({ accountId, score: 3, answered: false })),
  turn: ids[0], teamScores: scores, category: 'Coğrafya', question: 'Türkiye’nin başkenti hangisidir?',
  options: ['Ankara', 'İzmir', 'Bursa', 'Antalya'], correctOption: 0,
}
const initialLudo: TeamLudoView = {
  players: (['coral', 'blue', 'green', 'gold'] as const).map((color, index) => ({
    accountId: ids[index], color, tokensHome: 2, tokensFinished: 0, tokens: [index * 2, 12, -1, -1],
  })),
  turn: ids[0], teamScores: scores, die: null, phase: 'rolling', legalTokens: [],
}
const initialWordChain: WordChainView = {
  players: ids.map((accountId) => ({ accountId, score: 3, wordsPlayed: 2 })),
  turn: ids[0], teamScores: scores, currentWord: 'kitap', requiredLetter: 'P',
  recentWords: [{ word: 'kitap', accountId: ids[1], valid: true }], phase: 'playing',
}
const initialTiles: Okey101State['round']['myTiles'] = Array.from({ length: 22 }, (_, index) => ({
  id: index + 1,
  color: (index % 4) as Okey101Color,
  number: (index % 13) + 1,
  isJoker: false, isFalseJoker: false,
}))
const previewMeld = (ownerIndex: number, colorsAndNumbers: { color: Okey101Color; number: number }[], firstId: number) => ({
  owner: ids[ownerIndex],
  isPair: false,
  tiles: colorsAndNumbers.map((placement, index) => ({
    tile: { id: firstId + index, ...placement, isJoker: false, isFalseJoker: false },
    ...placement,
  })),
})
const initialOkey: Okey101State = {
  roundNumber: 1, completedRounds: 0, finished: false, playerScores: [0, 0, 0, 0], teamScores: [0, 0],
  round: {
    indicator: { id: 100, color: 0, number: 5, isJoker: false, isFalseJoker: false },
    players: ids.map((accountId, index) => ({ accountId, tileCount: index === 0 ? 22 : 21, opened: index > 0 })),
    myTiles: initialTiles, melds: [
      previewMeld(1, [0, 1, 2].map((number) => ({ color: 0, number: number + 2 })), 201),
      previewMeld(2, [0, 1, 2, 3].map((number) => ({ color: 1, number: number + 5 })), 204),
      previewMeld(3, [0, 1, 2, 3, 4].map((number) => ({ color: 2, number: number + 7 })), 208),
      previewMeld(1, [0, 1, 2].map((color) => ({ color: color as Okey101Color, number: 11 })), 213),
    ],
    lastDiscard: { id: 101, color: 3, number: 8, isJoker: false, isFalseJoker: false },
    discardHistory: [{ owner: ids[1], tile: { id: 100, color: 1, number: 12, isJoker: false, isFalseJoker: false } },
      { owner: ids[2], tile: { id: 101, color: 3, number: 8, isJoker: false, isFalseJoker: false } }],
    stockCount: 45, turn: ids[0], mustDraw: true, openingPoints: 101, openingPairs: 5,
    finished: false, winner: null, stockExhausted: false, playerScores: null, teamScores: null,
  },
}

function seedPeerHandler(handler: (state: GamePlayerState) => void, connectionId: string, playerIndex: number) {
  const peer = {
    ...initialCoopPlayer(playerIndex, true),
    connectionId,
    updatedAt: Date.now(),
  }
  handler(peer)
  return () => {}
}

export function AdminGamePreview({ game }: { game: GameId }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [actions, setActions] = useState<string[]>(game === 'backgammon'
    ? ['Ece kazandı 1 - 1', 'Deniz kazandı 1 - 0']
    : game === 'memory-match'
      ? ['Tur başladı · 1:15', 'Deniz: 3 eşleşme', 'Ece: 2 eşleşme']
      : [])
  const [backgammon, setBackgammon] = useState(initialBackgammon)
  const [memory, setMemory] = useState(initialMemory)
  const [taboo, setTaboo] = useState(initialTaboo)
  const [batak, setBatak] = useState(initialBatak)
  const [pisti, setPisti] = useState(initialPisti)
  const [drawGuess, setDrawGuess] = useState(initialDrawGuess)
  const [quiz, setQuiz] = useState(initialQuiz)
  const [ludo, setLudo] = useState(initialLudo)
  const [wordChain, setWordChain] = useState(initialWordChain)
  const [okey, setOkey] = useState(initialOkey)
  const [colorTurnTop, setColorTurnTop] = useState<ColorTurnCard>({ id: 44, color: 'red', kind: 'number', number: 7 })
  const [colorTurnHands, setColorTurnHands] = useState(initialColorTurnHands)
  const [colorTurnColor, setColorTurnColor] = useState<ColorTurnView['color']>('red')
  const [colorTurnDeadline, setColorTurnDeadline] = useState(() => Date.now() + 30_000)
  const [colorTurnVersion, setColorTurnVersion] = useState(0)
  const me = ids[activeIndex]
  const meMember = members[activeIndex]
  const selectableMembers = game === 'backgammon' || game === 'memory-match' || game === 'element-parkour'
    ? members.slice(0, 2) : members
  const record = (action: string) => setActions((current) => [`${new Date().toLocaleTimeString('tr-TR')} · ${action}`, ...current].slice(0, 8))
  const action = (name: string) => async () => { record(name) }

  return <div className="admin-game-simulator">
    <section className="admin-game-seed-players" aria-label="Örnek oyuncular">
      <div><strong>Oyuncu koltuğunu seç</strong><small>Seçilen örnek kullanıcı senin yerine oynar. Değişiklikler bu önizlemede kalır.</small></div>
      <div className="admin-game-seed-choices">
        {selectableMembers.map((member, index) => <button type="button" key={member.accountId}
          className={`admin-game-seed-choice${activeIndex === index ? ' selected' : ''}`}
          aria-pressed={activeIndex === index} onClick={() => {
            setActiveIndex(index)
            if (game === 'renk-sirasi') setColorTurnDeadline(Date.now() + 30_000)
          }}>
          <strong>{member.displayName}</strong><small>{game !== 'renk-sirasi' && (index < 2 ? 'İkili koltuk · ' : 'Takım koltuğu · ')}Koltuk {index + 1}</small>
        </button>)}
      </div>
    </section>
    {game === 'renk-sirasi' && <ColorTurnTable key={me} me={me} members={members} canManage={false} connected game={{
      id: 'preview-color-turn', version: colorTurnVersion, phase: 'turn', round: 2, capacity: 6, direction: 1, stockCount: 58,
      players: members.map((member, index) => ({ accountId: ids[index], name: member.displayName,
        cardCount: colorTurnHands[index].length, score: [86, 122, 0, 28][index] })),
      turnAccountId: me, deadline: colorTurnDeadline, color: colorTurnColor, topCard: colorTurnTop,
      hand: colorTurnHands[activeIndex], roundPoints: 0, pendingDrawTwo: 0,
      message: 'Önizleme: örnek kartları ve renk seçimini dene.',
      playableCardIds: colorTurnHands[activeIndex].filter((card) => !card.color || card.color === colorTurnColor ||
        card.kind === colorTurnTop.kind && (card.kind !== 'number' || card.number === colorTurnTop.number)).map((card) => card.id),
    }} onAction={async (move) => {
      const card = colorTurnHands[activeIndex].find((item) => item.id === move.cardId)
      if (move.action === 'play' && card) {
        setColorTurnTop(card)
        setColorTurnColor(card.color ?? move.color)
        setColorTurnHands((hands) => hands.map((hand, index) => index === activeIndex
          ? hand.filter((item) => item.id !== card.id) : hand))
        record(`${meMember.displayName} örnek kart oynadı`)
      } else if (move.action === 'draw') record(`${meMember.displayName} örnek kart çekti`)
      setColorTurnVersion((value) => value + 1)
      setColorTurnDeadline(Date.now() + 30_000)
    }} />}
    {game === 'element-parkour' && <CoopGame members={members.slice(0, 2)} me={me}
      onPlayer={(handler) => seedPeerHandler(handler, members[activeIndex === 0 ? 1 : 0].connectionId,
        activeIndex === 0 ? 1 : 0)}
      sendPlayer={async () => undefined} onClose={() => record('Parkur kapatıldı')} />}
    {game === 'backgammon' && <Backgammon game={{ ...backgammon, turn: activeIndex % 2 }} members={members.slice(0, 2)} myAccountId={me}
      connected onStart={async () => { setBackgammon(initialBackgammon); record('Tavla yeniden başlatıldı') }}
      onRoll={async () => {
        setBackgammon((current) => ({ ...current, dice: [2, 5], lastRoll: [2, 5], legalMoves: [{ from: 0, to: 2, die: 2 }, { from: 0, to: 5, die: 5 }], message: 'Örnek zar atıldı' }))
        record('Tavla zarı: 2 – 5')
      }}
      onMove={async (from, to) => {
        setBackgammon((current) => {
          const board = [...current.board]
          board[from] = Math.max(0, board[from] - 1)
          board[to] = board[to] + 1
          return { ...current, board, dice: [], legalMoves: [], message: 'Örnek pul hamlesi yapıldı' }
        })
        record('Tavla pulu taşındı')
      }} />}
    {game === 'memory-match' && <MemoryMatch game={{ ...memory, turn: activeIndex % 2 }} members={members.slice(0, 2)} myAccountId={me}
      connected onStart={async () => {
        setMemory(initialMemory)
        setActions(['Tur başladı · 1:15', 'Deniz: 3 eşleşme', 'Ece: 2 eşleşme'])
      }}
      onFlip={async (index) => {
        setMemory((current) => {
          const value = memoryPairValues[index]
          const cards = current.cards.map((card, cardIndex) =>
            cardIndex === index ? { ...card, value: card.value ?? value } : card)
          const opened = cards[index].value
          const peerIndex = opened === null ? -1 : cards.findIndex((card, cardIndex) =>
            cardIndex !== index && card.value === opened && card.matched === false)
          if (peerIndex >= 0) {
            cards[index] = { ...cards[index], matched: true }
            cards[peerIndex] = { ...cards[peerIndex], matched: true }
          }
          return {
            ...current,
            cards,
            scores: peerIndex >= 0
              ? current.scores.map((score, playerIndex) => playerIndex === current.turn ? score + 1 : score)
              : current.scores,
            waiting: false,
          }
        })
        const value = memoryPairValues[index]
        const matched = memory.cards.some((card, cardIndex) =>
          cardIndex !== index && card.value === value && !card.matched)
        const playerName = members[activeIndex].displayName
        record(matched
          ? `${playerName} eşleşme buldu · ${memory.scores[activeIndex] + 1} puan`
          : `${playerName} ${index + 1}. kartı açtı`)
      }} />}
    {game === 'taboo' && <TabooGame state={{ ...taboo, currentClueGiver: me, currentClueGiverName: meMember.displayName, isClueGiver: true }}
      members={members} selections={tabooPlayers} me={meMember.connectionId} serverOffset={0} isOneToOne={false}
      blocked={false} connected canManage onStart={async () => { setTaboo(initialTaboo); record('Tabu başladı') }}
      onSelectTeam={async (team) => { setTaboo((current) => ({ ...current, players: current.players.map((player) =>
        player.connectionId === me ? { ...player, team } : player) })); record(`Takım ${team + 1} seçildi`) }}
      onLeaveTaboo={action('Tabu koltuğundan ayrılındı')} onSelectMember={() => {}}
      onCorrect={async () => { setTaboo((current) => ({ ...current, scores: current.scores.map((score, index) =>
        index === activeIndex % 2 ? score + 1 : score) })); record('Doğru cevap işaretlendi') }}
      onSkip={async () => { setTaboo((current) => ({ ...current, word: 'Arkadaşlık', forbiddenWords: ['Dost', 'Yakın', 'Birlikte'] })); record('Kelime pas geçildi') }}
      onBuzz={action('Yasaklı kelime zili çalındı')} onEndTurn={action('Tabu turu bitirildi')}
      onEndGame={async () => { setTaboo((current) => ({ ...current, finished: true, result: 'Örnek oyun tamamlandı' })); record('Tabu oyunu bitirildi') }}
      onSetPaused={async (paused) => { setTaboo((current) => ({ ...current, manuallyPaused: paused, pausedAt: paused ? Date.now() : null })); record(paused ? 'Tabu duraklatıldı' : 'Tabu devam ettirildi') }} />}
    {game === 'batak' && <BatakTable game={{ ...batak, turn: me }} members={members} myAccountId={me} connected
      onBid={async (bid) => { setBatak((current) => ({ ...current, phase: 'trump', highestBid: bid, bidder: me })); record('Batak ihalesi verildi') }}
      onChooseTrump={async (trump) => { setBatak((current) => ({ ...current, phase: 'playing', trump, legalCardIds: current.hand.map((card) => card.id) })); record('Batak kozu seçildi') }}
      onPlayCard={(cardId) => {
        setBatak((current) => ({ ...current, hand: current.hand.filter((card) => card.id !== cardId), legalCardIds: current.legalCardIds.filter((id) => id !== cardId),
          trick: [...current.trick, { player: me, card: current.hand.find((card) => card.id === cardId)! }] }))
        record('Batak kartı oynandı')
      }}
      onAdvance={() => { setBatak(initialBatak); record('Batak eli sıfırlandı') }} />}
    {game === 'pisti' && <TeamPistiTable game={{ ...pisti, turn: me }} members={members} myAccountId={me} connected
      onPlay={(cardId) => {
        setPisti((current) => {
          const card = current.hand.find((item) => item.id === cardId)
          if (!card) return current
          const top = current.pile.at(-1)
          const captures = Boolean(top && (card.rank === 11 || card.rank === top.rank))
          const pisti = captures && current.pile.length === 1 && card.rank !== 11
          const capturedCards = [...current.pile, card]
          const points = capturedCards.reduce<number>((total, item) => total + (item?.rank === 1 || item?.rank === 11 ? 1 :
            item?.id === 'clubs-2' ? 2 : item?.id === 'diamonds-10' ? 3 : 0), 0) + (pisti ? 10 : 0)
          return { ...current, hand: current.hand.filter((item) => item.id !== cardId),
            pile: captures ? [] : capturedCards,
            teamScores: [current.teamScores[0] + (captures ? points : 0), current.teamScores[1]],
            captured: [current.captured[0] + (captures ? capturedCards.length : 0), current.captured[1]],
            lastCapture: captures ? { team: 0, points, pisti } : null,
            players: current.players.map((player) => player.accountId === me ? { ...player, cardCount: Math.max(0, player.cardCount - 1) } : player) }
        })
        record('Pişti kartı oynandı')
      }}
      onNewGame={() => { setPisti(initialPisti); record('Pişti yeniden başlatıldı') }} />}
    {game === 'draw-guess' && <DrawGuessTable game={drawGuess} members={members} myAccountId={me} connected
      onStroke={(stroke) => { setDrawGuess((current) => ({ ...current, strokes: [...current.strokes, stroke] })); record('Çizim tuvaline çizgi eklendi') }}
      onClear={() => { setDrawGuess((current) => ({ ...current, strokes: [] })); record('Çizim tuvali temizlendi') }}
      onGuess={() => { setDrawGuess((current) => ({ ...current, guessedBy: [...new Set([...current.guessedBy, me])] })); record('Tahmin gönderildi') }} />}
    {game === 'team-quiz' && <TeamQuizTable game={{ ...quiz, turn: me }} members={members} myAccountId={me} connected canAdvance
      onAnswer={(option) => { setQuiz((current) => ({ ...current, phase: 'revealed', answeredOption: option, players: current.players.map((player) =>
        player.accountId === me ? { ...player, answered: true } : player) })); record('Bilgi yarışması yanıtı seçildi') }}
      onNext={() => { setQuiz((current) => ({ ...current, round: current.round + 1, phase: 'answering', turn: me, answeredOption: null,
        players: current.players.map((player) => ({ ...player, answered: false })) })); record('Sonraki soru açıldı') }} />}
    {game === 'team-ludo' && <TeamLudoTable game={{ ...ludo, turn: me }} members={members} myAccountId={me} connected
      onRoll={() => { setLudo((current) => ({ ...current, phase: 'moving', die: 4, legalTokens: [0, 1] })); record('Ludo zarı atıldı') }}
      onMove={(token) => { setLudo((current) => ({ ...current, phase: 'rolling', die: null, legalTokens: [], lastMove: `${meMember.displayName} · ${token + 1}. taş`,
        players: current.players.map((player) => player.accountId === me ? { ...player, tokens: player.tokens.map((progress, index) =>
          index === token ? Math.max(0, progress) + 4 : progress) } : player) })); record('Ludo taşı oynatıldı') }} />}
    {game === 'word-chain' && <WordChainTable game={{ ...wordChain, turn: me }} members={members} myAccountId={me} connected
      onSubmit={(word) => { setWordChain((current) => ({ ...current, currentWord: word, requiredLetter: word.slice(-1).toLocaleUpperCase('tr-TR'),
        recentWords: [...current.recentWords, { word, accountId: me, valid: true }], players: current.players.map((player) =>
          player.accountId === me ? { ...player, score: player.score + 1, wordsPlayed: player.wordsPlayed + 1 } : player) })); record('Kelime zinciri yanıtı gönderildi') }} />}
    {game === 'okey101' && <Okey101Table game={{ ...okey, round: { ...okey.round, turn: me } }} members={members} myAccountId={me} connected canAct
      onDraw={async () => {
        setOkey((current) => {
          const id = Math.max(...current.round.myTiles.map((tile) => tile.id), 0) + 1
          return { ...current, round: { ...current.round, mustDraw: false, stockCount: Math.max(0, current.round.stockCount - 1),
            players: current.round.players.map((player) => player.accountId === me
              ? { ...player, tileCount: player.tileCount + 1 } : player),
            myTiles: [...current.round.myTiles, { id, color: (id % 4) as Okey101Color, number: id % 13 + 1, isJoker: false, isFalseJoker: false }] } }
        })
        record('101 Okey ortadan taş çekildi')
      }}
      onTakeDiscard={async () => { setOkey((current) => ({ ...current, round: { ...current.round, mustDraw: false,
        players: current.round.players.map((player) => player.accountId === me
          ? { ...player, tileCount: player.tileCount + 1 } : player),
        myTiles: current.round.lastDiscard ? [...current.round.myTiles, current.round.lastDiscard] : current.round.myTiles,
        lastDiscard: null } })); record('101 Okey yerden taş alındı') }}
      onOpen={async (pairs, groups) => { setOkey((current) => ({ ...current, round: { ...current.round, mustDraw: true,
        players: current.round.players.map((player) => player.accountId === me ? { ...player, opened: true } : player),
        melds: [...current.round.melds, ...groups.map((group) => ({ owner: me, isPair: pairs, tiles: group.map((tile) => ({
          tile: current.round.myTiles.find((item) => item.id === tile.tileId)!, color: tile.color, number: tile.number,
        })) }))] } })); record('101 Okey perleri açıldı') }}
      onPlayMeld={async () => { record('101 Okey per masaya işlendi') }}
      onAddToMeld={async () => { record('101 Okey seçili pere işlendi') }}
      onDiscard={async (tileId) => { setOkey((current) => {
        const discarded = current.round.myTiles.find((tile) => tile.id === tileId) ?? null
        return { ...current, round: { ...current.round, mustDraw: true, lastDiscard: discarded,
          discardHistory: discarded ? [...current.round.discardHistory, { owner: me, tile: discarded }] : current.round.discardHistory,
          players: current.round.players.map((player) => player.accountId === me
            ? { ...player, tileCount: Math.max(0, player.tileCount - 1) } : player),
          myTiles: current.round.myTiles.filter((tile) => tile.id !== tileId) } }
      }); record('101 Okey taşı ortaya atıldı') }}
      onAdvance={async () => { setOkey(initialOkey); record('101 Okey yeni ele geçti') }} />}
    {actions.length > 0 && <ol className="admin-game-action-log" aria-label="Bu önizlemedeki son simülasyon işlemleri">
      {actions.map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}
    </ol>}
  </div>
}
