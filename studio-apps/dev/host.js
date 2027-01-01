import { applyCommit, attachMock, initialState } from './mock.js'

// A readwrite transaction serializes writes across tabs, including first
// launch. BroadcastChannel only signals a change. Its payload is never data.
async function openStore(id) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('studio-mock', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('sessions')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  function update(transform) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readwrite')
      const store = tx.objectStore('sessions')
      const read = store.get(id)
      let result, failure
      read.onsuccess = () => {
        try {
          result = transform(read.result)
          if (read.result !== result) store.put(result, id)
        } catch (err) {
          failure = err
          tx.abort()
        }
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(failure ?? tx.error)
    })
  }
  return {
    read: initial => update(state => state ?? initialState(initial)),
    commit: data => update(state => applyCommit(state, data)),
    close: () => db.close()
  }
}

async function start() {
  const frame = document.querySelector('iframe')
  const preview = new URLSearchParams(location.search).get('mode') === 'preview'
  const { id, name, initial } = await fetch('./fixture.json', { cache: 'no-store' }).then(res => res.json())
  const store = await openStore(id)
  const changes = new BroadcastChannel('studio-mock:' + id)
  let client
  const language = document.querySelector('select')
  language.onchange = () => client?.sync()
  const reminders = document.querySelector('input')
  const output = document.querySelector('output')
  reminders.disabled = preview
  let timer
  function clearReminder() {
    clearTimeout(timer)
    output.textContent = ''
  }
  reminders.onchange = () => {
    clearReminder()
    client?.sync()
  }
  document.addEventListener('visibilitychange', clearReminder)
  document.addEventListener('focusin', clearReminder)
  window.addEventListener('blur', clearReminder)
  let editing = false
  let queued = false
  function notify() {
    if (editing) queued = true
    else client?.refresh().catch(reportError)
  }
  changes.onmessage = notify
  window.addEventListener('focus', notify)
  document.addEventListener('visibilitychange', notify)
  window.addEventListener('message', async event => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow ||
        event.data !== 'studio-mock-ready' || !event.ports[0]) return
    client?.close()
    clearReminder()
    reminders.checked = false
    editing = queued = false
    client = attachMock(event.ports[0], {
      name, store, initial, writable: !preview,
      locale: () => language.value,
      remindersEnabled: () => reminders.checked,
      notify(text) {
        if (document.visibilityState !== 'visible' || !document.hasFocus() || document.activeElement !== frame) return false
        clearReminder()
        output.textContent = name + ' · ' + text
        timer = setTimeout(clearReminder, 6000)
        return true
      },
      onCommit: () => changes.postMessage('change'),
      onEditing(value) {
        editing = value
        if (!editing && queued) {
          queued = false
          notify()
        }
      }
    })
    await client.refresh()
  })
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    client?.close()
    changes.close()
    store.close()
  })
  window.addEventListener('pageshow', notify)
  document.title = name + ' · Studio Mock'
  document.querySelector('strong').textContent = name
  const link = document.querySelector('a')
  link.href = preview ? './' : '?mode=preview'
  link.textContent = preview ? 'Switch to editing' : 'Read-only preview'
  document.querySelector('span').textContent = preview ? 'Mock · Read only' : 'Mock · Local changes'
  frame.src = '../'
}
start().catch(error => {
  document.querySelector('span').textContent = error.message
  console.error(error)
})
