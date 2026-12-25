export const COFFEES = [
  { id: 'turkish', name: 'Türk kahvesi', price: 5 },
  { id: 'americano', name: 'Americano', price: 8 },
  { id: 'latte', name: 'Latte', price: 10 },
  { id: 'mocha', name: 'Mocha', price: 12 },
]

export const COFFEE_DURATION_MS = 5 * 60 * 1000
export const OWNER_PRICE = 20
export const OWNER_OFFER_MS = 30_000
export const TABLE_CAPACITIES = [2, 2, 2, 4]
export const PREVIEW_MEMBERS = [
  { id: 'deniz', name: 'Deniz', table: 0 },
  { id: 'kaan', name: 'Kaan', table: 1 },
  { id: 'ali', name: 'Ali', table: 2 },
  { id: 'zeynep', name: 'Zeynep', table: 3 },
  { id: 'mirmir', name: 'Mırmır', table: 3 },
  { id: 'you', name: 'Sen', table: null },
]

export function createPreviewState() {
  return {
    balance: 100,
    members: PREVIEW_MEMBERS.map((member, index) => ({ ...member, seatedOrder: member.table === null ? null : index })),
    nextOrder: PREVIEW_MEMBERS.length,
    ownership: TABLE_CAPACITIES.map(() => ({ ownerId: null, offer: null, declined: [] })),
    coffees: {},
  }
}

export function updateOwnership(state, now) {
  if (!Number.isFinite(now)) throw new Error('Teklif zamanı geçersiz.')
  const ownership = state.ownership.map((current, table) => {
    let { ownerId, offer, declined } = current
    const members = state.members.filter((member) => member.table === table)
    if (ownerId && !members.some((member) => member.id === ownerId)) {
      ownerId = null
      offer = null
      declined = []
    }
    if (offer && !members.some((member) => member.id === offer.memberId)) offer = null
    if (members.length === 0) return { ownerId: null, offer: null, declined: [] }
    declined = declined.filter((id) => members.some((member) => member.id === id))
    let start = now
    while (!ownerId) {
      if (offer && offer.expiresAt > now) break
      if (offer) {
        declined = [...declined, offer.memberId]
        start = offer.expiresAt
        offer = null
      }
      const next = members.filter((member) => !declined.includes(member.id))
        .sort((a, b) => a.seatedOrder - b.seatedOrder)[0]
      if (!next) break
      offer = { memberId: next.id, expiresAt: start + OWNER_OFFER_MS }
    }
    return { ownerId, offer, declined }
  })
  return { ...state, ownership }
}

export function selectTable(state, table, now = Date.now()) {
  if (!Number.isInteger(table) || table < 0 || table >= TABLE_CAPACITIES.length)
    throw new Error('Masa bulunamadı.')
  const me = state.members.find((member) => member.id === 'you')
  if (me.table !== table && state.members.filter((member) => member.table === table).length >= TABLE_CAPACITIES[table])
    throw new Error('Bu masada boş yer yok.')
  if (me.table === table) return updateOwnership(state, now)
  return updateOwnership({
    ...state,
    nextOrder: state.nextOrder + 1,
    members: state.members.map((member) => member.id === 'you' ? { ...member, table, seatedOrder: state.nextOrder } : member),
  }, now)
}

export function respondToOwnerOffer(state, accept, now) {
  const current = updateOwnership(state, now)
  const me = current.members.find((member) => member.id === 'you')
  const table = me.table
  const status = current.ownership[table]
  if (table === null || status?.offer?.memberId !== 'you') throw new Error('Geçerli bir sahiplik teklifin yok.')
  if (accept && current.balance < OWNER_PRICE) throw new Error('Örnek altın bakiyesi yetersiz.')
  const ownership = current.ownership.map((entry, index) => index !== table ? entry : accept
    ? { ownerId: 'you', offer: null, declined: [] }
    : { ...entry, offer: null, declined: [...entry.declined, 'you'] })
  return updateOwnership({ ...current, balance: current.balance - (accept ? OWNER_PRICE : 0), ownership }, now)
}

export function removeFromTable(state, memberId, now) {
  const current = updateOwnership(state, now)
  const me = current.members.find((member) => member.id === 'you')
  const target = current.members.find((member) => member.id === memberId)
  if (me.table === null || current.ownership[me.table].ownerId !== 'you') throw new Error('Yalnızca masa sahibi kişi çıkarabilir.')
  if (!target || target.id === 'you' || target.table !== me.table) throw new Error('Kişi masanda bulunamadı.')
  return updateOwnership({
    ...current,
    members: current.members.map((member) => member.id === memberId ? { ...member, table: null, seatedOrder: null } : member),
  }, now)
}

export function buyCoffee(state, coffeeId, recipientId, now) {
  const coffee = COFFEES.find((item) => item.id === coffeeId)
  const me = state.members.find((member) => member.id === 'you')
  const recipient = state.members.find((member) => member.id === recipientId)
  if (!coffee) throw new Error('Kahve bulunamadı.')
  if (me.table === null) throw new Error('Önce bir masaya otur.')
  if (!recipient || recipient.table !== me.table) throw new Error('Yalnızca kendi masandaki kişilere kahve alabilirsin.')
  if (state.balance < coffee.price) throw new Error('Örnek altın bakiyesi yetersiz.')
  if (!Number.isFinite(now)) throw new Error('Kahve zamanı geçersiz.')
  return {
    ...state,
    balance: state.balance - coffee.price,
    coffees: { ...state.coffees, [recipient.id]: { coffeeId, expiresAt: now + COFFEE_DURATION_MS } },
  }
}

export function activeCoffee(state, memberId, now) {
  const coffee = state.coffees[memberId]
  return coffee && coffee.expiresAt > now ? coffee : null
}
