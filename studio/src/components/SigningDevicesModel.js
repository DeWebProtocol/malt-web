import { browserSigningKey, deviceSource, parseSigningKey, signingKeyID } from '../lib/commit-signing.mjs'
import {
  fetchLoginDevices,
  fetchSigningKeys,
  labelSigningKey,
  revokeLoginDevice,
  unlabelSigningKey
} from '../lib/malt-client.mjs'
import { cell, bindings } from '../state/store.js'
export function createSigningDevicesModel(props, effects) {
  const keys = cell([])
  const devices = cell([])
  const browser = cell(null)
  const editing = cell(null)
  const name = cell('')
  const pasted = cell('')
  const revoking = cell('')
  const busy = cell(false)
  const failure = cell('')
  let pending
  effects.stop(() => pending?.abort())

  async function run(operation) {
    if (busy.value) return
    busy.value = true
    failure.value = ''
    const { baseURL, author, tenant } = props
    const controller = new AbortController()
    pending = controller
    const timeout = setTimeout(() => controller.abort(), 20000)
    try {
      await operation({ baseURL, author, tenant, signal: controller.signal })
    } catch (error) {
      failure.value = controller.signal.aborted ? 'Device request timed out.' : error.message || String(error)
    } finally {
      clearTimeout(timeout)
      pending = null
      busy.value = false
    }
  }

  function refresh() {
    return run(async (access) => {
      const results = await Promise.allSettled([
        fetchSigningKeys(access).then((values) => {
          keys.value = values
        }),
        fetchLoginDevices(access).then((values) => {
          devices.value = values
        })
      ])
      const failed = results.find((result) => result.status === 'rejected')
      if (failed) throw failed.reason
    })
  }

  effects.start(async () => {
    refresh()
    try {
      const key = props.publicKey ? await props.publicKey() : await browserSigningKey(props.baseURL, props.author)
      browser.value = { ...key, id: await signingKeyID(key.format, key.public_key) }
    } catch {
      // Viewing and revoking login credentials does not require a local signer.
      browser.value = null
    }
  })

  function edit(key) {
    name.value = key?.name || ''
    pasted.value = ''
    editing.value = key
  }
  function save() {
    run(async (access) => {
      const { public_key, format } = editing.value.id ? editing.value : await parseSigningKey(pasted.value)
      await labelSigningKey({ ...access, public_key, format, name: name.value })
      edit(null)
      keys.value = await fetchSigningKeys(access)
    })
  }
  function clearLabel(id) {
    run(async (access) => {
      await unlabelSigningKey({ ...access, id })
      keys.value = await fetchSigningKeys(access)
    })
  }
  function revoke(id) {
    run(async (access) => {
      await revokeLoginDevice({ ...access, id })
      revoking.value = ''
      devices.value = await fetchLoginDevices(access)
    })
  }

  function displayTime(value) {
    return new Date(value).toLocaleString()
  }
  return bindings(
    { keys, devices, browser, editing, name, pasted, revoking, busy, failure },
    { refresh, edit, save, clearLabel, revoke, displayTime, deviceSource }
  )
}
