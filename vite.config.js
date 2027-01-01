import { defineConfig } from 'vite'
import { pages, pageData, searchIndex } from './site/content.mjs'

const base = process.env.BASE_PATH || '/'
export default defineConfig({
  base, publicDir: 'docs/public',
  plugins: [{
    name: 'site-development',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url, 'http://localhost')
        if (url.pathname !== base + 'content.json' && url.pathname !== base + 'search.json') return next()
        const path = url.searchParams.get('path')
        const data = url.pathname.endsWith('search.json') ? searchIndex(base)
          : pageData(pages().includes(path) ? path : '/404', base)
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(data))
      })
      server.watcher.on('change', file => {
        if (file.endsWith('.md')) server.ws.send({ type: 'full-reload' })
      })
    }
  }]
})
