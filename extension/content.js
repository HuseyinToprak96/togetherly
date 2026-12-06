// Runs on streaming sites. Observes the page's own <video> element and applies room commands to it.
;(() => {
  const host = location.hostname
  const provider = host.includes('netflix') ? 'netflix' : host.includes('disneyplus') ? 'disney' : host.includes('primevideo') ? 'prime' : 'max'
  let video = null
  let suppressUntil = 0

  // Pick the largest playing-capable video (some sites keep hidden preview videos around).
  function findVideo() {
    const videos = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 || v.src || v.currentSrc)
    return videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? null
  }

  function publish(action) {
    if (!video) return
    if (action !== 'heartbeat' && Date.now() < suppressUntil) action = 'heartbeat'
    const state = { provider, action, position: video.currentTime, paused: video.paused, url: location.href, at: Date.now() }
    chrome.runtime.sendMessage({ type: 'TOGETHERLY_PLAYBACK', state }).catch(() => undefined)
  }

  function attach(next) {
    if (next === video) return
    video = next
    if (video.dataset.togetherlyAttached) return
    video.dataset.togetherlyAttached = 'true'
    video.addEventListener('play', () => video === next && publish('play'))
    video.addEventListener('pause', () => video === next && !next.ended && publish('pause'))
    video.addEventListener('seeked', () => video === next && publish('seek'))
    video.addEventListener('ended', () => video === next && publish('ended'))
    publish('heartbeat')
  }

  new MutationObserver(() => {
    const found = findVideo()
    if (found) attach(found)
  }).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(() => {
    const found = findVideo()
    if (found) attach(found)
    publish('heartbeat')
  }, 2000)

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type !== 'TOGETHERLY_COMMAND' || !video) return
    suppressUntil = Date.now() + 1000
    if (message.action === 'play') video.play().catch(() => undefined)
    if (message.action === 'pause') video.pause()
    if (message.action === 'seek' && typeof message.position === 'number') {
      // Netflix crashes when currentTime is set directly; its own player API is used via netflix-main.js.
      if (provider === 'netflix') window.postMessage({ source: 'togetherly-content', type: 'netflix-seek', position: message.position }, location.origin)
      else video.currentTime = message.position
    }
  })
})()
