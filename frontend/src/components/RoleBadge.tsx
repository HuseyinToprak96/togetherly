import type { CSSProperties } from 'react'
import type { CustomRole } from '../lib/api'

export function RoleBadge({ role }: { role: CustomRole }) {
  const color = /^#[\da-f]{6}$/i.test(role.color) ? role.color : '#64748b'
  const channels = [1, 3, 5].map((index) => {
    const channel = parseInt(color.slice(index, index + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  const style = { '--role-color': color, '--role-text': luminance > 0.179 ? '#000' : '#fff' } as CSSProperties
  return <span className="admin-role-badge" style={style}>{role.name}{role.isSystem ? ' · Sistem' : ''}</span>
}
