import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { summarize } from './summarize.mjs'
import { validatePhase2 } from './validate-phase2.mjs'
import { verifyRecovery } from '../../recovery/verify.mjs'

const runs = join(import.meta.dirname, '../../runs')
const phase2Dir = join(import.meta.dirname, '../../phase2/evidence')
const publicDir = join(import.meta.dirname, '../public')
const output = join(publicDir, 'evidence')
// Publication requires review of the sanitized export, not just a plausible folder name.
const approved = new Map([
  ['65f07374-c115-480f-bc7d-ace7bbafe3f1', 'c2d5f3e228aad56bd30c4d889e5aadb72eb8a049d02ee5ecee18e127c00b3f57'],
])
const approvedPhase2Manifest = 'dc3b7dfac9e127ed71bdcfe601e7f69d2b80064605728c5b28a6f56f2f82b50d'
const allowed = /^(?:morning\.(?:md|json)|events\.jsonl|candidate\.patch|guardian\.tap|scan-[1-9]\d*\.tap)$/
const allowedPhase2 = /^(?:dashboard\.json|attempts\.json|candidate\.patch|guardian\.tap|before\.tap|before\.lcov|after\.tap|after\.lcov)$/
const sensitive = /file:\/\/|(?<![a-zA-Z])[a-z]:[\\/]|\/Users\/|\/home\/|\.(?:nightguard|omega)[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+|(?:password|api[_-]?key|secret|access[_-]?token)["']?\s*[:=]/i

function loadFile(baseDir, name, digest) {
  const path = join(baseDir, name)
  assert(lstatSync(path).isFile(), `Not a regular file: ${name}`)
  const bytes = readFileSync(path)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, `Hash mismatch: ${name}`)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  assert(!sensitive.test(text), `Refusing potentially private data in ${name}`)
  return bytes
}

function prepare({ name: id }) {
  const manifest = loadFile(join(runs, id), 'manifest.json', approved.get(id))
  const { id: shift, files } = JSON.parse(manifest.toString())
  assert.equal(shift, id)
  const assets = new Map([['manifest.json', manifest]])
  for (const [name, hashes] of Object.entries(files)) {
    assert(allowed.test(name), `Unapproved artifact: ${name}`)
    assets.set(name, loadFile(join(runs, id), name, hashes.exportSha256))
  }
  const report = summarize(id, assets)
  return { report, assets }
}

function preparePhase2() {
  assert(lstatSync(phase2Dir).isDirectory(), 'Missing ../phase2/evidence in build context.')
  const manifest = loadFile(phase2Dir, 'manifest.json', approvedPhase2Manifest)
  const { files } = JSON.parse(manifest.toString())
  const assets = new Map([['manifest.json', manifest]])
  for (const [name, hashes] of Object.entries(files)) {
    assert(allowedPhase2.test(name), `Unapproved Phase 2 artifact: ${name}`)
    assets.set(name, loadFile(phase2Dir, name, hashes.exportSha256))
  }
  const dashboard = validatePhase2(assets)
  return { dashboard, assets }
}

assert(lstatSync(runs).isDirectory() && lstatSync(publicDir).isDirectory())
const exports = readdirSync(runs, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && approved.has(entry.name))
  .map(prepare)
  .sort((a, b) => b.report.summary.started.localeCompare(a.report.summary.started))
assert(exports.length, 'No approved exports. Include ../runs in the build context.')
const phase2 = preparePhase2()
const recovery = verifyRecovery()

// Remove stale generated evidence only after every export has validated.
rmSync(output, { recursive: true, force: true })
mkdirSync(output)
for (const { report, assets } of exports) {
  const dir = join(output, report.summary.id)
  mkdirSync(dir)
  for (const [name, bytes] of assets) writeFileSync(join(dir, name), bytes)
  console.log(`${report.summary.id}: ${assets.size} validated files, ${report.eventCount} events`)
}
const index = JSON.stringify(exports.map(item => item.report))
writeFileSync(join(output, 'index.json'), index)
console.log(`Evidence index: ${Buffer.byteLength(index)} bytes`)

const phase2Out = join(output, 'phase2')
mkdirSync(phase2Out)
for (const [name, bytes] of phase2.assets) writeFileSync(join(phase2Out, name), bytes)
console.log(`phase2: ${phase2.assets.size} validated files, ${phase2.dashboard.phase2CloudDemo.attempts.length} attempts`)

const recoveryOut = join(output, 'recovery')
mkdirSync(recoveryOut)
for (const [name, bytes] of recovery.assets) writeFileSync(join(recoveryOut, name), bytes)
console.log(`recovery: ${recovery.assets.size} validated files, ${recovery.doc.id}`)
