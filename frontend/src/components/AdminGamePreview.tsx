import { Backgammon } from './Backgammon'
import { BatakTable } from './BatakTable'
import { CoopGame } from './CoopGame'
import { DrawGuessTable } from './DrawGuessTable'
import { MemoryMatch } from './MemoryMatch'
import { Okey101Table } from './Okey101Table'
import { TabooGame } from './TabooGame'
import { TeamLudoTable } from './TeamLudoTable'
import { TeamPistiTable } from './TeamPistiTable'
import { TeamQuizTable } from './TeamQuizTable'
import { WordChainTable } from './WordChainTable'
import type { GameId } from '../lib/games'
import type { BackgammonState, Member, MemoryMatchState, Okey101Color, Okey101State, TabooPlayer, TabooState } from '../lib/types'

const members: Member[] = ['Deniz', 'Ece', 'Can', 'Ada'].map((displayName, index) => ({
  accountId: `preview-${index}`, connectionId: `preview-${index}`, displayName,
  mic: false, cam: false, isHost: index === 0, seatIndex: index,
}))
const ids = members.map((member) => member.accountId!)
const noop = () => {}
const noopAsync = async () => {}
const onPlayer = () => noop
const scores: [number, number] = [12, 9]
const cards = [
  { id: 'card-1', suit: 'hearts' as const, rank: 7 },
  { id: 'card-2', suit: 'spades' as const, rank: 11 },
  { id: 'card-3', suit: 'clubs' as const, rank: 4 },
  { id: 'card-4', suit: 'diamonds' as const, rank: 10 },
]
const backgammon: BackgammonState = {
  players: ids.slice(0, 2), board: [2, 0, 0, 0, 0, -5, 0, -3, 0, 0, 0, 5, -5, 0, 0, 0, 3, 0, 5, 0, 0, 0, 0, -2],
  bar: [0, 0], off: [0, 0], turn: 0, dice: [4, 2], lastRoll: [4, 2], winner: null, mars: false,
  message: 'Örnek oyun durumu', legalMoves: [],
}
const memory: MemoryMatchState = {
  players: ids.slice(0, 2), cards: Array.from({ length: 16 }, (_, index) =>
    ({ value: index < 2 ? 0 : null, matched: index < 2 })),
  scores: [1, 0], turn: 1, waiting: false, finished: false, winner: null,
}
const tabooPlayers: TabooPlayer[] = members.map((member, index) => ({
  connectionId: member.connectionId, displayName: member.displayName, avatarId: null, team: index % 2,
}))
const taboo: TabooState = {
  players: tabooPlayers, scores, currentTeam: 0, currentClueGiver: ids[0],
  currentClueGiverName: members[0].displayName, word: 'Deniz', forbiddenWords: ['Su', 'Dalga', 'Mavi'],
  isClueGiver: true, canBuzz: false, turnEndsAt: 60_000, finished: false, turnNumber: 1,
  result: null, transitionEndsAt: null, pausedAt: 30_000, waitingForPlayers: false, manuallyPaused: true,
}
const tiles: Okey101State['round']['myTiles'] = Array.from({ length: 14 }, (_, index) => ({
  id: index + 1, color: (index % 4) as Okey101Color, number: index % 13 + 1,
  isJoker: false, isFalseJoker: false,
}))
const okey: Okey101State = {
  roundNumber: 1, completedRounds: 0, finished: false, playerScores: [0, 0, 0, 0], teamScores: [0, 0],
  round: {
    indicator: { id: 100, color: 0, number: 5, isJoker: false, isFalseJoker: false },
    players: ids.map((accountId) => ({ accountId, tileCount: 14, opened: false })),
    myTiles: tiles, melds: [], lastDiscard: tiles[0], stockCount: 45, turn: ids[1], mustDraw: true,
    finished: false, winner: null, stockExhausted: false, playerScores: null, teamScores: null,
  },
}

export function AdminGamePreview({ game }: { game: GameId }) {
  switch (game) {
    case 'element-parkour':
      return <CoopGame members={members.slice(0, 2)} me={ids[0]} onPlayer={onPlayer} sendPlayer={noopAsync} onClose={noop} />
    case 'backgammon':
      return <Backgammon game={backgammon} members={members.slice(0, 2)} connected={false} onStart={noopAsync} onRoll={noopAsync} onMove={noopAsync} />
    case 'memory-match':
      return <MemoryMatch game={memory} members={members.slice(0, 2)} connected={false} onStart={noopAsync} onFlip={noopAsync} />
    case 'taboo':
      return <TabooGame state={taboo} members={members} selections={tabooPlayers} me={ids[0]} serverOffset={0}
        isOneToOne={false} blocked={false} connected={false} canManage={false} onStart={noopAsync}
        onSelectTeam={noopAsync} onLeaveTaboo={noopAsync} onSelectMember={noop} onCorrect={noopAsync}
        onSkip={noopAsync} onBuzz={noopAsync} onEndTurn={noopAsync} onEndGame={noopAsync} onSetPaused={noopAsync} />
    case 'batak':
      return <BatakTable members={members} myAccountId={ids[0]} connected={false} onBid={noop} onChooseTrump={noop}
        onPlayCard={noop} onAdvance={noop} game={{
          round: 2, phase: 'playing', players: ids.map((accountId) => ({ accountId, cardCount: 9, tricks: 1 })),
          turn: ids[1], teamScores: scores, teamTricks: [2, 1], highestBid: 8, bidder: ids[0], trump: 'hearts',
          trick: [{ player: ids[0], card: cards[0] }], hand: cards, legalCardIds: [],
        }} />
    case 'pisti':
      return <TeamPistiTable members={members} myAccountId={ids[0]} connected={false} onPlay={noop} onNewGame={noop} game={{
        round: 2, phase: 'playing', players: ids.map((accountId) => ({ accountId, cardCount: 4 })),
        turn: ids[1], teamScores: scores, captured: [7, 5], stockCount: 20, pile: cards.slice(0, 2),
        hand: cards, lastCapture: null,
      }} />
    case 'draw-guess':
      return <DrawGuessTable members={members} myAccountId={ids[0]} connected={false} onStroke={noop} onClear={noop} onGuess={noop} game={{
        round: 2, phase: 'drawing', players: ids.map((accountId) => ({ accountId, score: 3 })),
        currentArtist: ids[0], currentTeam: 0, teamScores: scores, prompt: 'Ev',
        strokes: [{ color: '#3e79d7', width: 5, points: [{ x: 25, y: 48 }, { x: 50, y: 20 }, { x: 75, y: 48 }, { x: 75, y: 80 }, { x: 25, y: 80 }, { x: 25, y: 48 }] }],
        guessedBy: [],
      }} />
    case 'team-quiz':
      return <TeamQuizTable members={members} connected={false} onAnswer={noop} onNext={noop} game={{
        round: 2, phase: 'answering', players: ids.map((accountId) => ({ accountId, score: 3, answered: false })),
        turn: ids[0], teamScores: scores, category: 'Coğrafya', question: 'Türkiye’nin başkenti hangisidir?',
        options: ['Ankara', 'İzmir', 'Bursa', 'Antalya'],
      }} />
    case 'team-ludo':
      return <TeamLudoTable members={members} connected={false} onRoll={noop} onMove={noop} game={{
        players: (['coral', 'blue', 'green', 'gold'] as const).map((color, index) => ({
          accountId: ids[index], color, tokensHome: 2, tokensFinished: 0, tokens: [index * 2, 12, -1, -1],
        })),
        turn: ids[0], teamScores: scores, die: 4, phase: 'moving', legalTokens: [],
      }} />
    case 'word-chain':
      return <WordChainTable members={members} connected={false} onSubmit={noop} game={{
        players: ids.map((accountId) => ({ accountId, score: 3, wordsPlayed: 2 })),
        turn: ids[0], teamScores: scores, currentWord: 'kitap', requiredLetter: 'P',
        recentWords: [{ word: 'kitap', accountId: ids[1], valid: true }], phase: 'playing',
      }} />
    case 'okey101':
      return <Okey101Table game={okey} members={members} myAccountId={ids[0]} connected={false} canAct={false}
        onDraw={noopAsync} onTakeDiscard={noopAsync} onOpen={noopAsync} onPlayMeld={noopAsync}
        onAddToMeld={noopAsync} onDiscard={noopAsync} onAdvance={noopAsync} />
  }
}
