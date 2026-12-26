import { vi } from 'vitest'
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { updateBase, authenticationWriter } from './authentication.mjs'
import { isSnapshotRequest, snapshotRequest } from './snapshot-request.mjs'

export const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
export function installAuthenticationGateway() {
  const writer = authenticationWriter(), requests = [], blocks = new Map(), candidates = new Map()
  const put = async (bytes, codec = 0x55) => { bytes = new Uint8Array(bytes); const cid = CID.createV1(codec, await sha256.digest(bytes)).toString(); blocks.set(cid, bytes); return cid }
  vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
    const url = new URL(String(input)), path = url.pathname
    requests.push({ url, options })
    if (path.endsWith('/cas/batch') && options.method === 'POST') {
      const body = JSON.parse(options.body), results = []
      for (const block of body.blocks) results.push({ cid: await put(Buffer.from(block.data, 'base64'), block.codec), status: 'stored' })
      return jsonResponse({ profile: body.profile, results }, 201)
    }
    if (path.endsWith('/cas') && options.method === 'POST') return jsonResponse({ cid: await put(options.body, Number(url.searchParams.get('codec'))) }, 201)
    if (path.includes('/cas/')) {
      const bytes = blocks.get(decodeURIComponent(path.split('/').at(-1)))
      return bytes ? new Response(bytes) : jsonResponse({ message: 'block missing' }, 404)
    }
    if (path.endsWith('/authentication/update-batches')) {
      const { r0, r1, delta } = JSON.parse(options.body)
      const batch = { profile: 'malt.authentication-batch/3', transaction_id: delta.transaction_id, base: r0, root: r1,
        candidates: delta.updates.map((u) => writer.candidates.get(u.r1)) }
      for (const c of batch.candidates) candidates.set(c.root, c)
      return jsonResponse(await writer.receipt(batch), 201)
    }
    if (path.includes('/authentication/updates/')) return jsonResponse(updateBase(candidates.get(decodeURIComponent(path.split('/').at(-1)))))
    if (isSnapshotRequest(url)) {
      const q = snapshotRequest(url)
      let current = q.root
      for (const [index, step] of q.steps.entries()) {
        const entry = candidates.get(current)?.state.entries.find((e) => JSON.stringify(e.label) === JSON.stringify(step))
        if (!entry) return jsonResponse({ profile: q.profile, root: q.root, resolved: current, absent_step: index })
        current = entry.target['/']
      }
      return jsonResponse({ profile: q.profile, root: q.root, resolved: current, selected: JSON.stringify(q) })
    }
    throw new Error(`unexpected Gateway request: ${options.method || 'GET'} ${url}`)
  }))
  return { writer, requests, blocks, candidates, put }
}
