import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activeCoffee, buyCoffee, COFFEES, COFFEE_DURATION_MS, createPreviewState, OWNER_OFFER_MS,
  removeFromTable, respondToOwnerOffer, selectTable, updateOwnership,
} from '../src/lib/meetingPointPreviewState.mjs'

test('kahve yalnızca oturulan masadaki kişilere örnek altın karşılığında alınır', () => {
  const initial = createPreviewState()
  assert.throws(() => buyCoffee(initial, 'turkish', 'you', 1000), /Önce bir masaya/)
  const seated = selectTable(initial, 0)
  assert.throws(() => buyCoffee(seated, 'latte', 'kaan', 1000), /kendi masandaki/)
  const bought = buyCoffee(seated, 'turkish', 'deniz', 1000)
  assert.equal(bought.balance, 95)
  assert.equal(activeCoffee(bought, 'deniz', 1000).expiresAt, 1000 + COFFEE_DURATION_MS)
  assert.equal(activeCoffee(bought, 'deniz', 1000 + COFFEE_DURATION_MS), null)
  assert.equal(Math.min(...COFFEES.map((coffee) => coffee.price)), 5)
})

test('sahiplik teklifi oturma sırasıyla ve otuz saniyelik süreyle ilerler', () => {
  const seated = selectTable(createPreviewState(), 0, 1000)
  assert.equal(seated.ownership[0].offer.memberId, 'deniz')
  assert.equal(updateOwnership(seated, 1000 + OWNER_OFFER_MS - 1).ownership[0].offer.memberId, 'deniz')
  const offered = updateOwnership(seated, 1000 + OWNER_OFFER_MS)
  assert.deepEqual(offered.ownership[0].offer, { memberId: 'you', expiresAt: 1000 + 2 * OWNER_OFFER_MS })
  assert.equal(updateOwnership(offered, 1000 + 2 * OWNER_OFFER_MS).ownership[0].offer, null)
  assert.throws(() => respondToOwnerOffer(offered, true, 1000 + 2 * OWNER_OFFER_MS), /teklifin yok/)
})

test('sahiplik kabulü yirmi örnek altın harcar; sadece sahip kişiyi çıkarabilir', () => {
  const seated = selectTable(createPreviewState(), 0, 1000)
  const offered = updateOwnership(seated, 1000 + OWNER_OFFER_MS)
  assert.throws(() => removeFromTable(offered, 'deniz', 31_000), /Yalnızca masa sahibi/)
  assert.throws(() => respondToOwnerOffer({ ...offered, balance: 19 }, true, 31_000), /yetersiz/)
  const owner = respondToOwnerOffer(offered, true, 31_000)
  assert.equal(owner.balance, 80)
  assert.equal(owner.ownership[0].ownerId, 'you')
  assert.throws(() => removeFromTable(owner, 'kaan', 32_000), /masanda bulunamadı/)
  assert.equal(removeFromTable(owner, 'deniz', 32_000).members.find((member) => member.id === 'deniz').table, null)
  const moved = selectTable(owner, 1, 32_000)
  assert.equal(moved.ownership[0].ownerId, null)
  assert.equal(moved.ownership[0].offer.memberId, 'deniz')
})

test('reddedilen sahiplik ücretsizdir ve sonraki kişiye geçer', () => {
  let state = selectTable(createPreviewState(), 0, 1000)
  state = { ...state, members: state.members.map((member) => member.id === 'deniz' ? { ...member, seatedOrder: 100 } : member) }
  state = { ...state, ownership: state.ownership.map((item, index) => index === 0 ? { ...item, offer: null } : item) }
  state = updateOwnership(state, 1000)
  assert.equal(state.ownership[0].offer.memberId, 'you')
  state = respondToOwnerOffer(state, false, 2000)
  assert.equal(state.balance, 100)
  assert.equal(state.ownership[0].offer.memberId, 'deniz')
})

test('yeni kahve öncekinin yerini alır ve beş dakikayı yeniden başlatır', () => {
  const seated = selectTable(createPreviewState(), 0)
  const first = buyCoffee(seated, 'turkish', 'you', 1000)
  const next = buyCoffee(first, 'latte', 'you', 11_000)
  assert.equal(next.balance, 85)
  assert.deepEqual(activeCoffee(next, 'you', 11_000), {
    coffeeId: 'latte', expiresAt: 11_000 + COFFEE_DURATION_MS,
  })
})

test('masa değişince kahve ve kalan süresi korunur; dolu masaya geçilemez', () => {
  const first = selectTable(createPreviewState(), 0)
  const bought = buyCoffee(first, 'turkish', 'you', 1000)
  const moved = selectTable(bought, 1)
  assert.equal(moved.members.find((member) => member.id === 'you').table, 1)
  assert.equal(activeCoffee(moved, 'you', 2000).expiresAt, 1000 + COFFEE_DURATION_MS)
  const full = { ...moved, members: moved.members.map((member) => member.id === 'zeynep' ? { ...member, table: 0 } : member) }
  assert.throws(() => selectTable(full, 0), /boş yer yok/)
  assert.throws(() => buyCoffee({ ...moved, balance: 4 }, 'turkish', 'you', 2000), /yetersiz/)
})
