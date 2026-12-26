import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AppHost from '../../src/components/AppHost.jsx'

const session = {
  approved: true, source: 'store', root: 'initial', records: {},
  pkg: { manifest: { name: 'Router' }, html: window.fixture }
}
function Host() {
  const [snapshot, publish] = useState(session)
  return createElement(AppHost, {
    session: snapshot, name: 'Connected', writable: true,
    commit: async (message, source) => {
      if (source !== snapshot || message.root !== snapshot.root) throw new Error('Unexpected snapshot')
      const next = { ...snapshot.records }
      for (const item of message.changes) {
        if (item.delete) delete next[item.path]
        else next[item.path] = item.value
      }
      publish({ ...snapshot, root: crypto.randomUUID(), records: next })
    },
    onEditing: editing => { document.body.dataset.editing = String(editing) }
  })
}
createRoot(document.getElementById('app')).render(createElement(Host))
