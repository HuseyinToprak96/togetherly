export function observeRoomTitleOverflow(
  viewport: HTMLElement,
  text: HTMLElement,
  onChange: (distance: number) => void,
): () => void {
  const measure = () => {
    const distance = Math.max(0, text.scrollWidth - viewport.clientWidth)
    onChange(distance > 1 ? distance : 0)
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  observer?.observe(viewport)
  observer?.observe(text)
  window.addEventListener('resize', measure)
  measure()
  return () => {
    observer?.disconnect()
    window.removeEventListener('resize', measure)
  }
}
