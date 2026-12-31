import React from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import Site from './Site.jsx'
import './custom.css'
import './site.css'
import './home.css'

const root = document.getElementById('root')
const data = document.getElementById('page-data')
if (data) {
  hydrateRoot(root, <Site page={JSON.parse(data.textContent)} />)
} else if (import.meta.env.DEV) {
  const base = import.meta.env.BASE_URL
  const path = '/' + location.pathname.slice(base.length).replace(/\.html$/, '')
  fetch(base + 'content.json?path=' + encodeURIComponent(path))
    .then((res) => res.json())
    .then((page) => {
      document.title = page.front.title ? page.front.title + ' | MALT' : 'MALT'
      createRoot(root).render(<Site page={page} />)
    })
}
