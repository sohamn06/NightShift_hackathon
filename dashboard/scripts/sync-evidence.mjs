import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { summarize } from './summarize.mjs'

const runs = join(import.meta.dirname, '../../runs')
const publicDir = join(import.meta.dirname, '../public')
const output = join(publicDir, 'evidence')
// Publication requires review of the sanitized export, not just a plausible folder name.
const approved = new Map([
  ['65f07374-c115-480f-bc7d-ace7bbafe3f1', 'c2d5f3e228aad56bd30c4d889e5aadb72eb8a049d02ee5ecee18e127c00b3f57'],
])
const allowed = /^(?:morning\.(?:md|json)|events\.jsonl|candidate\.patch|guardian\.tap|scan-[1-9]\d*\.tap)$/
const sensitive = /file:\/\/|[a-z]:[\\/]|\/Users\/|\/home\/|\.(?:nightguard|omega)[\\/]|bearer\s+|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|-----BEGIN .*PRIVATE KEY|[\w.-]+@[\w.-]+\.[a-z]+|(?:password|api[_-]?key|secret|access[_-]?token)["']?\s*[:=]/i

function load(id, name, digest) {
  const path = join(runs, id, name)
  assert(lstatSync(path).isFile(), `Not a regular file: ${name}`)
  const bytes = readFileSync(path)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, `Hash mismatch: ${name}`)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  assert(!sensitive.test(text), `Refusing potentially private data in ${name}`)
  return bytes
}

function prepare({ name: id }) {
  const manifest = load(id, 'manifest.json', approved.get(id))
  const { id: shift, files } = JSON.parse(manifest.toString())
  assert.equal(shift, id)
  const assets = new Map([['manifest.json', manifest]])
  for (const [name, hashes] of Object.entries(files)) {
    assert(allowed.test(name), `Unapproved artifact: ${name}`)
    assets.set(name, load(id, name, hashes.exportSha256))
  }
  const report = summarize(id, assets)
  return { report, assets }
}

assert(lstatSync(runs).isDirectory() && lstatSync(publicDir).isDirectory())
const exports = readdirSync(runs, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && approved.has(entry.name))
  .map(prepare)
  .sort((a, b) => b.report.summary.started.localeCompare(a.report.summary.started))
assert(exports.length, 'No approved exports. Include ../runs in the build context.')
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
