// Runs on the GatherMates web app and bridges window.postMessage <-> extension background worker.
;(() => {
  const announce = () => window.postMessage({ source: 'togetherly-extension', type: 'ready' }, location.origin)

  chrome.runtime.sendMessage({ type: 'TOGETHERLY_APP_HELLO' }).catch(() => undefined)

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'togetherly-app') return
    if (event.data.type === 'ping') announce()
    if (event.data.type === 'command') {
      const { action, position } = event.data
      chrome.runtime.sendMessage({ type: 'TOGETHERLY_COMMAND', action, position }).catch(() => undefined)
    }
  })

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'TOGETHERLY_PLAYBACK') window.postMessage({ source: 'togetherly-extension', type: 'playback', state: message.state }, location.origin)
  })

  announce()
  window.addEventListener('DOMContentLoaded', announce)
})()
