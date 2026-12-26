import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { checkAbort } from './immutable-fetch.mjs'

export const maxCASPutBatchBlocks = 4096
export const maxCASPutBatchDecodedBytes = 64 * 1024 * 1024
const manifestBatchBytes = 8 * 1024 * 1024

// Planning gets local CIDs without network side effects. Persist the bounded,
// deduplicated set before making a root recoverable or publishing its candidates.
export function createCASBlockStager({ putBlocks, signal }) {
  const pending = new Map(), seen = new Set()
  let pendingBytes = 0

  return {
    async stage(value, codec) {
      checkAbort(signal)
      if (value.byteLength > maxCASPutBatchDecodedBytes) throw new Error('CAS block exceeds 64 MiB')
      const bytes = new Uint8Array(value)
      const cid = CID.createV1(codec, await sha256.digest(bytes)).toString()
      checkAbort(signal)
      if (seen.has(cid)) return cid
      if (pendingBytes > maxCASPutBatchDecodedBytes - bytes.byteLength) {
        throw new Error('Staged directory manifests exceed 64 MiB')
      }
      pending.set(cid, { cid, bytes, codec })
      seen.add(cid)
      pendingBytes += bytes.byteLength
      return cid
    },
    async flush() {
      checkAbort(signal)
      let batch = [], batchBytes = 0
      const persist = async () => {
        if (!batch.length) return
        checkAbort(signal)
        const cids = await putBlocks(batch)
        if (!Array.isArray(cids) || cids.length !== batch.length || batch.some((block, index) => cids[index] !== block.cid)) {
          throw new Error('CAS upload did not confirm the staged manifest CIDs')
        }
        for (const block of batch) {
          pending.delete(block.cid)
          pendingBytes -= block.bytes.byteLength
        }
        batch = []
        batchBytes = 0
      }
      for (const block of pending.values()) {
        if (batch.length && (batch.length === maxCASPutBatchBlocks || batchBytes + block.bytes.byteLength > manifestBatchBytes)) {
          await persist()
        }
        batch.push(block)
        batchBytes += block.bytes.byteLength
      }
      await persist()
    }
  }
}
