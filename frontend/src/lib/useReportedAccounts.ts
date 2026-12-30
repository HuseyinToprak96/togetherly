import { useCallback, useEffect, useState } from 'react'
import { getMyReportedAccounts } from './api'

export function useReportedAccounts(enabled: boolean) {
  const [reportedAccountIds, setReportedAccountIds] = useState<ReadonlySet<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!enabled) {
      setReportedAccountIds(new Set())
      setError(null)
      return
    }
    try {
      const accounts = await getMyReportedAccounts()
      setReportedAccountIds(new Set(accounts.map((account) => account.accountId)))
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Raporlanan kişiler alınamadı.')
    }
  }, [enabled])

  useEffect(() => {
    const handleChange = () => { void refresh() }
    void refresh()
    window.addEventListener('togetherly:member-report-changed', handleChange)
    window.addEventListener('togetherly:session-changed', handleChange)
    return () => {
      window.removeEventListener('togetherly:member-report-changed', handleChange)
      window.removeEventListener('togetherly:session-changed', handleChange)
    }
  }, [refresh])

  return { reportedAccountIds, error }
}
