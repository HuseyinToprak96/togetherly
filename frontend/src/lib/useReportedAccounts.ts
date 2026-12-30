import { useCallback, useEffect, useRef, useState } from 'react'
import { getMyReportedAccounts } from './api'

export function useReportedAccounts(enabled: boolean) {
  const [reportedAccountIds, setReportedAccountIds] = useState<ReadonlySet<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const requestId = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++requestId.current
    if (!enabled) {
      setReportedAccountIds(new Set())
      setError(null)
      setReady(true)
      return
    }
    setReady(false)
    try {
      const accounts = await getMyReportedAccounts()
      if (request !== requestId.current) return
      setReportedAccountIds(new Set(accounts.map((account) => account.accountId)))
      setError(null)
      setReady(true)
    } catch (failure) {
      if (request !== requestId.current) return
      setError(failure instanceof Error ? failure.message : 'Raporlanan kişiler alınamadı.')
    }
  }, [enabled])

  useEffect(() => {
    const requests = requestId
    const handleChange = () => { void refresh() }
    const handleSessionChange = () => {
      setReportedAccountIds(new Set())
      setError(null)
      void refresh()
    }
    void refresh()
    window.addEventListener('togetherly:member-report-changed', handleChange)
    window.addEventListener('togetherly:session-changed', handleSessionChange)
    return () => {
      ++requests.current
      window.removeEventListener('togetherly:member-report-changed', handleChange)
      window.removeEventListener('togetherly:session-changed', handleSessionChange)
    }
  }, [refresh])

  return { reportedAccountIds, error, ready }
}
