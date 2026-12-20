import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './WordChainTable.css'

export type WordChainView = {
  players: { accountId: string; score: number; wordsPlayed: number }[]
  turn: string
  teamScores: [number, number]
  currentWord: string
  requiredLetter: string
  recentWords: { word: string; accountId: string; valid: boolean }[]
  phase: 'playing' | 'finished'
}

type Props = {
  game: WordChainView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  onSubmit: (word: string) => void
}

export function WordChainTable({ game, members, myAccountId, connected, onSubmit }: Props) {
  const myIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const canPlay = connected && game.turn === myAccountId && game.phase === 'playing'
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ?? 'Oyuncu'
  return <section className="wordchain-game" aria-label="Kelime zinciri">
    <header className="wordchain-header">
      <div><p className="wordchain-eyebrow">4 OYUNCU · TAKIMLI KELİME OYUNU</p><h2>Kelime Zinciri</h2>
        <span>{game.phase === 'finished' ? 'Oyun tamamlandı' : `${nameFor(game.turn)} düşünüyor${canPlay ? ' · Sıra sende' : ''}`}</span></div>
      <div className="wordchain-score"><div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div><b>:</b><div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div></div>
      <GameInfo game="wordchain" />
    </header>
    <div className="wordchain-players">{game.players.map((player, index) => {
      const member = members.find((item) => item.accountId === player.accountId)
      const position = (index - Math.max(myIndex, 0) + 4) % 4
      return <div key={player.accountId} className={`wordchain-player seat-${position}${player.accountId === game.turn ? ' active' : ''}`}>
        {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="wordchain-avatar"/> : <span className="wordchain-avatar">?</span>}
        <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
          <span>Takım {index % 2 + 1} · {player.score} puan</span></div>
      </div>
    })}</div>
    <div className="wordchain-play">
      <div className="wordchain-prompt">
        <span className="wordchain-chain-icon" aria-hidden="true">A</span>
        <small>SON KELİME</small><strong>{game.currentWord}</strong>
        <span className="wordchain-next-letter">Sıradaki kelime <b>{game.requiredLetter}</b> harfiyle başlamalı</span>
      </div>
      <div className="wordchain-entry">
        <form onSubmit={(event) => {
          event.preventDefault()
          const input = event.currentTarget.elements.namedItem('word')
          if (input instanceof HTMLInputElement && input.value.trim()) {
            onSubmit(input.value.trim())
            input.value = ''
          }
        }}>
          <label htmlFor="wordchain-entry-input">Sıra sende</label>
          <div><input id="wordchain-entry-input" name="word" autoComplete="off" placeholder={`${game.requiredLetter} ile başlayan kelime`} disabled={!canPlay}/>
            <button type="submit" className="primary-button" disabled={!canPlay}>Gönder</button></div>
          <small>Yalnızca Türkçe yerel sözlükte bulunan, kullanılmamış kelimeler kabul edilir.</small>
        </form>
      </div>
    </div>
    <div className="wordchain-history"><div><strong>Son kelimeler</strong><span>En son oynananlar</span></div>
      <ol>{game.recentWords.slice(-6).reverse().map((entry, index) =>
        <li key={`${entry.accountId}-${entry.word}-${index}`} className={entry.valid ? '' : 'invalid'}>
          <span>{entry.word}</span><small>{nameFor(entry.accountId)}</small>{entry.valid && <b>✓</b>}
        </li>)}
      {!game.recentWords.length && <li className="wordchain-empty">Zincir yeni başladı — ilk kelime oynanıyor.</li>}</ol>
    </div>
  </section>
}
