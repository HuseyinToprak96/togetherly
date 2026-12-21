import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './TeamQuizTable.css'

export type TeamQuizView = {
  round: number
  phase: 'answering' | 'revealed' | 'finished'
  players: { accountId: string; score: number; answered: boolean }[]
  turn: string
  teamScores: [number, number]
  category: string
  question: string
  options: string[]
  answeredOption?: number | null
  correctOption?: number | null
}

type Props = {
  game: TeamQuizView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  canAdvance?: boolean
  onAnswer: (option: number) => void
  onNext: () => void
}

const letters = ['A', 'B', 'C', 'D']

export function TeamQuizTable({ game, members, myAccountId, connected, canAdvance = false, onAnswer, onNext }: Props) {
  const myIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const twoPlayer = game.players.length === 2
  const current = game.players.find((player) => player.accountId === myAccountId)
  const canAnswer = connected && game.phase === 'answering' && game.turn === myAccountId && !current?.answered
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ?? 'Oyuncu'
  return <section className="teamquiz-game" aria-label="Takım bilgi yarışı">
    <header className="teamquiz-header">
      <div><p className="teamquiz-eyebrow">{twoPlayer ? '2 OYUNCU · İKİLİ BİLGİ YARIŞI' : '4 OYUNCU · TAKIMLI BİLGİ YARIŞI'}</p><h2>Takım Bilgi Yarışı</h2>
        <span>El {game.round} · {nameFor(game.turn)} yanıtlıyor</span></div>
      <div className="teamquiz-scores"><div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div><b>:</b><div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div></div>
      <GameInfo game="quiz" />
    </header>
    <div className="teamquiz-players">{game.players.map((player, index) => {
      const member = members.find((item) => item.accountId === player.accountId)
      const position = (index - Math.max(myIndex, 0) + 4) % 4
      return <div key={player.accountId} className={`teamquiz-player seat-${position}${player.accountId === game.turn ? ' active' : ''}`}>
        {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="teamquiz-avatar" /> : <span className="teamquiz-avatar">?</span>}
        <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
          <span>Takım {index % 2 + 1} · {player.score} puan</span></div>
        {player.answered && <span className="teamquiz-done" aria-label="Yanıtladı">✓</span>}
      </div>
    })}</div>
    <div className="teamquiz-question">
      <div className="teamquiz-question-meta"><span>{game.category}</span></div>
      <h3>{game.question}</h3>
      {game.phase === 'revealed' && <p className="teamquiz-answer-note">
        Doğru yanıt: <strong>{letters[game.correctOption ?? 0]}. {game.options[game.correctOption ?? 0]}</strong>
      </p>}
      <div className="teamquiz-options">{game.options.map((option, index) => {
        const correct = game.phase === 'revealed' && index === game.correctOption
        const chosen = game.phase === 'revealed' && index === game.answeredOption
        return <button type="button" key={option} className={`teamquiz-option${correct ? ' correct' : ''}${chosen && !correct ? ' incorrect' : ''}`}
          disabled={!canAnswer} aria-pressed={chosen} onClick={() => onAnswer(index)}>
          <span>{letters[index]}</span><strong>{option}</strong>{correct && <b>✓</b>}
        </button>
      })}</div>
      {game.phase === 'revealed' && <div className="teamquiz-next"><span>Takım arkadaşınla sıradaki soruya hazır mısın?</span>
        <button type="button" className="primary-button" disabled={!connected || !canAdvance} onClick={onNext}>Sonraki soru</button></div>}
      {game.phase === 'finished' && <strong className="teamquiz-finished">Yarışma tamamlandı</strong>}
    </div>
  </section>
}
