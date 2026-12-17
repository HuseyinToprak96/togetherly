export function MessageActionIcons({ own, onReply, onEdit, onDelete }: {
  own: boolean
  onReply: () => void
  onEdit?: () => void
  onDelete?: () => void
}) {
  return (
    <div className="message-action-icons" role="group" aria-label="Mesaj işlemleri" onPointerDown={(event) => event.stopPropagation()}>
      <button type="button" aria-label="Cevapla" title="Cevapla" onClick={onReply}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 14 4 9l5-5" /><path d="M4 9h9a7 7 0 0 1 7 7v3" />
        </svg>
      </button>
      {own && <>
        <button type="button" aria-label="Düzenle" title="Düzenle" onClick={onEdit}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
          </svg>
        </button>
        <button type="button" className="danger" aria-label="Herkesten sil" title="Herkesten sil" onClick={onDelete}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6" />
          </svg>
        </button>
      </>}
    </div>
  )
}
