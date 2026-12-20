import { GAMES, type GameId } from '../lib/games'

export function GameIcon({ id }: { id: GameId }) {
  if (id !== 'okey101') return <>{GAMES.find((game) => game.id === id)?.icon}</>
  return (
    <svg viewBox="0 0 48 36" width="36" height="27" aria-hidden="true">
      <path d="M4 23h40l-3 9H7z" fill="#a96b39" stroke="#e0b07b" strokeWidth="1.5" />
      <path d="M8 26h32" stroke="#754521" strokeWidth="1.5" />
      {[7, 15, 23, 31].map((x, index) => (
        <g key={x}>
          <rect x={x} y="4" width="9" height="19" rx="1.5" fill="#f8efdc" stroke="#c7b9a2" />
          <text x={x + 4.5} y="16" fill={index % 2 ? '#24558b' : '#bd3737'} fontSize="7" fontWeight="bold" textAnchor="middle">{index + 5}</text>
        </g>
      ))}
    </svg>
  )
}
