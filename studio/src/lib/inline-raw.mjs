import { CID } from 'multiformats/cid'
import { identity } from 'multiformats/hashes/identity'

// The pinned browser SDK already verifies Map targets as opaque CIDs.
// This UnixFS projection uses the same multiformats codec as the SDK.
export function canInlineRaw(bucket, bucketID) {
  return Boolean(bucketID && bucket?.id === bucketID && bucket.inline_raw === true && !bucket.encryption)
}

export function inlineRawTarget(bytes, enabled) {
  if (enabled !== true || bytes.byteLength > 64) return
  return CID.createV1(0x55, identity.digest(bytes)).toString()
}

// Never classify Root identity multihashes as inline file content.
// An empty Uint8Array is a present file. Undefined means an ordinary reference.
export function inlineRawBytes(target) {
  const cid = typeof target === 'string' ? CID.parse(target) : target
  if (cid.code !== 0x55 || cid.multihash.code !== identity.code) return
  const bytes = cid.multihash.digest
  if (cid.version !== 1 || bytes.length > 64 || inlineRawTarget(bytes, true) !== cid.toString()) {
    throw new Error('Invalid inline raw file target')
  }
  return bytes.slice()
}
