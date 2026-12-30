import { Icon } from './Icons'

export function ReportedOverlay({ reported = false, muted = false }: { reported?: boolean; muted?: boolean }) {
  if (!reported && !muted) return null
  return <span className="reported-profile-overlay" role="img" aria-label={[reported && 'Raporlanan kişi', muted && 'Susturdun'].filter(Boolean).join(', ')}>
    {reported && <span className="profile-reported-icon"><Icon name="blocked" /></span>}
    {muted && <span className="profile-muted-icon"><Icon name="speaker-off" /><small>Susturdun</small></span>}
  </span>
}
