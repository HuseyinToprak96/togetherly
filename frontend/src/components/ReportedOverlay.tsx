import { Icon } from './Icons'

export function ReportedOverlay({ reported = false, muted = false, restrictedUntil }: { reported?: boolean; muted?: boolean; restrictedUntil?: number | null }) {
  const restricted = typeof restrictedUntil === 'number' && restrictedUntil > Date.now()
  if (!reported && !muted && !restricted) return null
  return <span className={`reported-profile-overlay${restricted ? ' is-community-restricted' : ''}`} role="img" aria-label={[reported && 'Raporlanan kişi', muted && 'Susturdun', restricted && 'Raporlanmış - kısıtlı'].filter(Boolean).join(', ')}>
    {restricted && <span className="profile-restricted-stamp">RAPORLANMIŞ</span>}
    {reported && <span className="profile-reported-icon"><Icon name="blocked" /></span>}
    {muted && <span className="profile-muted-icon"><Icon name="speaker-off" /><small>Susturdun</small></span>}
  </span>
}
