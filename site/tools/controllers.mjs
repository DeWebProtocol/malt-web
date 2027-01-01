import { defaultGatewayURL, resolvePath } from './malt-client.mjs'
import { verificationPairs } from './verification-input.mjs'
import { verifier } from '@dewebprotocol/malt/verifier'

const transferKey = 'malt-authentication-input'

// Every edit invalidates both completed proofs and pending work. A result
// belongs to the exact inputs the user confirmed, even across async imports.
function createTask(initial, notify, base) {
  let revision = 0
  const state = { ...initial, busy: false, error: '', verification: null }
  function reset(patch = {}) {
    revision++
    Object.assign(state, { ...patch, confirmed: false, error: '', verification: null, result: null })
    notify()
  }
  async function run(work) {
    if (state.busy) return
    const current = ++revision
    const active = () => current === revision
    Object.assign(state, { busy: true, error: '', verification: null, result: null })
    notify()
    try {
      const patch = await work(active, {
        runtimeURL: base + 'verifier/wasm_exec.js',
        wasmURL: base + 'verifier/malt-verifier.wasm'
      })
      if (active()) Object.assign(state, patch)
    } catch (err) {
      if (active()) state.error = err instanceof Error ? err.message : String(err)
    } finally {
      state.busy = false
      notify()
    }
  }
  return { state, reset, run }
}

export function createVerify({ notify = () => {}, base = '/', verify = verifier.verify } = {}) {
  const { state, reset, run } = createTask(
    {
      requestInput: '',
      resultInput: '',
      imported: [],
      selected: 0,
      confirmed: false
    },
    notify,
    base
  )
  function selectPair(selected, imported = state.imported) {
    const pair = imported[selected]
    reset({
      selected,
      imported,
      requestInput: JSON.stringify(pair.request, null, 2),
      resultInput: JSON.stringify(pair.result, null, 2)
    })
  }
  function restore() {
    try {
      const stored = window.sessionStorage.getItem(transferKey)
      window.sessionStorage.removeItem(transferKey)
      if (stored) selectPair(0, verificationPairs(JSON.parse(stored)))
    } catch (err) {
      state.error = String(err)
      notify()
    }
  }
  async function importProof(event) {
    const file = event.target.files?.[0]
    if (!file || state.busy) return
    reset()
    await run(async (active) => {
      if (file.size > 96 * 1024 * 1024) throw new Error('proof file is too large')
      const pairs = verificationPairs(JSON.parse(await file.text()))
      if (active()) selectPair(0, pairs)
    })
    event.target.value = ''
  }
  function runVerify() {
    if (state.busy || !state.confirmed) return
    return run(async (_, assets) => ({
      verification: await verify({
        request: JSON.parse(state.requestInput),
        result: JSON.parse(state.resultInput),
        ...assets
      })
    }))
  }
  function confirm(checked) {
    state.confirmed = checked
    notify()
  }
  return { state, confirm, reset, selectPair, restore, importProof, runVerify }
}

export function createResolve({
  notify = () => {},
  base = '/',
  query = resolvePath,
  verify = verifier.verify
} = {}) {
  const { state, reset, run } = createTask(
    {
      baseURL: defaultGatewayURL,
      root: '',
      stepsInput: '[]',
      result: null
    },
    notify,
    base
  )
  function resolve() {
    return run(async (active, assets) => {
      if (!state.root.trim()) throw new Error('root is required')
      const result = await query({ baseURL: state.baseURL, root: state.root, steps: JSON.parse(state.stepsInput) })
      if (!active()) return
      const verification = await verify({ request: result.request, result: result.result, ...assets })
      if (!verification.valid)
        return { verification, error: verification.error || 'local proof verification failed' }
      return { verification, result }
    })
  }
  function sendToVerifier() {
    if (state.busy || !state.verification?.valid || !state.result?.result) return
    const { request, result } = state.result
    window.sessionStorage.setItem(transferKey, JSON.stringify({ node: { request, result } }))
    window.location.href = base + 'tools/verify'
  }
  return { state, reset, run: resolve, sendToVerifier }
}
