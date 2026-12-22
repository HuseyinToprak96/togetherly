import type { RoomRights } from '../lib/api'

export function RoomCardSelection({ cards, price, goldBalance, goldEnabled, freeCreation, busy, onSelect, onBack }: {
  cards: RoomRights['cards']
  price: number
  goldBalance: number | null
  goldEnabled: boolean
  freeCreation: boolean
  busy: boolean
  onSelect: (day?: string) => void
  onBack: () => void
}) {
  return <section className="room-card-selection" aria-label="Oda oluşturma seçenekleri">
    <p className="room-create-note">{freeCreation
      ? 'Kart seçebilir veya kartsız ücretsiz oda oluşturabilirsin.'
      : 'Odanı oluşturmak için kullanacağın kartı seç.'}</p>
    <div className="room-card-selection-options">
      {([false, true] as const).map((unlimited) => {
        const available = cards.filter((card) => (card.expiresAt === null) === unlimited)
        if (!available.length) return null
        const card = available[0]
        return <article className="room-card-selection-option" key={unlimited ? 'unlimited' : 'daily'}>
          <span className="room-card-selection-icon" aria-hidden="true">{unlimited ? '🎫' : '🎟️'}</span>
          <strong>{unlimited ? 'Süresiz oda kartı' : 'Günlük oda kartı'}</strong>
          <span>{available.length} adet</span>
          {!unlimited && card.expiresAt !== null && <small>Son kullanım: {new Date(card.expiresAt).toLocaleString('tr-TR')}</small>}
          <button type="button" className="primary-button" disabled={busy} onClick={() => onSelect(card.day)}>Kullan</button>
        </article>
      })}
    </div>
    {freeCreation && <button type="button" className="secondary-button" disabled={busy} onClick={() => onSelect()}>
      Kartsız ücretsiz oluştur
    </button>}
    {!freeCreation && goldEnabled && price > 0 && <button type="button" className="secondary-button"
      disabled={busy || goldBalance === null || goldBalance < price} onClick={() => onSelect()}>
      {goldBalance !== null && goldBalance < price ? `Altın yetersiz · ${price} altın` : `${price} altınla oluştur`}
    </button>}
    <button type="button" className="ghost-button" disabled={busy} onClick={onBack}>Geri</button>
  </section>
}
