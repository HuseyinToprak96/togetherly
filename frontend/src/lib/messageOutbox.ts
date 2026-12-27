import { ApiError, AUTH_TOKEN_KEY, getDirectMessages, getMessageAccess, sendQueuedDirectMessage, type DirectMessage, type QueuedMessageTerms } from './api'

const PREFIX = 'togetherly:message-outbox:'
export const OUTBOX_CHANGED = 'togetherly:message-outbox-changed'
const TERMS_CHANGED = new Set([
  'Mesajlaşma koşulları değişti; güncel ücreti ve süreyi kontrol et.',
  'Mesajlaşma süresi doldu; yeni koşulları onayla.',
])

export type OutboxMessage = {
  id: string
  accountId: string
  friendId: string
  friendName: string
  text: string
  replyToMessageId?: string
  createdAt: number
  terms?: QueuedMessageTerms
  legacy?: { key: string; value: string }[]
  error?: string
  blocked?: boolean
}

function prefix(accountId: string) { return `${PREFIX}${accountId}:` }
function key(message: OutboxMessage) { return `${prefix(message.accountId)}${message.id}` }
function changed() { window.dispatchEvent(new Event(OUTBOX_CHANGED)) }

function validMessage(value: unknown, accountId: string, storageKey: string): value is OutboxMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Record<string, unknown>
  if (typeof message.id !== 'string' || storageKey !== `${prefix(accountId)}${message.id}` ||
      message.accountId !== accountId || typeof message.friendId !== 'string' ||
      typeof message.friendName !== 'string' || typeof message.text !== 'string' ||
      typeof message.createdAt !== 'number' || !Number.isFinite(message.createdAt) ||
      (message.replyToMessageId !== undefined && typeof message.replyToMessageId !== 'string') ||
      (message.error !== undefined && typeof message.error !== 'string') ||
      (message.blocked !== undefined && typeof message.blocked !== 'boolean')) return false
  if (message.legacy !== undefined) {
    if (!Array.isArray(message.legacy) || !message.legacy.every((item: unknown) => {
      if (!item || typeof item !== 'object') return false
      const legacy = item as Record<string, unknown>
      return typeof legacy.key === 'string' &&
        legacy.key.startsWith(`togetherly:social-operation:${accountId}:direct-messages:`) &&
        typeof legacy.value === 'string'
    })) return false
  }
  if (message.terms === undefined) return true
  if (!message.terms || typeof message.terms !== 'object') return false
  const terms = message.terms as Record<string, unknown>
  return typeof terms.operationId === 'string' && typeof terms.expectedPrice === 'number' &&
    (terms.expectedDurationMinutes === null || typeof terms.expectedDurationMinutes === 'number') &&
    typeof terms.confirmStart === 'boolean'
}

export function readOutbox(accountId: string): OutboxMessage[] {
  const messages: OutboxMessage[] = []
  for (let index = 0; index < localStorage.length; index++) {
    const storageKey = localStorage.key(index)
    if (!storageKey?.startsWith(prefix(accountId))) continue
    const raw = localStorage.getItem(storageKey)
    if (raw === null) continue
    let value: unknown
    try { value = JSON.parse(raw) } catch { throw new Error('Bekleyen mesajlar okunamadı; kayıtlar korunuyor.') }
    if (!validMessage(value, accountId, storageKey)) throw new Error('Bekleyen mesaj bilgisi geçersiz; kayıtlar korunuyor.')
    messages.push(value)
  }
  return messages.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

function save(message: OutboxMessage) {
  localStorage.setItem(key(message), JSON.stringify(message))
  changed()
}

export function enqueueMessage(
  accountId: string, friendId: string, friendName: string, text: string, replyToMessageId?: string,
  terms?: Omit<QueuedMessageTerms, 'operationId'>,
) {
  const previous = readOutbox(accountId)
  if (!globalThis.crypto?.randomUUID) throw new Error('Mesaj kuyruğu için güvenli bağlantı gerekli.')
  const id = crypto.randomUUID()
  const message: OutboxMessage = {
    id, accountId, friendId, friendName, text, replyToMessageId,
    terms: terms ? { ...terms, operationId: id } : undefined,
    createdAt: previous.reduce((latest, item) => Math.max(latest, item.createdAt + 1), Date.now()),
  }
  save(message)
}

export function retryMessage(message: OutboxMessage) {
  const current = readOutbox(message.accountId).find((item) => item.id === message.id)
  if (current?.blocked) save({ ...current, blocked: false, error: undefined })
}

type LockGuard = () => Promise<boolean>

class LegacyOutboxError extends Error {}

async function findLegacyTerms(message: OutboxMessage): Promise<{ terms: QueuedMessageTerms; legacy: { key: string; value: string }[] } | null> {
  const hash = async (value: string) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  const recipientKey = `togetherly:social-operation:${message.accountId}:direct-messages:${await hash(message.friendId)}`
  const fingerprint = await hash(message.text)
  const contentKey = `${recipientKey}:${fingerprint}`
  let selected: { terms: QueuedMessageTerms; legacy: { key: string; value: string }[] } | null = null
  for (const storageKey of [contentKey, recipientKey]) {
    const raw = localStorage.getItem(storageKey)
    if (raw === null) continue
    let value: unknown
    try { value = JSON.parse(raw) } catch { throw new LegacyOutboxError('Önceki mesaj işlemi okunamadı; kayıtlar korunuyor.') }
    if (!value || typeof value !== 'object') throw new LegacyOutboxError('Önceki mesaj işlemi geçersiz; kayıtlar korunuyor.')
    const pending = value as Record<string, unknown>
    if (typeof pending.fingerprint !== 'string' || typeof pending.operationId !== 'string' ||
        typeof pending.expectedPrice !== 'number' ||
        !(pending.expectedDurationMinutes === null || typeof pending.expectedDurationMinutes === 'number') ||
        typeof pending.confirmStart !== 'boolean')
      throw new LegacyOutboxError('Önceki mesaj işlemi geçersiz; kayıtlar korunuyor.')
    if (pending.fingerprint !== fingerprint) {
      if (storageKey === contentKey) throw new LegacyOutboxError('Önceki mesaj işlemi içerikle eşleşmiyor.')
      continue
    }
    if (!selected) {
      selected = {
        terms: {
          operationId: pending.operationId, expectedPrice: pending.expectedPrice,
          expectedDurationMinutes: pending.expectedDurationMinutes, confirmStart: pending.confirmStart,
        },
        legacy: [{ key: storageKey, value: raw }],
      }
    } else if (pending.operationId === selected.terms.operationId) {
      selected.legacy.push({ key: storageKey, value: raw })
    }
  }
  return selected
}

async function lease(owner: string, release = false): Promise<boolean> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('togetherly-message-outbox-lock', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('locks')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error ?? new Error('Mesaj kuyruğu kilidi açılamadı.'))
    open.onblocked = () => reject(new Error('Mesaj kuyruğu kilidi başka bir sekmede engellendi.'))
  })
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction('locks', 'readwrite')
      const store = transaction.objectStore('locks')
      const request = store.get('sender')
      let acquired = false
      request.onsuccess = () => {
        const existing = request.result as { owner: string; expiresAt: number } | undefined
        if (release) {
          if (existing?.owner === owner) store.delete('sender')
        } else if (!existing || existing.owner === owner || existing.expiresAt <= Date.now()) {
          store.put({ owner, expiresAt: Date.now() + 45_000 }, 'sender')
          acquired = true
        }
      }
      transaction.oncomplete = () => resolve(acquired)
      transaction.onerror = () => reject(transaction.error ?? new Error('Mesaj kuyruğu kilidi alınamadı.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Mesaj kuyruğu kilidi iptal edildi.'))
    })
  } finally { database.close() }
}

export async function withOutboxLock(run: (guard: LockGuard) => Promise<void>): Promise<void> {
  if (navigator.locks) {
    await navigator.locks.request('togetherly-message-outbox', { ifAvailable: true }, async (lock) => {
      if (lock) await run(async () => true)
    })
    return
  }
  if (!globalThis.indexedDB) throw new Error('Mesaj kuyruğu için tarayıcı depolaması kullanılamıyor.')
  const owner = crypto.randomUUID()
  if (!await lease(owner)) return
  try { await run(() => lease(owner)) }
  finally { await lease(owner, true) }
}

async function findSentReply(
  message: OutboxMessage, operationId: string, sessionToken: string, signal: AbortSignal, isActive: () => boolean,
): Promise<DirectMessage | null> {
  let cursor: string | undefined
  for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
    if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken)
      throw new Error('Oturum değişti; mesaj beklemede tutuluyor.')
    const page = await getDirectMessages(message.friendId, cursor, signal)
    const sent = page.messages.find((item) => item.id === operationId && item.fromAccountId === message.accountId &&
      item.toAccountId === message.friendId && item.text === message.text)
    if (sent) return sent
    if (!page.hasMore) return null
    const next = page.messages[0]?.id
    if (!next || next === cursor) throw new Error('Mesaj geçmişi doğrulanamadı.')
    cursor = next
  }
  return null
}

export async function processOutbox(
  accountId: string, sessionToken: string, guard: LockGuard,
  onSent: (message: DirectMessage) => void,
  isActive: () => boolean,
) {
  const triedFriends = new Set<string>()
  while (isActive() && localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken && await guard()) {
    const messages = readOutbox(accountId)
    const firstByFriend = new Map<string, OutboxMessage>()
    for (const message of messages) if (!firstByFriend.has(message.friendId)) firstByFriend.set(message.friendId, message)
    const message = [...firstByFriend.values()].find((item) => !item.blocked && !triedFriends.has(item.friendId))
    if (!message) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 20_000)
    try {
      let terms = message.terms
      let legacy = message.legacy
      if (!terms) {
        const previous = await findLegacyTerms(message)
        if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
        const latest = readOutbox(accountId).find((item) => item.id === message.id)
        if (!latest || JSON.stringify(latest) !== JSON.stringify(message)) continue
        if (previous) {
          terms = previous.terms
          legacy = previous.legacy
          save({ ...message, terms, legacy, error: undefined })
        }
      }
      if (!terms) {
        const access = await getMessageAccess(message.friendId, controller.signal)
        if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
        const confirmStart = !access.active && access.price > 0
        let approved = true
        if (confirmStart) {
          const duration = access.durationMinutes === null ? '' : `, ${access.durationMinutes} dakika`
          approved = window.confirm(`Ücret: ${access.price} altın${duration}. Devam edilsin mi?`)
        }
        if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
        const latest = readOutbox(accountId).find((item) => item.id === message.id)
        if (!latest || JSON.stringify(latest) !== JSON.stringify(message)) continue
        if (!approved) {
          save({ ...message, blocked: true, error: 'Ücret onaylanmadı. Mesaj bekliyor.' })
          triedFriends.add(message.friendId)
          continue
        }
        terms = { operationId: message.id, expectedPrice: access.price, expectedDurationMinutes: access.durationMinutes, confirmStart }
        save({ ...message, terms, error: undefined })
      }
      if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
      let result: DirectMessage
      try {
        result = await sendQueuedDirectMessage(message.friendId, message.text, message.replyToMessageId, terms, sessionToken, controller.signal)
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 404 || !message.replyToMessageId) throw cause
        const sent = await findSentReply(message, terms.operationId, sessionToken, controller.signal, isActive)
        if (!sent) throw cause
        result = sent
      }
      if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
      for (const item of legacy ?? []) {
        if (localStorage.getItem(item.key) === item.value) localStorage.removeItem(item.key)
      }
      localStorage.removeItem(key(message))
      changed()
      if (isActive() && localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken) onSent(result)
    } catch (error) {
      if (!isActive() || localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken || !await guard()) return
      const current = readOutbox(accountId).find((item) => item.id === message.id)
      if (!current) continue
      const blocked = error instanceof LegacyOutboxError ||
        (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429)
      const termsChanged = error instanceof ApiError && error.status === 409 && TERMS_CHANGED.has(error.message)
      if (termsChanged) {
        for (const item of current.legacy ?? []) {
          if (localStorage.getItem(item.key) === item.value) localStorage.removeItem(item.key)
        }
      }
      save({
        ...current,
        terms: termsChanged ? undefined : current.terms,
        legacy: termsChanged ? undefined : current.legacy,
        blocked,
        error: blocked && error instanceof Error ? error.message : 'Bağlantı bekleniyor. Mesaj otomatik gönderilecek.',
      })
      triedFriends.add(message.friendId)
    } finally { window.clearTimeout(timer) }
  }
}
