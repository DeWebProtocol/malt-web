import { byteLength, hasFields, validateManifest, validateRecords } from './format.mjs'

// Raw UTF-8 files are the committed directory. The transport envelope is inert
// JSON so an app's HTML can never be served as a document on the Studio origin.
export const transportLimit = 16 * 1024 * 1024
export const releaseLimit = 8 * 1024 * 1024

function relative(ref) {
  if (typeof ref !== 'string' || !/^(?:\.\/)?[a-zA-Z0-9_-][a-zA-Z0-9._/-]*$/.test(ref)) throw new Error('Use a local relative asset path')
  const path = ref.replace(/^\.\//, '')
  if (path.split('/').some(part => !part || part.startsWith('.'))) throw new Error('Invalid asset path')
  return path
}

export function unpackRelease(envelope) {
  if (!hasFields(envelope, ['files']) || !envelope.files || typeof envelope.files !== 'object' ||
      Array.isArray(envelope.files)) throw new Error('Invalid release files')
  const { files } = envelope
  if (Object.keys(files).length > 128) throw new Error('Too many files')
  let total = 0
  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== 'string' || !text.isWellFormed() || relative(path) !== path ||
        (!['index.html', 'manifest.json', 'initial.json'].includes(path) && !/\.(?:js|mjs|css)$/.test(path))) {
      throw new Error('Expected one HTML entry and UTF-8 JS/CSS assets')
    }
    total += byteLength(text)
    if (total > releaseLimit) throw new Error('Release exceeds 8 MiB')
  }
  if (!files['index.html']?.trim() || !files['manifest.json'] || byteLength(files['manifest.json']) > 256 * 1024) {
    throw new Error('Missing index.html or invalid manifest.json')
  }
  const manifest = validateManifest(JSON.parse(files['manifest.json']))
  const initial = validateRecords(JSON.parse(files['initial.json'] ?? '{}'))
  function asset(ref, suffix) {
    const path = relative(ref)
    if (!Object.hasOwn(files, path) || !suffix.test(path)) throw new Error('Missing local resource ' + ref)
    return files[path]
  }
  // One JS entry per script. The build must bundle imports and inline media.
  // Rewrite only actual relative asset references before inserting script
  // text. The runtime enforces a network-free CSP in a unique-origin iframe.
  const html = files['index.html'].replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>|<link\b([^>]*)>/gi,
    (tag, scriptAttrs, linkAttrs) => {
      if (scriptAttrs !== undefined) {
        const src = /\s+src\s*=\s*(["'])(.*?)\1/i.exec(scriptAttrs)
        if (!src) {
          if (/\s+src\s*=/i.test(scriptAttrs)) throw new Error('Quote script sources')
          return tag
        }
        const code = asset(src[2], /\.(m?js)$/)
        const type = /\btype\s*=\s*["']module["']/i.test(scriptAttrs) ? ' type="module"' : ''
        return '<script' + type + '>' + code.replace(/<\/script/gi, '<\\/script') + '</script>'
      }
      if (!/\brel\s*=\s*["']stylesheet["']/i.test(linkAttrs)) throw new Error('Only bundled stylesheets may use link tags')
      const href = /\s+href\s*=\s*(["'])(.*?)\1/i.exec(linkAttrs)
      const css = asset(href?.[2], /\.css$/)
      if (/@import\b/i.test(css)) throw new Error('Inline CSS imports during build')
      return '<style>' + css.replace(/<\/style/gi, '<\\/style') + '</style>'
    })
  const migrations = {}
  for (const [path, code] of Object.entries(files)) {
    if (!path.startsWith('migrations/')) continue
    const match = /^migrations\/([1-9]\d*)-([1-9]\d*)\.js$/.exec(path)
    if (!match || !Number.isSafeInteger(+match[1]) || !Number.isSafeInteger(+match[2]) ||
        +match[1] >= +match[2] || +match[2] > manifest.dataVersion || !code.trim()) {
      throw new Error('Invalid data migration path')
    }
    migrations[match[1] + '-' + match[2]] = code
  }
  return { manifest, initial, html, migrations }
}

export function parseRelease(bytes) {
  if (bytes.byteLength > transportLimit) throw new Error('Studio release exceeds the download limit')
  const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  const envelope = JSON.parse(source)
  if (JSON.stringify(envelope) !== source) throw new Error('Expected canonical release transport')
  return { files: envelope.files, pkg: unpackRelease(envelope) }
}
