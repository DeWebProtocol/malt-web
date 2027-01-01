import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import MaltApp from './components/MaltApp.jsx'
import './style.css'
import './console.css'
import './login.css'

const root = createRoot(document.getElementById('app'))
if (document.querySelector('meta[name="malt-desktop"]') && new URLSearchParams(location.search).get('app') === 'obsidian') {
  import('./components/ObsidianWorkspace.jsx').then(({ default: Workspace }) => root.render(createElement(Workspace)))
} else {
  root.render(createElement(MaltApp))
}
