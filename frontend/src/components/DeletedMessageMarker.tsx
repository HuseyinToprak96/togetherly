export function DeletedMessageMarker() {
  return (
    <span className="deleted-message-marker" role="img" aria-label="Bu mesaj silindi" title="Bu mesaj silindi">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 1.5 15 14H1L8 1.5Z" />
        <path d="M8 5.2v4.3M8 11.6v.1" />
      </svg>
    </span>
  )
}
