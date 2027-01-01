import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AppHost from '../../src/components/AppHost.jsx'
import Topbar from '../../src/components/Topbar.jsx'
import AppNotices from '../../src/components/AppUpdateNotice.jsx'

const session = {
  approved: true, source: 'store', root: 'initial', records: {},
  pkg: { manifest: { name: 'Router' }, html: window.fixture }
}
function Host() {
  const [snapshot, publish] = useState(session)
  const frame = createElement(AppHost, {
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
  if (!window.layoutTest) return frame
  const model = {
    appSession: { ...snapshot, update: { manifest: { name: 'Router', version: '0.0.2' }, root: 'next' } },
    localHead: { root: snapshot.root }, selectedBucket: { name: 'My application' },
    appWritable: true, savedConflicts: [], accountInitial: 'A',
    currentBucketScope: () => ({ profile: 'test', bucketID: 'bkt_layout', baseURL: '/api' })
  }
  return createElement('section', { className: 'malt-app' },
    createElement(Topbar, { model }),
    createElement('main', { className: 'malt-app__main app-open' },
      createElement('section', { className: 'malt-app__content' },
        createElement('div', { className: 'workspace-notices' }, createElement(AppNotices, { model })),
        frame)))
}
createRoot(document.getElementById('app')).render(createElement(Host))
