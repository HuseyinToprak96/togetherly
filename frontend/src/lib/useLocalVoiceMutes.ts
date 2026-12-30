import { useCallback, useEffect, useState } from 'react'

type StoredVoiceMutes = {
  key: string
  accountIds: ReadonlySet<string>
  error: string | null
}

function readVoiceMutes(key: string): StoredVoiceMutes {
  try {
    const stored = localStorage.getItem(key)
    if (stored === null) return { key, accountIds: new Set(), error: null }

    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed) || parsed.some((accountId) => typeof accountId !== 'string'))
      throw new Error('Invalid saved voice mutes.')

    return { key, accountIds: new Set(parsed), error: null }
  } catch {
    return { key, accountIds: new Set(), error: 'Susturulan kişiler yüklenemedi.' }
  }
}

export function useLocalVoiceMutes(accountId?: string | null) {
  const key = `togetherly:voice-mutes:${accountId ?? 'guest'}`
  const [stored, setStored] = useState(() => readVoiceMutes(key))
  const ready = stored.key === key

  useEffect(() => {
    if (!ready) setStored(readVoiceMutes(key))
  }, [key, ready])

  const setAccountMuted = useCallback((targetAccountId: string, muted: boolean) => {
    const current = stored.key === key ? stored.accountIds : readVoiceMutes(key).accountIds
    const accountIds = new Set(current)
    if (muted) accountIds.add(targetAccountId)
    else accountIds.delete(targetAccountId)

    let error: string | null = null
    try {
      localStorage.setItem(key, JSON.stringify([...accountIds]))
    } catch {
      error = 'Susturma tercihi bu cihazda kaydedilemedi.'
    }
    setStored({ key, accountIds, error })
  }, [key, stored])

  return {
    accountIds: ready ? stored.accountIds : new Set<string>(),
    error: ready ? stored.error : null,
    ready,
    setAccountMuted,
  }
}
