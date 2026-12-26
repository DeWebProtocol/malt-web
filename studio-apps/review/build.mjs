import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { releaseLimit, transportLimit } from '../release.mjs'

const execute = promisify(execFile)

// The image includes Node 24, npm 11 and a curated, offline npm cache.
// The only host mount is a read-only copy of this submission's source.
// Receive candidate files on stdout instead of mounting a writable host tree.
const command = String.raw`
set -eu
cd /tmp
mkdir project
cp -R /input/. project
cd project
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test "$(npm --version | cut -d. -f1)" = 11
cp -R /opt/npm-cache /tmp/npm-cache
npm ci --include=dev --offline --no-fund --no-audit --cache=/tmp/npm-cache >&2
npm run build >&2
node <<'NODE'
const fs = require('node:fs')
const items = []
let bytes = 0
function walk(directory, prefix) {
  if (!fs.lstatSync(directory).isDirectory() || prefix.length > 512) process.exit(1)
  for (const name of fs.readdirSync(directory)) {
    const file = directory + '/' + name
    const stat = fs.lstatSync(file)
    if (stat.isDirectory()) walk(file, prefix + name + '/')
    else {
      bytes += stat.size
      if (!stat.isFile() || bytes > 8388608 || items.length >= 128) process.exit(1)
      items.push([prefix + name, fs.readFileSync(file, 'base64')])
    }
  }
}
walk('dist', '')
process.stdout.write(JSON.stringify(items))
NODE
`

// Even the container's file list is untrusted. Reject ambiguous names before
// materializing anything on the host, including case-insensitive collisions.
export function outputFiles(items) {
  if (!Array.isArray(items) || items.length > 128) throw new Error('Invalid build output')
  const files = new Map()
  const names = new Set()
  let remaining = releaseLimit
  for (const item of items) {
    if (!Array.isArray(item) || item.length !== 2) throw new Error('Invalid output entry')
    const [path, encoded] = item
    if (typeof path !== 'string' || path.length > 512 || path.split('/').length > 16 ||
        path.split('/').some(name => !validName(name)) || names.has(path.toLowerCase()) ||
        typeof encoded !== 'string') throw new Error('Invalid output path')
    const value = Buffer.from(encoded, 'base64')
    remaining -= value.length
    if (remaining < 0 || value.toString('base64') !== encoded) throw new Error('Invalid output bytes')
    files.set(path, value)
    names.add(path.toLowerCase())
  }
  if (!files.has('index.html')) throw new Error('Missing dist/index.html')
  return files
}

export function validName(name) {
  return /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(name) && !name.endsWith('.') &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name)
}

export async function npmBuild(source, image) {
  if (!/^sha256:[a-f0-9]{64}$/.test(image ?? '') || /[,\r\n"]/.test(source)) {
    throw new Error('An isolated builder with a pinned local image is required')
  }
  const name = 'studio-build-' + randomUUID()
  let stdout
  try {
    const result = await execute('docker', [
      'run', '--rm', '--name', name, '--pull=never', '--network=none',
      '--platform=linux/amd64', '--user=1000:1000', '--read-only',
      '--cap-drop=ALL', '--security-opt=no-new-privileges', '--log-driver=none',
      '--cpus=1', '--memory=768m', '--memory-swap=768m', '--pids-limit=128',
      '--tmpfs=/tmp:rw,nosuid,nodev,size=512m', '--env=HOME=/tmp',
      '--env=npm_config_offline=true', '--env=npm_config_update_notifier=false',
      '--mount=type=bind,src=' + source + ',dst=/input,readonly',
      '--entrypoint=/bin/sh', image, '-c', command
    ], { timeout: 120_000, maxBuffer: transportLimit, encoding: 'utf8', windowsHide: true })
    stdout = result.stdout
  } catch (err) {
    // A timed-out client can leave a container running. Never fall back to
    // executing npm on the host or echo arbitrary output into operator logs.
    if (err.code !== 'ENOENT') {
      await execute('docker', ['rm', '-f', name], { timeout: 10_000, windowsHide: true }).catch(() => {})
    }
    throw new Error('Isolated npm build failed. Check Docker, the image and its offline cache.')
  }
  let items
  try { items = JSON.parse(stdout) } catch { throw new Error('Invalid container output') }
  return outputFiles(items)
}
