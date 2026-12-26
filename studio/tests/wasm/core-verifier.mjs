import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { CID } from 'multiformats/cid'
import { verifyAuthenticationLocally } from '@dewebprotocol/malt'
import { maltRootLayoutFromCID } from '../../src/lib/malt-root.mjs'
import { readAuthenticatedContent, withVerifiedUnixFSAbsence } from '../../src/lib/authenticated-unixfs.mjs'
import { loadVerifier } from './runtime.mjs'

// Gateway CI supplies its native corpus. Standalone tests use the public fixture.
const corpusURL = process.env.MALT_AUTHENTICATION_CORPUS
  ? pathToFileURL(process.env.MALT_AUTHENTICATION_CORPUS)
  : new URL('../../../docs/public/verifier/authentication-v1.json', import.meta.url)
const lockURL = new URL('malt-core.lock.json', import.meta.resolve('@dewebprotocol/malt/package.json'))
const corpus = await readFile(corpusURL)
const lock = JSON.parse(await readFile(lockURL, 'utf8'))
assert.equal(createHash('sha256').update(corpus).digest('hex'), lock.corpus_sha256,
  'The authentication corpus must match the pinned browser SDK')
const { vectors } = JSON.parse(corpus)
assert.ok(vectors.some(vector => vector.valid) && vectors.some(vector => !vector.valid))

const provider = await loadVerifier()

try {
  for (const vector of vectors) {
    const { request, result } = vector.verification
    if (vector.valid) {
      assert.ok(maltRootLayoutFromCID(CID.parse(request.root)), `${vector.id}: Console rejected native Root`)
    }
    const checked = await verifyAuthenticationLocally({ request, result, provider })
    assert.equal(checked.valid, vector.valid, `${vector.id}: ${checked.error || 'unexpected verifier result'}`)
    if (vector.valid && vector.id.endsWith('.path-absence')) {
      const path = request.steps.map(step => Buffer.from(step, 'base64').toString('utf8')).join('/')
      const read = selectedPath => withVerifiedUnixFSAbsence(
        () => readAuthenticatedContent({ root: request.root, path: selectedPath, layout: 'rooted-v1', query: () => result }),
        (_, check) => check(provider))
      await assert.rejects(read(path), { message: 'UnixFS path is absent (verified locally)' })
      await assert.rejects(read('other/' + path), error => !error.message.includes('verified locally'))
    }
  }
} finally {
  provider.terminate()
}
const valid = vectors.filter(vector => vector.valid).length
console.log(`Console verified ${valid} valid vectors and rejected ${vectors.length - valid} invalid vectors from ${corpusURL.pathname.split('/').at(-1)}`)
