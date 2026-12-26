import { createApp, h } from 'vue'
import AppHost from '../../src/components/AppHost.vue'

const session = {
  source: 'store', root: 'initial', records: {},
  pkg: { manifest: { name: 'Router' }, html: window.fixture }
}
createApp({
  render: () => h(AppHost, {
    session, name: 'Connected', writable: true,
    commit: () => { throw new Error('Unexpected write') },
    onEditing: editing => { document.body.dataset.editing = String(editing) }
  })
}).mount('#app')
