import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [directory, template = 'js'] = process.argv.slice(2)
if (!directory || !['js', 'ts', 'vue', 'react'].includes(template)) {
  throw new Error('Usage: node create.mjs <new-directory> [js|ts|vue|react]')
}
await mkdir(directory) // Never overwrite an existing project.
const write = (name, source) => writeFile(join(directory, name), source)
const json = (name, value) => write(name, JSON.stringify(value, null, 2) + '\n')

// Until publication, copy only the package files into the new project. This
// keeps local links reproducible without access to the malt-web checkout.
const sdk = 'dewebprotocol-studio-sdk-0.0.5.tgz'
await mkdir(join(directory, 'vendor'))
await copyFile(new URL('../vendor/' + sdk, import.meta.url), join(directory, 'vendor', sdk))
const dev = JSON.parse(await readFile(new URL('../dev/package.json', import.meta.url)))
const target = join(directory, 'vendor', 'dev')
await mkdir(target)
for (const file of ['package.json', ...dev.files]) {
  await copyFile(new URL('../dev/' + file, import.meta.url), join(target, file))
}
const dependencies = { '@dewebprotocol/studio-sdk': 'file:vendor/' + sdk }
if (template === 'vue') dependencies.vue = '3.5.34'
if (template === 'react') Object.assign(dependencies, { react: '19.2.4', 'react-dom': '19.2.4' })
await json('package.json', {
  name: 'studio-reading', private: true, version: '0.0.1', type: 'module',
  scripts: { dev: 'vite --open /__studio/', build: 'vite build', test: 'node --test' },
  dependencies, devDependencies: { '@dewebprotocol/studio-dev': 'file:vendor/dev', vite: '8.1.5' }
})
await json('manifest.json', {
  id: 'example.reading', name: 'Reading', description: 'Count pages read in this Bucket',
  version: '0.0.1', api: 1, entry: 'index.html', dataVersion: 1
})
await json('initial.json', { 'pages.json': 0 })
await json('listing.json', { tagIds: ['productivity'], releaseNotes: 'First release' })
await write('.gitignore', 'node_modules/\ndist/\n.studio/\n')
await write('vite.config.mjs', `import { studioDev } from '@dewebprotocol/studio-dev'

export default {
  base: './', plugins: [studioDev()],
  build: { modulePreload: false, cssCodeSplit: false }
}
`)
const entry = template === 'ts' ? 'main.ts' : 'main.js'
await write('index.html', `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Reading</title>
</head>
<body>
  <main><h1>Reading</h1><div id="app"></div><p role="alert"></p></main>
  <script type="module" src="./${entry}"></script>
</body>
</html>
`)
const annotate = type => template === 'ts' ? ': ' + type : ''
const render = {
  vue: `import { createApp, h, ref } from 'vue'
const text = ref('Connecting…')
const disabled = ref(true)
const app = createApp({
  render: () => h('button', { disabled: disabled.value, onClick: add }, text.value)
})
app.mount('#app')
function show(label, locked) {
  text.value = label
  disabled.value = locked
}`,
  react: `import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
const app = createRoot(document.querySelector('#app'))
function show(label, locked) {
  app.render(createElement('button', { disabled: locked, onClick: add }, label))
}`
}[template] ?? `const button = document.createElement('button')
button.onclick = add
document.getElementById('app')?.append(button)
function show(label${annotate('string')}, locked${annotate('boolean')}) {
  button.textContent = label
  button.disabled = locked
}`
await write(entry, `import { studio } from '@dewebprotocol/studio-sdk'
${render}

let pages = 0, expectedRoot = '', expectedBaseId = ''
show('Connecting…', true)
const stop = studio.subscribe(({ busy, writable, root, baseId }) => {
  const current = studio.data.getCached('pages.json')
  if (typeof current !== 'number' || !Number.isSafeInteger(current)) return show('Invalid counter', true)
  pages = current
  expectedRoot = root
  expectedBaseId = baseId
  show(pages + ' pages · Add one', busy || !writable || !baseId)
})
window.addEventListener('pagehide', event => { if (!event.persisted) stop() })

async function add() {
  const alert = document.querySelector('[role=alert]')
  if (alert) alert.textContent = ''
  try { await studio.data.put('pages.json', pages + 1, { expectedRoot, expectedBaseId }) }
  catch (error) { if (alert) alert.textContent = String(error) }
}
`)
await write('reading.test.mjs', `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { applyCommit, initialState } from '@dewebprotocol/studio-dev/mock'

test('count a page', async () => {
  const state = initialState(JSON.parse(await readFile(new URL('./initial.json', import.meta.url))))
  const next = applyCommit(state, { root: state.root, changes: [{ path: 'pages.json', value: 1 }] })
  assert.equal(next.records['pages.json'], 1)
  assert.equal(state.records['pages.json'], 0)
})
`)
console.log('Created Reading. From the new directory run npm install, npm test, then npm run dev.')
