import { useEffect, useState } from 'react'
import { getMyLikeCount } from '../lib/api'

export function ProfileLikeCount({ accountId }: { accountId: string }) {
  const [result, setResult] = useState<{ accountId: string; count: number | null; error: boolean } | null>(null)
  const [retry, setRetry] = useState(0)
  const current = result?.accountId === accountId ? result : null

  useEffect(() => {
    const controller = new AbortController()
    let revision = 0
    const refresh = async () => {
      const request = ++revision
      try {
        const { count } = await getMyLikeCount(controller.signal)
        if (!controller.signal.aborted && request === revision) setResult({ accountId, count, error: false })
      } catch {
        if (!controller.signal.aborted && request === revision) setResult({ accountId, count: null, error: true })
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30000)
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [accountId, retry])

  if (current?.error) return <div className="profile-like-count" role="status">
    Beğeni sayısı alınamadı. <button type="button" className="link-button" onClick={() => setRetry((value) => value + 1)}>Tekrar dene</button>
  </div>
  if (current?.count == null) return <span className="profile-like-count" role="status">Beğeniler yükleniyor…</span>
  return <span className="profile-like-count" aria-label={`${current.count} beğeni`}>
    <span aria-hidden="true">♥</span> {current.count} beğeni
  </span>
}
