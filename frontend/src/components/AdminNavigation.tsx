import { useState } from 'react'
import { ADMIN_NAVIGATION_GROUPS, type AdminSection } from '../lib/adminPermissions'

export function AdminNavigation({ allowedSections, section, busy, onNavigate, membersBadgeCount = 0 }: {
  allowedSections: ReadonlyArray<readonly [AdminSection, string]>
  section: AdminSection | undefined
  busy: boolean
  onNavigate: (section: AdminSection) => void
  membersBadgeCount?: number
}) {
  const [opened, setOpened] = useState<{ section: AdminSection | undefined; group: string } | null>(null)
  const groups = ADMIN_NAVIGATION_GROUPS.map((group) => ({
    ...group, entries: allowedSections.filter(([key]) => group.sections.includes(key)),
  })).filter((group) => group.entries.length > 0)
  const expanded = opened && opened.section === section ? opened.group
    : groups.find((group) => group.entries.some(([key]) => key === section))?.id
  const labelFor = (key: AdminSection, label: string) =>
    key === 'members' && membersBadgeCount > 0 ? `${label} ${membersBadgeCount}` : label

  return <nav className="admin-navigation" aria-label="Yönetim bölümleri">
    <span className="admin-navigation-heading">BÖLÜMLER</span>
    <label className="admin-navigation-mobile">Bölüm seç
      <select value={section ?? ''} disabled={busy || allowedSections.length === 0}
        onChange={(event) => {
          const next = allowedSections.find(([key]) => key === event.target.value)?.[0]
          if (next) onNavigate(next)
        }}>
        {groups.map((group) => <optgroup key={group.id} label={group.label}>
          {group.entries.map(([key, label]) => <option key={key} value={key}>{labelFor(key, label)}</option>)}
        </optgroup>)}
      </select>
    </label>
    {groups.map((group) => (
      <div className="admin-navigation-group" key={group.id}>
        <button type="button" className={`admin-navigation-group-toggle${group.entries.some(([key]) => key === section) ? ' is-current' : ''}`}
          aria-expanded={expanded === group.id} aria-controls={`admin-navigation-${group.id}`}
          onClick={() => setOpened({ section, group: expanded === group.id ? '' : group.id })}>
          <span>{group.label}</span><span aria-hidden="true">{expanded === group.id ? '−' : '+'}</span>
        </button>
        <div id={`admin-navigation-${group.id}`} className="admin-navigation-group-items" hidden={expanded !== group.id}>
          {group.entries.map(([key, label]) => (
            <button key={key} data-audit-action={`section-${key}`} className={section === key ? 'active' : ''} aria-current={section === key ? 'page' : undefined} disabled={busy} onClick={() => onNavigate(key)}>{labelFor(key, label)}</button>
          ))}
        </div>
      </div>
    ))}
  </nav>
}
