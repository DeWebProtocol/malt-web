export const unixFSLayoutRootedV1 = 'rooted-v1'
export const unixFSLayoutFlatV1 = 'flat-v1'

export function normalizeUnixFSLayout(value) {
  if (typeof value !== 'string') {
    throw new Error(`unsupported UnixFS layout ${JSON.stringify(value)}`)
  }
  const selected = value.trim().toLowerCase()
  if (![unixFSLayoutFlatV1, unixFSLayoutRootedV1].includes(selected)) {
    throw new Error(`unsupported UnixFS layout ${JSON.stringify(value)}`)
  }
  return selected
}
