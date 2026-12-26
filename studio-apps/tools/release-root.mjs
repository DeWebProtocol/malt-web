import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createReleaseWriter } from '../../studio/scripts/release-writer.mjs'
import { releaseRoot as computeRoot } from '../../studio/src/apps/release-root.mjs'

export { createReleaseWriter }

export async function releaseRoot(files, writer) {
  const active = writer ?? await createReleaseWriter()
  try {
    return await computeRoot(files, active)
  } finally {
    if (!writer) active.terminate()
  }
}

async function readRelease(directory) {
  const files = new Map()
  let total = 0
  let directories = 0
  async function walk(path, prefix, depth) {
    if (depth > 16 || ++directories > 2048 || !(await lstat(path)).isDirectory()) {
      throw new Error('Expected a bounded release directory without symlinks')
    }
    const children = await readdir(path, { withFileTypes: true })
    if (!children.length) throw new Error('Empty release directory')
    for (const entry of children) {
      const child = join(path, entry.name)
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        await walk(child, name + '/', depth + 1)
      } else {
        if (!entry.isFile()) throw new Error('Expected regular release files')
        total += (await lstat(child)).size
        if (total > 8 * 1024 * 1024 || files.size >= 128) throw new Error('Oversized Studio release')
        files.set(name, await readFile(child))
      }
    }
  }
  await walk(directory, '', 1)
  return files
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/release-root.mjs DIRECTORY')
  console.log(await releaseRoot(await readRelease(process.argv[2])))
}
