import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { maltWasmAssetsDirectory } from '@dewebprotocol/malt/vite'
import { maltCoreRelease } from '@dewebprotocol/malt/release'
import { join } from 'node:path'

const digest = data => createHash('sha256').update(data).digest('base64')
const source = name => readFile(new URL('../src/' + name, import.meta.url), 'utf8')

// Hash final bytes, including Vite's resolved imports, before publishing HTML.
export function staticEntryPlugin() {
  let origin, output
  return {
    name: 'studio-static-entry',
    apply: 'build',
    configResolved(config) {
      const value = config.env.VITE_MALT_STATIC_ORIGIN
      if (!value) return
      const url = new URL(value)
      if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error('Expected a bare HTTPS origin')
      origin = url.origin
    },
    // Emit the shared alias after the SDK validates and versions its exact asset sets.
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        if (!output) return
        const sha = maltCoreRelease.wasmSha256
        for (const kind of ['writer', 'verifier']) {
          const bytes = await readFile(join(maltWasmAssetsDirectory(), kind, 'malt-' + kind + '.wasm'))
          if (createHash('sha256').update(bytes).digest('hex') !== sha) throw new Error('Unexpected shared Core WASM')
          if (kind === 'writer') {
            await mkdir(join(output, 'writer', sha), { recursive: true })
            await writeFile(join(output, 'writer', sha, 'malt-writer.wasm'), bytes)
          }
        }
      }
    },
    async writeBundle({ dir }) {
      if (!origin) return
      output = dir
      const index = join(dir, 'index.html')
      const html = await readFile(index, 'utf8')
      const [js] = html.matchAll(/<script type="module" crossorigin src="(\/assets\/index-[\w-]{8}\.js)"><\/script>/g)
      const [css] = html.matchAll(/<link rel="stylesheet" crossorigin href="(\/assets\/index-[\w-]{8}\.css)">/g)
      if (!js || !css) throw new Error('Missing Studio entry script or stylesheet')
      const assets = {}
      for (const [, path] of [js, css]) {
        assets[path] = 'sha256-' + digest(await readFile(join(dir, path)))
      }
      const worker = `const cdn = ${JSON.stringify(origin)}\n` + await source('static-worker.js')
      const boot = `const assets = ${JSON.stringify(assets)}\n` + await source('static-start.js')
      const filename = '/assets/start-' + createHash('sha256').update(boot).digest('hex').slice(0, 16) + '.js'
      await writeFile(join(dir, 'studio-static.js'), worker)
      await writeFile(join(dir, filename), boot)
      await writeFile(index, html.replace(css[0], '').replace(js[0], js[0].replace(js[1], filename)))
    }
  }
}
