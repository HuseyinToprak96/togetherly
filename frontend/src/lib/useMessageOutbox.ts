import { useCallback, useEffect, useRef, useState } from 'react'
import { AUTH_TOKEN_KEY, getCurrentAccount, type DirectMessage, type QueuedMessageTerms } from './api'
import { enqueueMessage, OUTBOX_CHANGED, processOutbox, readOutbox, retryMessage, withOutboxLock, type OutboxMessage } from './messageOutbox'

type Identity = { token: string; accountId: string; verified: boolean }

export function useMessageOutbox(sessionToken: string | null, onSent: (message: DirectMessage) => void) {
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [snapshot, setSnapshot] = useState<{ token: string; accountId: string; messages: OutboxMessage[] } | null>(null)
  const [errorState, setErrorState] = useState<{ token: string | null; message: string | null } | null>(null)
  const onSentRef = useRef(onSent)
  useEffect(() => { onSentRef.current = onSent }, [onSent])
  const setError = useCallback((message: string | null) => setErrorState({ token: sessionToken, message }), [sessionToken])
  const accountId = identity?.token === sessionToken ? identity.accountId : null
  const verified = identity?.token === sessionToken && identity.verified

  useEffect(() => {
    let active = true
    let loading = false
    let verifiedAccount = false
    let cacheKey: string | null = null
    if (!sessionToken) return () => { active = false }
    const current = () => active && localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken

    const verify = async () => {
      if (!cacheKey || loading || verifiedAccount || !current()) return
      loading = true
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), 20_000)
      try {
        const account = await getCurrentAccount(controller.signal)
        if (!current()) return
        localStorage.setItem(cacheKey, account.id)
        verifiedAccount = true
        setIdentity({ token: sessionToken, accountId: account.id, verified: true })
        setError(null)
      } catch (cause) {
        if (current()) setError(cause instanceof Error && cause.name !== 'AbortError'
          ? `Hesap doğrulanamadı: ${cause.message}`
          : 'Hesap doğrulanamadı; bağlantı bekleniyor.')
      } finally {
        window.clearTimeout(timer)
        loading = false
      }
    }
    const start = async () => {
      try {
        if (!crypto.subtle) throw new Error('Mesaj kuyruğu için güvenli bağlantı gerekli.')
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionToken))
        cacheKey = `togetherly:outbox-account:${Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
        const cached = localStorage.getItem(cacheKey)
        if (current() && cached) setIdentity({ token: sessionToken, accountId: cached, verified: false })
        await verify()
      } catch (cause) {
        if (current()) setError(cause instanceof Error ? cause.message : 'Mesaj kuyruğu açılamadı.')
      }
    }
    void start()
    const timer = window.setInterval(() => void verify(), 10_000)
    const online = () => void verify()
    window.addEventListener('online', online)
    window.addEventListener('focus', online)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('online', online)
      window.removeEventListener('focus', online)
    }
  }, [sessionToken, setError])

  useEffect(() => {
    if (!accountId || !sessionToken) return
    let active = true
    let running = false
    const current = () => active && localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken
    const refresh = () => {
      if (!current()) return
      try { setSnapshot({ token: sessionToken, accountId, messages: readOutbox(accountId) }) }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Bekleyen mesajlar okunamadı.') }
    }
    const run = async () => {
      refresh()
      if (!verified || running || !current()) return
      running = true
      try {
        await withOutboxLock((guard) => processOutbox(accountId, sessionToken, guard, (message) => onSentRef.current(message), current))
      } catch (cause) {
        if (current()) setError(cause instanceof Error ? cause.message : 'Bekleyen mesajlar gönderilemedi.')
      } finally {
        running = false
        refresh()
      }
    }
    const kick = () => { void run() }
    kick()
    const timer = window.setInterval(kick, 10_000)
    window.addEventListener('online', kick)
    window.addEventListener('focus', kick)
    window.addEventListener('storage', kick)
    window.addEventListener(OUTBOX_CHANGED, kick)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('online', kick)
      window.removeEventListener('focus', kick)
      window.removeEventListener('storage', kick)
      window.removeEventListener(OUTBOX_CHANGED, kick)
    }
  }, [accountId, sessionToken, verified, setError])

  const enqueue = useCallback((
    friendId: string, friendName: string, text: string, replyToMessageId?: string,
    terms?: Omit<QueuedMessageTerms, 'operationId'>,
  ) => {
    if (!accountId || !sessionToken || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken)
      throw new Error('Hesap bilgisi henüz hazır değil; mesajın kaydedilmedi.')
    enqueueMessage(accountId, friendId, friendName, text, replyToMessageId, terms)
  }, [accountId, sessionToken])

  const retry = useCallback((message: OutboxMessage) => {
    try { retryMessage(message); setError(null) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Mesaj yeniden denenemedi.') }
  }, [setError])

  const messages = snapshot?.token === sessionToken && snapshot.accountId === accountId ? snapshot.messages : []
  const error = errorState?.token === sessionToken ? errorState.message : null
  return { messages, error, enqueue, retry }
}
