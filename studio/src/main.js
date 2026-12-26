import { createApp } from 'vue'
import MaltApp from './components/MaltApp.vue'
import './style.css'
import './console.css'
import './login.css'

if (new URLSearchParams(location.search).get('app') === 'obsidian') {
  import('./components/ObsidianWorkspace.vue').then(({ default: workspace }) => createApp(workspace).mount('#app'))
} else {
  createApp(MaltApp).mount('#app')
}
