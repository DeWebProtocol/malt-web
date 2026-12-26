#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const consoleRoot = path.join(repoRoot, 'studio')
const consolePackage = JSON.parse(fs.readFileSync(path.join(consoleRoot, 'package.json'), 'utf8'))
const consoleLock = JSON.parse(fs.readFileSync(path.join(consoleRoot, 'package-lock.json'), 'utf8'))
// Keep the package series on 0.0.x while admitting exact SemVer prereleases.
// Numeric identifiers cannot have leading zeros; empty identifiers are invalid.
const prereleaseIdentifier = '(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)'
const packageVersionPattern = new RegExp(`^0\\.0\\.(?:0|[1-9][0-9]*)(?:-${prereleaseIdentifier}(?:\\.${prereleaseIdentifier})*)?$`)
const coreVersionPattern = new RegExp(`^v${packageVersionPattern.source.slice(1)}`)
const dependency = consolePackage.dependencies?.['@dewebprotocol/malt']
const expectedURL = /^https:\/\/github\.com\/DeWebProtocol\/malt-ts\/archive\/([0-9a-f]{40})\.tar\.gz$/
const dependencyMatch = expectedURL.exec(dependency || '')
if (!dependencyMatch) {
  throw new Error('Console must pin malt-ts by an exact public GitHub commit archive')
}

const lockedRoot = consoleLock.packages?.['']
const lockedPackage = consoleLock.packages?.['node_modules/@dewebprotocol/malt']
if (
  lockedRoot?.dependencies?.['@dewebprotocol/malt'] !== dependency ||
  lockedPackage?.resolved !== dependency ||
  !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(lockedPackage?.integrity || '') ||
  !packageVersionPattern.test(lockedPackage?.version || '') ||
  consolePackage.version !== lockedRoot.version ||
  !packageVersionPattern.test(consolePackage.version || '')
) {
  throw new Error('Console malt-ts dependency or v0.0.x package lock is invalid')
}

const requireFromConsole = createRequire(pathToFileURL(path.join(consoleRoot, 'package.json')))
const installedPackagePath = requireFromConsole.resolve('@dewebprotocol/malt/package.json')
const installedPackage = JSON.parse(fs.readFileSync(installedPackagePath, 'utf8'))
if (
  installedPackage.name !== '@dewebprotocol/malt' ||
  installedPackage.version !== lockedPackage.version
) {
  throw new Error('installed malt-ts package does not match the Console lock')
}

const releaseImport = installedPackage.exports?.['./release']?.import
if (releaseImport !== './src/release.mjs') {
  throw new Error('installed malt-ts package has an unexpected release export')
}
const releaseModulePath = path.join(path.dirname(installedPackagePath), releaseImport)
const { maltCoreRelease, maltTSVersion } = await import(pathToFileURL(releaseModulePath))
if (
  maltTSVersion !== installedPackage.version ||
  !coreVersionPattern.test(maltCoreRelease?.version || '') ||
  !/^[0-9a-f]{64}$/.test(maltCoreRelease?.commit || '')
) {
  throw new Error('installed malt-ts release metadata is invalid')
}

const pin = JSON.parse(fs.readFileSync(process.argv[2] || path.join(consoleRoot, 'malt-core.lock.json'), 'utf8'))
if (
  pin.source_repository !== 'https://github.com/DeWebProtocol/malt-core-rust.git' ||
  pin.version !== maltCoreRelease.version ||
  pin.source_commit !== maltCoreRelease.commit ||
  !/^[0-9a-f]{64}$/.test(pin.cargo_lock_sha256 || '') ||
  pin.cargo_lock_sha256 !== maltCoreRelease.cargoLockSha256
) {
  throw new Error(`Pinned Rust Core ${pin.version} does not match malt-ts ${maltCoreRelease.version}`)
}

process.stdout.write(
  `Studio pins @dewebprotocol/malt ${maltTSVersion} at ${dependencyMatch[1]} over MALT Core ${maltCoreRelease.version}.\n`
)
