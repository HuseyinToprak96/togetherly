// Relays playback between GatherMates app tabs and streaming tabs. No credentials or media data are touched.
const appTabs = new Set()
const streamTabs = new Set()

chrome.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender.tab?.id
  if (tabId === undefined) return

  if (message.type === 'TOGETHERLY_APP_HELLO') {
    appTabs.add(tabId)
    return
  }
  if (message.type === 'TOGETHERLY_PLAYBACK') {
    streamTabs.add(tabId)
    for (const id of appTabs) chrome.tabs.sendMessage(id, message).catch(() => appTabs.delete(id))
    return
  }
  if (message.type === 'TOGETHERLY_COMMAND') {
    appTabs.add(tabId)
    for (const id of streamTabs) chrome.tabs.sendMessage(id, message).catch(() => streamTabs.delete(id))
  }
})

chrome.tabs.onRemoved.addListener((tabId) => {
  appTabs.delete(tabId)
  streamTabs.delete(tabId)
})
