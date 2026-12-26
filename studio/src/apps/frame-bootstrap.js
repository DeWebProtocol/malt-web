// Inlined before the app. Only the initial srcdoc can initiate a session.
(() => {
  // Returning to a fragmentless srcdoc entry can reload the iframe. Seed
  // the initial entry in place so Back stays in the same document, even
  // when a router starts before load. An empty fragment leaves hash === ''.
  if (location.href === 'about:srcdoc') {
    history.replaceState(history.state, '', 'about:srcdoc#')
  }
  const channel = new MessageChannel()
  parent.postMessage(document.currentScript.dataset.token, '*', [channel.port1])
  window.addEventListener('load', () => {
    window.dispatchEvent(new MessageEvent('message', {
      source: parent, data: 'studio-app', ports: [channel.port2]
    }))
  }, { once: true })
})()
