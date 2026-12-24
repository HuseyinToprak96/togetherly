import type { Okey101Flag } from '../lib/api'

type Props = {
  flag: Okey101Flag
  joining: boolean
  disabled: boolean
  onJoin: () => void
}

export function CinemaFlagCard({ flag, joining, disabled, onJoin }: Props) {
  return (
    <article className="notification-item cinema-flag">
      <div className="notification-item-copy">
        <strong>{flag.roomName}</strong>
        <span>{flag.ownerName} · Sinema</span>
        <div className="cinema-flag-video">
          <span className="cinema-flag-icon" aria-hidden="true">▶</span>
          <div>
            <span className="cinema-flag-label">Şu an izleniyor</span>
            <strong>{flag.videoTitle || 'Video bilgisi alınamadı'}</strong>
            {flag.videoAuthor && <span>{flag.videoAuthor}</span>}
          </div>
        </div>
      </div>
      <div className="notification-item-actions">
        <button type="button" className="secondary-button" disabled={disabled} onClick={onJoin}>
          {joining ? 'Bekle…' : 'Katıl'}
        </button>
      </div>
    </article>
  )
}
