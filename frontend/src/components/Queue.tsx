import { detectMedia } from '../lib/media'
import type { QueueItem } from '../lib/types'

type Props = { queue: QueueItem[]; currentId: string | null; onPlay: (id: string) => void; onRemove: (id: string) => void; queueOnly?: boolean }

export function Queue({ queue, currentId, onPlay, onRemove, queueOnly = false }: Props) {
  if (queue.length === 0) return <p className="queue-empty">Sıra boş. Eklediğin bağlantılar burada listelenir ve sırayla oynar.</p>
  return (
    <div className="queue-list">
      {queue.map((item, index) => {
        const media = detectMedia(item.url)
        const current = item.id === currentId
        return (
          <div className={`queue-item ${current ? 'now-playing' : ''} ${item.played && !current ? 'played' : ''}`} key={item.id}>
            <span className="queue-number">{current ? <i className="equalizer">▮▮▮</i> : index + 1}</span>
            <span className="queue-thumb" style={{ background: item.thumbnailUrl ? `center / cover url(${JSON.stringify(item.thumbnailUrl)})` : media?.color }}>
              {!item.thumbnailUrl && (media?.service[0] ?? '?')}
            </span>
            <span className="queue-info">
              <strong title={item.title}>{item.title}</strong>
              <small>
                {media?.service ?? item.provider}
                {item.author ? ` · ${item.author}` : ''} · {item.addedBy} ekledi
              </small>
            </span>
            {!current && !queueOnly && (
              <button className="queue-action" onClick={() => onPlay(item.id)} title="Şimdi oynat">
                ▶
              </button>
            )}
            {(!queueOnly || !current) && (
              <button className="queue-action" onClick={() => onRemove(item.id)} title="Sıradan kaldır">
                ✕
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
