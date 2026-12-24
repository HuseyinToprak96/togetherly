import { useSyncExternalStore } from 'react'
import { AUTH_TOKEN_KEY, getMyLikeCount } from '../lib/api'
import { getCachedProfileLikes, loadProfileLikes, subscribeProfileLikes } from '../lib/roomLikes'

export function ProfileLikeCount({ accountId }: { accountId: string }) {
  const token = localStorage.getItem(AUTH_TOKEN_KEY) ?? ''
  const current = useSyncExternalStore(subscribeProfileLikes,
    () => getCachedProfileLikes(accountId, token), () => null)

  if (current?.error) return <div className="profile-like-count" role="status">
    Beğeni sayısı alınamadı. <button type="button" className="link-button" onClick={() => void loadProfileLikes(accountId, token, getMyLikeCount, true)}>Tekrar dene</button>
  </div>
  if (current?.count == null) return <span className="profile-like-count" role="status">Beğeniler yükleniyor…</span>
  return <span className="profile-like-count" aria-label={`${current.count} beğeni`}>
    <span aria-hidden="true">♥</span> {current.count} beğeni
  </span>
}
