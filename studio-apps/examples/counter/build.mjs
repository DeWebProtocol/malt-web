import { mkdir, readFile, writeFile } from 'node:fs/promises'

// No bundler is required. Inline the same SDK that a bundler imports
// from @dewebprotocol/studio-sdk so the app needs no network requests.
const source = await readFile(new URL('./index.html', import.meta.url), 'utf8')
const sdk = await readFile(new URL(import.meta.resolve('@dewebprotocol/studio-sdk')), 'utf8')
const output = new URL('./dist/', import.meta.url)
await mkdir(output, { recursive: true })
const html = source.replace('/* @studio-sdk */', () => sdk.replace(/<\/script/gi, '<\\/script'))
await writeFile(new URL('index.html', output), html)
