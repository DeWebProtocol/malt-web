// Studio verifies a bounded, complete release in memory. A file becomes a
// raw CAS payload. Each directory binds its canonical UnixFS manifest and
// children using the same rooted-v1 projection as the Console writer.
import { CID } from 'multiformats/cid'
import { sha256 } from 'multiformats/hashes/sha2'
import { createBrowserMaltWriter } from '@dewebprotocol/malt/writer'
import { writerAssets } from '../lib/binary-assets.mjs'
import { encodeDirectoryManifest, maltManifestCodecV2 } from '../lib/malt-client.mjs'
import {
  maltRootWireVersion, maltRootPrefix, maltDerivationSHA256,
  maltRootBackendKZG, maltRootLayoutFromCID
} from '../lib/malt-root.mjs'

const text = new TextEncoder()
const descriptor = {
  version: maltRootWireVersion, layout: maltRootPrefix,
  derivation_profile: maltDerivationSHA256, vc_profile: maltRootBackendKZG
}
const maxBytes = 8 * 1024 * 1024
const maxFiles = 128

export function isReleaseRoot(value) {
  if (typeof value !== 'string' || value.length > 128) return false
  try {
    const cid = CID.parse(value)
    const shape = maltRootLayoutFromCID(cid)
    return shape?.layout === descriptor.layout && shape.derivationProfile === descriptor.derivation_profile &&
      shape.profile === descriptor.vc_profile && cid.toString() === value
  } catch {
    return false
  }
}

export function createReleaseWriter() {
  const version = import.meta.env.VITE_MALT_WRITER_VERSION
  if (import.meta.env.PROD && !/^[a-f0-9]{64}$/.test(version)) throw new Error('Missing release writer version')
  // This short-lived reader has no edit session to accelerate.
  return createBrowserMaltWriter({ ...writerAssets(version), kzgPrecompute: 'disabled' })
}

function tree(files) {
  const root = new Map()
  let total = 0
  let count = 0
  const entries = files instanceof Map ? files : Object.entries(files)
  for (const [path, input] of entries) {
    if (++count > maxFiles) throw new Error('Too many Studio release files')
    if (typeof path !== 'string' || !path || path.length > 512 || /[\x00-\x1f\x7f\\?#:%]/.test(path)) {
      throw new Error('Invalid Studio release path')
    }
    const names = path.split('/')
    if (names.length > 16 || names.some(n => !n || n === '.' || n === '..' || n.startsWith('@'))) {
      throw new Error('Invalid Studio release path')
    }
    const name = names.pop()
    let dir = root
    for (const segment of names) {
      if (!dir.has(segment)) dir.set(segment, new Map())
      dir = dir.get(segment)
      if (!(dir instanceof Map)) throw new Error('Conflicting Studio release paths')
    }
    if (dir.has(name)) throw new Error('Conflicting Studio release paths')
    if (typeof input !== 'string' && !(input instanceof Uint8Array)) throw new Error('Missing Studio release bytes')
    const bytes = typeof input === 'string' ? text.encode(input) : input
    total += bytes.byteLength
    if (total > maxBytes) throw new Error('Studio release exceeds 8 MiB')
    dir.set(name, bytes)
  }
  if (!count) throw new Error('Empty Studio release')
  return root
}

async function block(bytes, codec = 0x55) {
  return CID.createV1(codec, await sha256.digest(bytes)).toString()
}

async function commitDirectory(directory, writer) {
  const names = [...directory.keys()].sort()
  const manifest = encodeDirectoryManifest(names.map(name => ({
    name, type: directory.get(name) instanceof Map ? 'dir' : 'file'
  })))
  const entries = []
  function bind(name, cid) {
    entries.push({ label: btoa(String.fromCharCode(...text.encode(name))), target: { '/': cid } })
  }
  for (const name of names) {
    const child = directory.get(name)
    bind(name, child instanceof Map ? await commitDirectory(child, writer) : await block(child))
  }
  bind('@payload', await block(manifest, maltManifestCodecV2))
  const result = await writer.prepareAuthentication('kzg', text.encode(JSON.stringify({ descriptor, entries })))
  const { root } = JSON.parse(result)
  if (!isReleaseRoot(root)) throw new Error('Writer did not produce a Studio directory Root')
  return root
}

// Only a separately trusted release record can decide which Root is allowed.
// The caller owns an explicitly supplied router; never terminate that router.
export async function releaseRoot(files, writer) {
  const directory = tree(files)
  const active = writer ?? await createReleaseWriter()
  try {
    return await commitDirectory(directory, active)
  } finally {
    if (!writer) active.terminate()
  }
}
