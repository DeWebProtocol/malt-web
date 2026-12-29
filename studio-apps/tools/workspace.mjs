import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeCatalog } from './pack.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const { studioApps } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const directories = studioApps.map(directory => join(root, directory))
const command = process.argv[2]
const args = {
  setup: ['ci', '--include=dev'],
  test: ['test', '--if-present'],
  build: ['run', 'build']
}

if (!Object.hasOwn(args, command) || !process.env.npm_execpath) {
  throw new Error('Use npm run setup, npm test or npm run build inside studio-apps')
}

// Run each project's own locked install and scripts, sequentially. Only the
// platform packager needs the locked Console Writer after these builds.
if (command === 'setup') directories.unshift(root)
if (command === 'test') directories.unshift(join(root, 'dev'))
for (const cwd of directories) {
  execFileSync(process.execPath, [process.env.npm_execpath, ...args[command]], { cwd, stdio: 'inherit' })
}
if (command === 'build') {
  const output = process.env.STUDIO_APPS_OUTPUT_DIR || join(root, 'dist')
  const catalog = await writeCatalog(directories, output)
  for (const app of catalog.apps) console.log(app.manifest.id, app.manifest.version, app.file)
  console.log('Wrote', join(output, 'catalog.json'))
}
