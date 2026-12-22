import type { Account, Friend, RoomSummary, RoomThemeCatalog } from '../lib/api'
import { Avatar } from '../lib/avatars'
import type { RoomIconId } from '../lib/roomIcons'
import { roomThemeStyle } from '../lib/roomThemes'
import { PrivateRoomCard } from './PrivateRoomCard'

export function AvatarPackagePreview({ account, friend, name, isOneToOne, roomIcon, seatCount, themeId, catalog }: {
  account: Account; friend?: Friend; name: string; isOneToOne: boolean; roomIcon: RoomIconId
  seatCount: number; themeId: string | null; catalog: RoomThemeCatalog | null
}) {
  const theme = catalog?.themes.find((item) => item.id === themeId)
  const style = roomThemeStyle(themeId, catalog)
  if (!theme || !style) return null
  const room: RoomSummary = {
    id: 'preview', name: name.trim() || `${account.displayName} ${isOneToOne ? 'Odası' : 'odası'}`,
    joinCode: '', createdAt: '', isPublic: !isOneToOne, isOneToOne, roomIcon, themeId: theme.id,
    voiceCount: 0, voiceCapacity: isOneToOne ? 2 : seatCount, listenerCount: 0, voiceMembers: [],
    participants: [
      { displayName: account.displayName, avatarId: account.avatarId, isOwner: true },
      ...(isOneToOne && friend ? [{ displayName: friend.displayName, avatarId: friend.avatarId, isOwner: false }] : []),
    ],
  }
  return <section className="avatar-package-room-preview" aria-label="Avatar paketi oda ön izlemesi">
    <h3>Avatar paketi ön izlemesi · {theme.name}</h3>
    <p>Seçili avatarın arka planı oda açıldığında herkese uygulanır. Görünüm temsilidir.</p>
    <strong>Oda arka planı</strong>
    <div className="avatar-package-room-scene" style={style}>
      <Avatar avatarId={account.avatarId} name={account.displayName} />
      <span>{account.displayName}</span>
    </div>
    <strong>Oda kartı</strong>
    <PrivateRoomCard room={room} canJoin={false} roomAction={null} style={style} themeIsDark={theme.isDark}
      onJoin={() => {}} onUnlock={() => {}} onRemove={() => {}} />
  </section>
}
