export type Reactions = Record<string, string> | null | undefined

const choices = [
  { emoji: '♥️', label: 'Sevgi' },
  { emoji: '😄', label: 'Gülümseme' },
  { emoji: '😮', label: 'Şaşkınlık' },
  { emoji: '🥲', label: 'Duygulanma' },
  { emoji: '😡', label: 'Kızgınlık' },
] as const

export function MessageReactions({ reactions, open, onReact }: {
  reactions: Reactions; open: boolean; onReact: (emoji: string) => void
}) {
  return <>
    {open && <div className="message-reaction-picker" role="group" aria-label="Mesaja tepki ver"
      onPointerDown={(event) => event.stopPropagation()}>
      {choices.map(({ emoji, label }) => <button key={emoji} type="button" aria-label={label}
        onClick={() => onReact(emoji)}>{emoji}</button>)}
    </div>}
    {choices.some(({ emoji }) => Object.values(reactions ?? {}).includes(emoji)) &&
      <div className="message-reaction-counts" aria-label="Mesaj tepkileri" onPointerDown={(event) => event.stopPropagation()}>
        {choices.map(({ emoji, label }) => {
          const count = Object.values(reactions ?? {}).filter((value) => value === emoji).length
          return count > 0 ? <button type="button" key={emoji} aria-label={`${label}, ${count} tepki`}
            onClick={() => onReact(emoji)}>{emoji} {count}</button> : null
        })}
      </div>}
  </>
}
