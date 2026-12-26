import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'

globalThis.self = globalThis
globalThis.addEventListener = (type, listener) => parentPort.on(type, data => listener({ data }))
globalThis.postMessage = (...args) => parentPort.postMessage(...args)
// Serve only the installed SDK's local verifier module and KZG table.
globalThis.fetch = async (input, { signal } = {}) => {
  const url = new URL(input)
  if (!workerData.assets.includes(url.href)) throw new Error('Unexpected SDK asset request')
  const bytes = await readFile(url, { signal })
  const type = url.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream'
  return new Response(bytes, { headers: { 'Content-Type': type } })
}
await import(workerData.url)
