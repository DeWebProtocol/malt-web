import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createVerify, createResolve } from '../site/tools/controllers.mjs'
import { buildAuthenticationURL, resolvePath } from '../site/tools/malt-client.mjs'
import { verificationPairs } from '../site/tools/verification-input.mjs'
import { verifier } from '@dewebprotocol/malt/verifier'

assert.equal(buildAuthenticationURL('https://gateway.example/api/?old=1#old').toString(), 'https://gateway.example/api/v1/authentication/query')
assert.throws(() => buildAuthenticationURL('https://account:secret@gateway.example'), /credentials/)
const calls = []
globalThis.fetch = async (url, options) => {
  calls.push({ url: String(url), options })
  return Response.json({ profile: 'malt.authentication/5', resolved: 'bafkqaaa' })
}
const steps = ['YS9i', 'QHBheWxvYWQ=']
const pair = await resolvePath({ baseURL: 'https://gateway.example/api', root: 'selected', steps })
assert.deepEqual(pair.request, { profile: 'malt.authentication/5', root: 'selected', steps, operation: 'resolve' })
assert.equal(calls[0].options.credentials, 'omit')
assert.equal(calls[0].options.redirect, 'error')
assert.equal(calls[0].options.cache, 'no-store')
assert.equal(calls[0].options.headers.Authorization, undefined)
await assert.rejects(resolvePath({ baseURL: 'https://gateway.example', root: '', steps: [] }), /root/)
await assert.rejects(resolvePath({ baseURL: 'https://gateway.example', root: 'r', steps: null }), /steps/)
for (const invalidSteps of [[''], ['YS9i', ' '], Array(257).fill('YQ==')]) {
  await assert.rejects(resolvePath({ baseURL: 'https://gateway.example', root: 'r', steps: invalidSteps }), /steps/)
}
assert.equal(calls.length, 1, 'invalid steps must fail before a request')
const identity = await resolvePath({ baseURL: 'https://gateway.example', root: 'r', steps: [] })
assert.deepEqual(identity.request.steps, [])
const input = { request: pair.request, result: pair.result }
assert.deepEqual(verificationPairs({ node: input, payload: input, metadata: input, range: input }).map(v => v.name), ['node', 'payload', 'metadata', 'range'])
assert.throws(() => verificationPairs({ verification: input }), /unsupported/)
assert.throws(() => verificationPairs({ node: { ...input, request: { profile: 'malt.resolve/v0alpha1' } } }), /unsupported/)
let forwarded
const checked = await verifier.verify({ ...input, provider: { authentication: json => {
  forwarded = JSON.parse(json); return JSON.stringify({ profile: 'malt.authentication/5', valid: true })
} } })
assert.deepEqual(forwarded, input)
assert.equal(checked.valid, true)
assert.equal((await verifier.verify({ ...input, provider: {} })).valid, false)
assert.equal((await verifier.verify({ ...input, provider: { authentication: () => '{"valid":true}' } })).valid, false)
const component = fs.readFileSync(new URL('../site/tools/controllers.mjs', import.meta.url), 'utf8')
assert.match(component, /file\.text\(\)/)
assert.match(component, /if \(state\.busy \|\| !state\.confirmed\) return/)
assert.doesNotMatch(component, /postMessage|diagnoseRemotely/)
for (const retired of ['../site/tools/malt-payload-verifier.mjs', './check-payload-verifier.mjs', './fixtures/resolve-kzg-payload.json']) {
  assert.equal(fs.existsSync(new URL(retired, import.meta.url)), false)
}
console.log('Public typed browser query and local proof import checks passed.')

// Exercise the React tool controller to keep verification status bound to the
// request on screen when file reads and verifier initialization are deferred.
let finishRead, finishVerify, verifyCalls = 0
const readGate = new Promise(resolve => { finishRead = resolve })
const verifyGate = new Promise(resolve => { finishVerify = resolve })
const view = createVerify({ verify: async () => { verifyCalls++; return verifyGate } })
view.state.requestInput = JSON.stringify({ ...input.request, root: 'A' })
view.state.resultInput = JSON.stringify(input.result)
view.state.confirmed = true
const importing = view.importProof({ target: { files: [{ size: 1, text: () => readGate }], value: 'proof.json' } })
assert.equal(view.state.busy, true)
await view.runVerify()
assert.equal(verifyCalls, 0, 'verification must not overlap a pending import')
finishRead(JSON.stringify({ node: { request: { ...input.request, root: 'B' }, result: input.result } }))
await importing
assert.equal(JSON.parse(view.state.requestInput).root, 'B')
assert.equal(view.state.confirmed, false)
assert.equal(view.state.verification, null)
assert.equal(view.state.busy, false)
view.state.confirmed = true
const verifying = view.runVerify()
assert.equal(verifyCalls, 1)
view.state.requestInput = JSON.stringify({ ...input.request, root: 'C' }); view.reset()
finishVerify({ valid: true })
await verifying
assert.equal(view.state.verification, null, 'old verification cannot validate the changed editor input')
assert.equal(view.state.busy, false)
console.log('Deferred file import and stale verification status checks passed.')

// Resolve must invalidate completed proofs and both pending network and WASM
// results when any displayed selector changes.
const resolveComponent = fs.readFileSync(new URL('../site/tools/Tools.jsx', import.meta.url), 'utf8')
for (const field of ['baseURL', 'root', 'stepsInput']) {
  assert.ok(resolveComponent.includes(`name="${field}"`))
}
assert.match(resolveComponent, /controller\.reset\(/)
let finishQuery, finishProof, markProofStarted, resolveProofCalls = 0
const proofStarted = new Promise(resolve => { markProofStarted = resolve })
const queryGate = new Promise(resolve => { finishQuery = resolve })
const proofGate = new Promise(resolve => { finishProof = resolve })
const resolvedView = createResolve({
  query: ({ root, steps }) => root === 'A' ? queryGate : Promise.resolve({ ...pair, request: { ...pair.request, root, steps } }),
  verify: async () => { resolveProofCalls++; markProofStarted(); return proofGate }
})
resolvedView.state.root = 'A'
const pendingQuery = resolvedView.run()
resolvedView.state.root = 'B'; resolvedView.reset()
finishQuery({ ...pair, request: { ...pair.request, root: 'A' } })
await pendingQuery
assert.equal(resolveProofCalls, 0, 'obsolete network response must not start proof verification')
assert.equal(resolvedView.state.result, null)
assert.equal(resolvedView.state.verification, null)
const pendingProof = resolvedView.run()
await proofStarted
assert.equal(resolveProofCalls, 1)
resolvedView.state.stepsInput = JSON.stringify(steps); resolvedView.reset()
finishProof({ valid: true })
await pendingProof
assert.equal(resolvedView.state.result, null)
assert.equal(resolvedView.state.verification, null, 'obsolete proof must not validate changed steps')
await resolvedView.run()
assert.equal(resolvedView.state.verification.valid, true)
resolvedView.state.baseURL = 'https://other.example'; resolvedView.reset()
assert.equal(resolvedView.state.result, null)
assert.equal(resolvedView.state.verification, null, 'editing completed query must clear the success badge and proof transfer')
resolvedView.sendToVerifier()
console.log('Resolve input changes discard pending and completed verification results.')
