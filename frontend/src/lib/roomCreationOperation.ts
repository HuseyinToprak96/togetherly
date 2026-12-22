export type PendingRoomCreation = { key: string; id: string; price: number; roomCardDay?: string }

const pendingMessage = 'Önce sonucu belirsiz önceki oda oluşturma işlemini aynı bilgilerle tekrar dene.'

async function withStorageLock<T>(action: () => T): Promise<T> {
  if (!globalThis.indexedDB) throw new Error('Oda oluşturmak için tarayıcı depolaması kullanılamıyor.')
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('togetherly-room-creation-lock', 1)
    let blocked = false
    open.onupgradeneeded = () => open.result.createObjectStore('locks')
    open.onerror = () => reject(open.error ?? new Error('Oda oluşturma kilidi açılamadı.'))
    open.onblocked = () => {
      blocked = true
      reject(new Error('Oda oluşturma kilidi başka bir sekmede engellendi.'))
    }
    open.onsuccess = () => {
      const database = open.result
      if (blocked) { database.close(); return }
      let transaction: IDBTransaction
      let request: IDBRequest
      try {
        // Readwrite transactions serialize the synchronous localStorage update across tabs.
        transaction = database.transaction('locks', 'readwrite')
        request = transaction.objectStore('locks').get('room-creation')
      } catch (error) {
        database.close()
        reject(error)
        return
      }
      let result: T
      let actionError: unknown
      request.onsuccess = () => {
        try { result = action() }
        catch (error) { actionError = error; transaction.abort() }
      }
      transaction.oncomplete = () => { database.close(); resolve(result) }
      transaction.onabort = () => {
        database.close()
        reject(actionError ?? transaction.error ?? new Error('Oda oluşturma kilidi iptal edildi.'))
      }
      transaction.onerror = () => {
        database.close()
        reject(transaction.error ?? new Error('Oda oluşturma kilidi alınamadı.'))
      }
    }
  })
}

export async function reserveRoomCreation(
  storageKey: string, key: string, price: number, roomCardDay?: string, pending?: PendingRoomCreation | null,
): Promise<PendingRoomCreation | null> {
  return withStorageLock(() => {
    const saved = localStorage.getItem(storageKey)
    const current: PendingRoomCreation | null = saved ? JSON.parse(saved) : null
    if (current && (!pending || current.id !== pending.id)) throw new Error(pendingMessage)
    if (pending) {
      if (pending.key !== key || pending.price !== price || pending.roomCardDay !== roomCardDay ||
          (current && (current.key !== pending.key || current.price !== pending.price || current.roomCardDay !== pending.roomCardDay)))
        throw new Error(pendingMessage)
      if (!current) localStorage.setItem(storageKey, JSON.stringify(pending))
      return pending
    }
    if (price <= 0 && !roomCardDay) return null
    if (!globalThis.crypto?.randomUUID) throw new Error('Oda oluşturmak için HTTPS gerekli.')
    const operation = { key, id: crypto.randomUUID(), price, roomCardDay }
    localStorage.setItem(storageKey, JSON.stringify(operation))
    return operation
  })
}

export async function clearRoomCreation(storageKey: string, operationId: string): Promise<void> {
  await withStorageLock(() => {
    const saved = localStorage.getItem(storageKey)
    const current: PendingRoomCreation | null = saved ? JSON.parse(saved) : null
    if (current?.id === operationId) localStorage.removeItem(storageKey)
  })
}
