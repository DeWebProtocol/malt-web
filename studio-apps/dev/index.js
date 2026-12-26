import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const prefix = '/__studio/'
const routes = new Map([
  [prefix, ['host.html', 'text/html']],
  [prefix + 'runtime.js', ['runtime.js', 'text/javascript']],
  [prefix + 'records.js', ['records.js', 'text/javascript']],
  [prefix + 'mock.js', ['mock.js', 'text/javascript']],
  [prefix + 'host.js', ['host.js', 'text/javascript']]
])

// Load after application modules have installed their message listener.
// The mock is for a developer's own code and has no production credentials.
const handshake = `
if (window !== window.parent) {
  addEventListener('load', () => {
    const channel = new MessageChannel()
    window.dispatchEvent(new MessageEvent('message', {
      source: window.parent, data: 'studio-app', ports: [channel.port1]
    }))
    parent.postMessage('studio-mock-ready', location.origin, [channel.port2])
  }, { once: true })
}`

async function configFile(root, file, optional = false) {
  try {
    return JSON.parse(await readFile(join(root, file), 'utf8'))
  } catch (error) {
    if (optional && error.code === 'ENOENT') return {}
    throw error
  }
}

async function fixture(root, bucket) {
  const manifest = await configFile(root, 'manifest.json')
  if (typeof manifest.id !== 'string' || !manifest.id || !manifest.name) throw new Error('Expected an application id and name')
  const id = createHash('sha256').update(JSON.stringify([root, manifest.id, bucket])).digest('hex')
  return JSON.stringify({ id, name: manifest.name, initial: await configFile(root, 'initial.json', true) })
}

export function studioDev({ bucket = 'default' } = {}) {
  return {
    name: 'studio-local-mock',
    apply: 'serve',
    configResolved(config) {
      if (config.base !== '/') throw new Error('Studio Mock requires Vite base "/" in development')
      if (config.server.host && !['localhost', '127.0.0.1', '::1'].includes(config.server.host)) {
        throw new Error('Studio Mock only supports loopback development servers')
      }
    },
    configureServer(server) {
      server.config.logger.info('Studio Mock · open /__studio/ on this development server')
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path === '/' && req.headers['sec-fetch-dest'] === 'document') {
          res.writeHead(302, { Location: prefix })
          res.end()
          return
        }
        const route = routes.get(path)
        if (!route && path !== prefix + 'fixture.json') return next()
        try {
          const body = route ? await readFile(new URL(route[0], import.meta.url))
            : await fixture(server.config.root, bucket)
          res.writeHead(200, {
            'Content-Type': (route?.[1] ?? 'application/json') + '; charset=utf-8',
            'Cache-Control': 'no-store',
            'Cross-Origin-Resource-Policy': 'same-origin'
          })
          res.end(body)
        } catch (err) {
          next(err)
        }
      })
    },
    async transformIndexHtml() {
      const skin = await readFile(new URL('./skin.css', import.meta.url), 'utf8')
      return [
        { tag: 'style', children: skin, injectTo: 'head-prepend' },
        { tag: 'script', children: handshake, injectTo: 'head-prepend' }
      ]
    }
  }
}
