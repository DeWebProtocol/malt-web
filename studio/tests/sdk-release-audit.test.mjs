import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function audit({ core = 'v0.0.9-RC.1', sdkCore = core, sdkCommit = 'b'.repeat(64), sdkVersion = '0.0.2-RC.1', integrity = 'sha512-YWJj' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-sdk-audit.'))
  try {
    const scripts = path.join(root, 'scripts')
    const consoleRoot = path.join(root, 'studio')
    const packageRoot = path.join(consoleRoot, 'node_modules/@dewebprotocol/malt')
    fs.mkdirSync(scripts)
    fs.mkdirSync(path.join(packageRoot, 'src'), { recursive: true })
    fs.copyFileSync(path.resolve(process.cwd(), '../scripts/check-console-malt-ts.mjs'), path.join(scripts, 'check-console-malt-ts.mjs'))
    const dependency = `https://github.com/DeWebProtocol/malt-ts/archive/${'a'.repeat(40)}.tar.gz`
    const dependencies = { '@dewebprotocol/malt': dependency }
    fs.writeFileSync(path.join(consoleRoot, 'package.json'), JSON.stringify({ version: '0.0.1', dependencies }))
    fs.writeFileSync(path.join(consoleRoot, 'package-lock.json'), JSON.stringify({ packages: {
      '': { version: '0.0.1', dependencies },
      'node_modules/@dewebprotocol/malt': { version: sdkVersion, resolved: dependency, integrity }
    } }))
    fs.writeFileSync(path.join(packageRoot, 'package.json'), JSON.stringify({
      name: '@dewebprotocol/malt', version: sdkVersion,
      exports: { './package.json': './package.json', './release': { import: './src/release.mjs' } }
    }))
    fs.writeFileSync(path.join(packageRoot, 'src/release.mjs'),
      `export const maltTSVersion = ${JSON.stringify(sdkVersion)};\nexport const maltCoreRelease = ${JSON.stringify({ version: sdkCore, commit: sdkCommit, cargoLockSha256: 'c'.repeat(64) })};\n`)
    fs.writeFileSync(path.join(consoleRoot, 'malt-core.lock.json'), JSON.stringify({
      source_repository: 'https://github.com/DeWebProtocol/malt-core-rust.git', version: core,
      source_commit: 'b'.repeat(64), cargo_lock_sha256: 'c'.repeat(64)
    }))
    return spawnSync(process.execPath, [path.join(scripts, 'check-console-malt-ts.mjs')], { encoding: 'utf8', timeout: 10000 })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

describe('Console and Gateway release alignment', () => {
  for (const options of [{}, { core: 'v0.0.8', sdkVersion: '0.0.1' }]) {
    it(`accepts aligned releases ${JSON.stringify(options)}`, () => {
      const result = audit(options)
      expect(result.error).toBeUndefined()
      expect(result.status, result.stderr).toBe(0)
    })
  }
  for (const options of [
    { sdkCommit: 'b'.repeat(40) }, { sdkCommit: 'a'.repeat(64) }, { sdkCore: 'v0.0.8' }, { sdkCore: 'v0.0.9-rc.1' },
    { core: 'v0.1.0' }, { core: 'v0.0.9-RC..1' }, { core: 'v0.0.9-RC.01' },
    { core: 'v0.0.09-RC.1' }, { sdkVersion: '0.0.2-RC.01' }, { integrity: '' }
  ]) {
    it(`rejects an invalid or mismatched pin ${JSON.stringify(options)}`, () => {
      const result = audit(options)
      expect(result.error).toBeUndefined()
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/does not match|invalid/)
    })
  }
})
