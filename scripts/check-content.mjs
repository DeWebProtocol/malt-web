import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const docsRoot = path.join(root, '..', 'docs')

const requiredFiles = [
  'index.md',
  'how-it-works.md',
  'storage.md',
  'privacy.md',
  'developers.md',
  'research.md',
  'docs/studio-sdk.md',
  'docs/apps.md',
  'studio.md',
  'narrative/problem.md',
  'narrative/abstraction.md',
  'narrative/system-design.md',
  'narrative/evaluation-story.md',
  'docs/runtime.md',
  'docs/sdk.md',
  'extension.md',
  'docs/api.md',
  'docs/prooflists.md',
  'docs/unixfs-layout.md',
  'docs/evaluation.md'
]

const requiredPhrases = new Map([
  [
    'narrative/problem.md',
    ['Traversal, authentication, and identity', 'ancestor-dependent rewrite']
  ],
  [
    'narrative/abstraction.md',
    [
      'Authenticated Graph-Normalized Structure',
      'Payload storage',
      'Relation authentication',
      'Execution and access'
    ]
  ],
  [
    'narrative/system-design.md',
    ['Portable authentication kernel', 'ArcTable', 'untrusted materialization']
  ],
  [
    'narrative/evaluation-story.md',
    ['Read latency', 'Write amplification', 'HAMT is a directory']
  ],
  [
    'docs/runtime.md',
    [
      'MALT Core SDK',
      'auth/tree',
      'auth/arcset/materializer',
      'malt-client'
    ]
  ],
  [
    'docs/api.md',
    [
      'POST /v1/authentication/query',
      'POST /v1/authentication/batches',
      'POST /v1/cas',
      'malt.authentication/5',
      'malt.authentication/6',
      'malt.authentication-batch/3',
      'malt.authentication-receipt/3'
    ]
  ],
  [
    'docs/prooflists.md',
    [
      'Authenticate(request) -> result',
      'Verify(request, result)',
      'malt.authentication/5'
    ]
  ],
  [
    'docs/unixfs-layout.md',
    ['--layout flat-v1', '--layout rooted-v1', 'dir-layout=basic|hamt|adaptive']
  ],
  [
    'docs/evaluation.md',
    ['maltflat,merkledag,hamt', 'resolve_path', 'not a paper-grade result']
  ]
])

const failures = []

for (const file of requiredFiles) {
  const absolute = path.join(docsRoot, file)
  if (!fs.existsSync(absolute)) {
    failures.push(`Missing required page: ${file}`)
    continue
  }

  const text = fs.readFileSync(absolute, 'utf8')
  for (const phrase of requiredPhrases.get(file) ?? []) {
    if (!text.includes(phrase)) {
      failures.push(`Missing phrase in ${file}: ${phrase}`)
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'))
  process.exit(1)
}

console.log(`Content contract passed for ${requiredFiles.length} pages.`)
