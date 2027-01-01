import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { build, createServer } from 'vite'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { pages, pageData, searchIndex } from '../site/content.mjs'

const base = process.env.BASE_PATH || '/'
if (!/^\/(?:[\w.-]+\/)*$/.test(base)) throw new Error('Expected a site base path ending in /')
await build()
const template = await readFile('dist/index.html', 'utf8')
const server = await createServer({
  configFile: false,
  // Only load site modules for static rendering. Studio apps install independently.
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom'
})
try {
  const { default: Site } = await server.ssrLoadModule('/site/Site.jsx')
  for (const path of pages()) {
    const page = pageData(path, base)
    const markup = renderToString(createElement(Site, { page }))
    const data = JSON.stringify(page).replaceAll('<', '\\u003c')
    const title = (page.front.title || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const html = template.replace('<title>MALT', () => '<title>' + (title ? title + ' | ' : '') + 'MALT')
      .replace('<div id="root"></div>', () => '<div id="root">' + markup + '</div><script id="page-data" type="application/json">' + data + '</script>')
    if (!html.includes('id="page-data"')) throw new Error('Missing React mount point')
    const output = 'dist' + (path === '/' ? '/index' : path) + '.html'
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, html)
  }
  await writeFile('dist/search.json', JSON.stringify(searchIndex(base)))
  console.log('Rendered', pages().length, 'static React pages at', base)
} finally {
  await server.close()
}
