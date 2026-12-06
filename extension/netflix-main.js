// Runs in Netflix's page context so it can use Netflix's own player API for seeking.
window.addEventListener('message', (event) => {
  if (event.source !== window || event.data?.source !== 'togetherly-content' || event.data.type !== 'netflix-seek') return
  try {
    const videoPlayer = window.netflix.appContext.state.playerApp.getAPI().videoPlayer
    const player = videoPlayer.getVideoPlayerBySessionId(videoPlayer.getAllPlayerSessionIds()[0])
    player.seek(Math.round(event.data.position * 1000))
  } catch {
    const video = document.querySelector('video')
    if (video) video.currentTime = event.data.position
  }
})
