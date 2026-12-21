export function observeAppViewportHeight(root: Pick<HTMLElement, 'style'>, browserWindow: Window): () => void {
  const viewport = browserWindow.visualViewport
  const updateAppHeight = () => {
    root.style.setProperty('--app-height', `${viewport?.height ?? browserWindow.innerHeight}px`)
    const bottomInset = viewport ? Math.max(0, browserWindow.innerHeight - viewport.height - viewport.offsetTop) : 0
    root.style.setProperty('--app-viewport-bottom-inset', `${bottomInset}px`)
  }
  updateAppHeight()
  browserWindow.addEventListener('resize', updateAppHeight)
  viewport?.addEventListener('resize', updateAppHeight)
  viewport?.addEventListener('scroll', updateAppHeight)
  return () => {
    browserWindow.removeEventListener('resize', updateAppHeight)
    viewport?.removeEventListener('resize', updateAppHeight)
    viewport?.removeEventListener('scroll', updateAppHeight)
    root.style.removeProperty('--app-height')
    root.style.removeProperty('--app-viewport-bottom-inset')
  }
}
