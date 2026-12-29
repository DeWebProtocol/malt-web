#!/usr/bin/env node
// Offline operator tool. Authentication and acceptance of terms happen at
// intake. No application or submission gets access to this private directory.
import { createHash, randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { iconLimit, validateManifest } from '../format.mjs'
import { pack, publishReleases } from '../tools/pack.mjs'
import { npmBuild, validName } from './build.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const now = () => new Date().toISOString()
const decode = new TextDecoder('utf-8', { fatal: true })
const account = () => [process.env.USERDOMAIN, userInfo().uid, userInfo().username].join('/')
const usage = 'node review/cli.mjs <private-directory> init|submit|build|list|approve|reject|publish …'

function check(value, message) {
  if (!value) throw new Error(message)
}

function separate(a, b) {
  const outside = path => isAbsolute(path) || path === '..' || path.startsWith('..' + sep)
  check(outside(relative(a, b)) && outside(relative(b, a)), 'Keep private state, source and public directories separate')
}

async function bytes(path, limit) {
  const stat = await lstat(path)
  check(stat.isFile() && stat.nlink === 1 && stat.size <= limit, 'Expected a regular file within the size limit')
  const value = await readFile(path)
  check(value.length === stat.size, 'File changed during intake')
  return value
}

// Names and lengths frame the file contents. Empty directories have no
// meaning. The digest covers exactly the files passed into the build.
async function snapshot(dir) {
  const files = new Map()
  const digest = createHash('sha256')
  let remaining = 64 * 1024 * 1024
  let entries = 0
  async function walk(folder, prefix, depth) {
    check(depth <= 16 && (await lstat(folder)).isDirectory(), 'Invalid source directory')
    const names = new Set()
    for (const name of (await readdir(folder)).sort()) {
      const key = prefix + name
      check(++entries <= 4096 && key.length <= 512 && validName(name) && !names.has(name.toLowerCase()) &&
        !/^(dist|node_modules|credentials|secrets)$|\.(pem|key|p12|pfx|studio\.json)$/i.test(name), 'Invalid source path')
      names.add(name.toLowerCase())
      const path = join(folder, name)
      if ((await lstat(path)).isDirectory()) {
        await walk(path, key + '/', depth + 1)
      } else {
        const data = await bytes(path, remaining)
        remaining -= data.length
        digest.update(JSON.stringify([key, data.length])).update(data)
        files.set(key, data)
      }
    }
  }
  await walk(dir, '', 1)
  return { files, sourceSha256: digest.digest('hex') }
}

async function materialize(directory, files, mount = false) {
  await mkdir(directory)
  // The outer queue remains 0700. The isolated worker has a different UID
  // and must be able to read the submission even under a restrictive umask.
  if (mount) await chmod(directory, 0o755)
  for (const [name, data] of files) {
    const path = join(directory, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data, { flag: 'wx' })
    if (mount) {
      await chmod(path, 0o644)
      for (let dir = dirname(path); dir !== directory; dir = dirname(dir)) await chmod(dir, 0o755)
    }
  }
}

async function submit(dir, state, [publisherId, terms, input, metadata]) {
  check(terms === state.terms, 'Current terms must be accepted before submission')
  check(/^[a-z0-9][a-z0-9_-]{0,63}$/.test(publisherId) && !['studio', 'malt'].includes(publisherId),
    'Expected a verified third-party publisher ID')
  separate(dir, await realpath(input))
  const { files, sourceSha256 } = await snapshot(input)
  check(files.get('manifest.json')?.length <= 256 * 1024, 'Missing or oversized manifest.json')
  check(!files.has('icon.svg') || !files.has('icon.png'), 'Provide only one app icon')
  const manifest = validateManifest(JSON.parse(decode.decode(files.get('manifest.json'))))
  const { id, version } = manifest
  check(!/^(studio|malt)\./.test(id) && id !== 'example.counter', 'Reserved application ID')
  for (const previous of state.jobs.filter(job => job.manifest.id === id)) {
    check(previous.publisherId === publisherId, 'Application ID already claimed')
    check(previous.manifest.version !== version || previous.status === 'rejected', 'Version is pending or already approved')
  }
  const raw = await bytes(metadata, 65536)
  const listing = JSON.parse(decode.decode(raw))
  check(listing && Object.keys(listing).every(k => ['tagIds', 'releaseNotes', 'description'].includes(k)) &&
    (listing.description === undefined || listing.description === manifest.description) &&
    Array.isArray(listing.tagIds) && listing.tagIds.length <= 12 &&
    listing.tagIds.every(tag => state.tags.includes(tag)) && new Set(listing.tagIds).size === listing.tagIds.length &&
    (listing.releaseNotes === undefined || (typeof listing.releaseNotes === 'string' && listing.releaseNotes.length <= 1200)),
    'Invalid listing or unknown tag')
  if (files.has('listing.json')) check(files.get('listing.json').equals(raw), 'Conflicting listing.json')
  if (files.has('package.json')) {
    const pkg = JSON.parse(decode.decode(files.get('package.json')))
    check(files.has('package-lock.json') && typeof pkg.scripts?.build === 'string' && pkg.scripts.build.trim(),
      'npm projects need a lockfile and build script')
  } else {
    check(files.has('index.html'), 'Static projects need index.html')
    check(![...files.keys()].some(path => path !== 'index.html' && /\.html?$/i.test(path)), 'Only one HTML entry is allowed')
  }
  const job = { submissionId: randomUUID(), status: 'submitted', publisherId, manifest, terms,
    submittedAt: now(), sourceSha256, listingSha256: hash(raw), listing }
  const folder = join(dir, job.submissionId)
  await mkdir(folder)
  await materialize(join(folder, 'source'), files, files.has('package.json'))
  await writeFile(join(folder, 'listing.json'), raw, { flag: 'wx' })
  state.jobs.push(job)
  return job
}

async function build(folder, job, files, image) {
  const buildId = randomUUID()
  const stage = join(folder, buildId)
  const fixed = new Map([...files].filter(([key]) => ['manifest.json', 'initial.json', 'icon.svg', 'icon.png'].includes(key)))
  fixed.set('listing.json', await readFile(join(folder, 'listing.json')))
  await materialize(stage, fixed)
  const npm = files.has('package.json')
  try {
    // Only byte-for-byte copies of the pre-build declarations may be
    // repeated in dist. pack() checks both against the frozen inputs.
    const output = npm ? await npmBuild(join(folder, 'source'), image) :
      new Map([...files].filter(([key]) => key === 'index.html' || /\.(m?js|css)$/.test(key)))
    await materialize(join(stage, 'dist'), output)
    const { entry, bytes: body, icon } = await pack(stage)
    entry.publisherId = job.publisherId
    check(hash(body) === entry.sha256 && JSON.stringify(entry.manifest) === JSON.stringify(job.manifest),
      'Candidate differs from submission')
    await writeFile(join(folder, 'candidate.studio.json'), body)
    if (icon) await writeFile(join(folder, 'candidate.png'), icon)
    const build = { buildId, image: npm ? image : null, node: process.version, builtAt: now(), entry }
    job.build = build
    job.reviewDigest = reviewDigest(job)
    job.status = 'built'
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

function reviewDigest({ submissionId, sourceSha256, listingSha256, publisherId, terms, build }) {
  return hash(JSON.stringify({ submissionId, sourceSha256, listingSha256, publisherId, terms, build }))
}

async function command(dir, state, cmd, args) {
  if (cmd === 'list') return state.jobs
  if (cmd === 'submit') return submit(dir, state, args)
  const [id, value, reason] = args
  const job = state.jobs.find(job => job.submissionId === id)
  check(job, 'Unknown submission')
  const folder = join(dir, job.submissionId)
  if (cmd === 'reject') {
    check(['submitted', 'built'].includes(job.status) && value?.trim(), 'Expected a pending submission and reason')
    job.decision = { actor: state.admin, decision: 'reject', reason: value, time: now() }
    job.status = 'rejected'
    return job
  }
  const { files, sourceSha256 } = await snapshot(join(folder, 'source'))
  const listing = await bytes(join(folder, 'listing.json'), 65536)
  check(sourceSha256 === job.sourceSha256 && hash(listing) === job.listingSha256, 'Frozen inputs changed')
  if (cmd === 'build') {
    check(job.status === 'submitted', 'Expected a submitted application')
    await build(folder, job, files, state.image)
    return job
  }
  check(job.build && reviewDigest(job) === job.reviewDigest, 'A frozen review candidate is required')
  const candidate = await bytes(join(folder, 'candidate.studio.json'), 16 * 1024 * 1024)
  check(hash(candidate) === job.build.entry.sha256, 'Candidate bytes changed')
  const icon = job.build.entry.iconSha256 && await bytes(join(folder, 'candidate.png'), iconLimit)
  if (icon) check(hash(icon) === job.build.entry.iconSha256, 'Candidate icon changed')
  if (cmd === 'approve') {
    check(job.status === 'built' && value === job.reviewDigest && reason?.trim(), 'Expected the reviewed digest and a reason')
    check(job.publisherId !== state.adminPublisherId, 'Self-review is disabled')
    job.decision = { actor: state.admin, decision: 'approve', reviewDigest: value, reason, time: now() }
    job.status = 'approved'
  } else if (cmd === 'publish') {
    check(job.status === 'approved' && job.decision?.decision === 'approve' &&
      job.decision.actor === state.admin && job.decision.reviewDigest === job.reviewDigest,
      'Only approved candidates may be published')
    separate(dir, await realpath(value))
    await publishReleases([{ entry: job.build.entry, bytes: decode.decode(candidate), icon }], value)
    job.status = 'published'
    job.publishedAt = now()
  } else throw new Error(usage)
  return job
}

export async function run([directory, cmd, ...args]) {
  check(directory && cmd, usage)
  const counts = { init: [3, 4], submit: [4], build: [1], list: [0], approve: [3], reject: [2], publish: [2] }
  check(Object.hasOwn(counts, cmd) && counts[cmd].includes(args.length), usage)
  if (cmd === 'init') {
    const [adminPublisherId, terms, tags, image] = args
    check(/^[a-z0-9][a-z0-9_-]{0,63}$/.test(adminPublisherId ?? '') && terms && tags &&
      tags.split(',').every(id => /^[a-z][a-z0-9-]{0,31}$/.test(id)) &&
      (!image || /^sha256:[a-f0-9]{64}$/.test(image)), 'Expected admin publisher ID, terms version, tags and optional image ID')
    await mkdir(directory, { mode: 0o700 })
    const state = { admin: account(), adminPublisherId, terms, tags: tags.split(','), image, jobs: [] }
    await writeFile(join(directory, 'queue.json'), JSON.stringify(state), { flag: 'wx', mode: 0o600 })
    return state
  }
  const dir = await realpath(resolve(directory))
  const stat = await lstat(dir)
  check(process.platform === 'win32' || (stat.uid === process.getuid() && !(stat.mode & 0o077)),
    'Private state must be owned by the administrator with mode 0700')
  const lock = join(dir, '.busy')
  await mkdir(lock)
  try {
    const queue = join(dir, 'queue.json')
    const state = JSON.parse(await readFile(queue, 'utf8'))
    check(state.admin === account(), 'Only the configured operator may run this queue')
    const result = await command(dir, state, cmd, args)
    if (cmd !== 'list') {
      const temp = join(dir, randomUUID() + '.tmp')
      await writeFile(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600 })
      await rename(temp, queue)
    }
    return result
  } finally {
    await rmdir(lock)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    console.log(JSON.stringify(await run(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid JSON' : error.message)
    process.exitCode = 1
  }
}
