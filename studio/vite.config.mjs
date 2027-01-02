import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'
import { staticEntryPlugin } from './scripts/static-entry.mjs'
import {
  maltWasmAssetsDirectory,
  versionedWasmAssetsPlugin
} from '@dewebprotocol/malt/vite'

export default defineConfig({
  publicDir: maltWasmAssetsDirectory(),
  plugins: [
    {
      // Serve independently built developer packages without including
      // their code or a catalog in the production Console bundle.
      name: 'studio-dev-catalog',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use('/studio-apps', async (req, res) => {
          if (!/^\/(?:catalog\.json|b[a-z2-7]{15,127}\.studio\.json)$/.test(req.url)) {
            res.writeHead(404).end()
            return
          }
          try {
            const data = await readFile(new URL('../studio-apps/dist' + req.url, import.meta.url))
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(data)
          } catch { res.writeHead(404).end() }
        })
      }
    },
    versionedWasmAssetsPlugin(),
    staticEntryPlugin()
  ],
  server: {
    fs: { allow: ['.', '../studio-apps/dev', '../studio-apps/todo/src', '../studio-apps/format.mjs', '../studio-apps/release.mjs'] },
    proxy: {
      '/api': {
        target: process.env.MALT_GATEWAY_DEV_TARGET || 'http://127.0.0.1:8080',
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
})
