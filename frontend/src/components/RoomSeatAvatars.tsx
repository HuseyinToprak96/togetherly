import { Avatar } from '../lib/Avatar'

type Member = { displayName: string; avatarId?: string | null }

export function RoomSeatAvatars({ members, capacity }: { members: Member[]; capacity: number }) {
  const emptyCount = Math.max(0, capacity - members.length)
  return <>
    {members.map((member, index) => <div className="private-room-member" key={`${member.displayName}-${index}`}>
      <Avatar avatarId={member.avatarId} name={member.displayName} />
      <span title={member.displayName}>{member.displayName}</span>
    </div>)}
    {Array.from({ length: emptyCount }, (_, index) => <div className="private-room-member" key={`empty-${index}`}>
      <div className="room-seat-avatar-empty" role="img" aria-label="Boş koltuk" />
    </div>)}
  </>
}
