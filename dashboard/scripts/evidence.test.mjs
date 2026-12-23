import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { summarize } from './summarize.mjs'
import { validatePhase2 } from './validate-phase2.mjs'
import { validateRecovery, verifyRecovery } from '../../recovery/verify.mjs'

const output = join(import.meta.dirname, '../dist/evidence')
const reports = JSON.parse(readFileSync(join(output, 'index.json'), 'utf8'))
assert(reports.length > 0, 'Build the dashboard before running the evidence checks')

for (const report of reports) {
  const { id } = report.summary
  const original = join(import.meta.dirname, '../../runs', id)
  const manifest = JSON.parse(readFileSync(join(original, 'manifest.json'), 'utf8'))
  const files = [...Object.keys(manifest.files), 'manifest.json'].sort()
  const assets = new Map(files.map(name => [name, readFileSync(join(original, name))]))
  const { summary, events } = JSON.parse(assets.get('morning.json'))

  test(`${id}: production artifacts are byte-identical and limited to the public export`, () => {
    assert.deepEqual(readdirSync(join(output, id)).sort(), files)
    assert.deepEqual([...report.files].sort(), files)
    for (const [name, bytes] of assets) {
      assert(bytes.equals(readFileSync(join(output, id, name))), name)
    }
  })

  test(`${id}: index represents the recorded run without embedding the full event history`, () => {
    assert.deepEqual(report.summary, summary)
    assert.equal(report.eventCount, events.length)
    assert.equal(report.cycles, events.filter(e => e.event === 'cycle.completed').length)
    assert.equal(report.checkpoints, new Set(events.filter(e => e.checkpoint).map(e => e.checkpoint)).size)
    assert.deepEqual(report.repairs.map(r => r.test), summary.findings)
    assert.equal(report.repairs.filter(r => r.verified).length, summary.verifiedLocally)
    assert(report.timeline.every(t => events.some(e => e.event === t.event && e.time === t.time)))
    assert(!('events' in report))
    assert(JSON.stringify(report).length < 32000)
  })

  test(`${id}: missing technical evidence cannot verify a repair`, () => {
    for (const name of ['candidate.patch', 'guardian.tap']) {
      const subset = new Map(assets)
      subset.delete(name)
      assert(!summarize(id, subset).repairs.some(r => r.verified))
    }
  })

  test(`${id}: inconsistent event history is rejected`, () => {
    const subset = new Map(assets)
    subset.set('events.jsonl', assets.get('events.jsonl').toString().trimEnd().split('\n').slice(1).join('\n'))
    assert.throws(() => summarize(id, subset), assert.AssertionError)
  })
}

const phase2Source = join(import.meta.dirname, '../../phase2/evidence')
const phase2Output = join(output, 'phase2')
const phase2Manifest = JSON.parse(readFileSync(join(phase2Source, 'manifest.json'), 'utf8'))
const phase2Files = [...Object.keys(phase2Manifest.files), 'manifest.json'].sort()
const phase2Assets = new Map(phase2Files.map(name => [name, readFileSync(join(phase2Source, name))]))

test('phase2: production artifacts are byte-identical and limited to the public export', () => {
  assert.deepEqual(readdirSync(phase2Output).sort(), phase2Files)
  for (const [name, bytes] of phase2Assets) {
    assert(bytes.equals(readFileSync(join(phase2Output, name))), name)
  }
})

test('phase2: dashboard payload separates historical shift from Cloud repair and validates all attempts', () => {
  const doc = validatePhase2(phase2Assets)
  assert.equal(doc.historicalOvernight.shiftId, '65f07374-c115-480f-bc7d-ace7bbafe3f1')
  assert.equal(doc.historicalOvernight.sixHourRequirementMet, true)
  assert.equal(doc.historicalOvernight.sevenHourTargetMet, false)
  assert.equal(doc.phase2CloudDemo.attempts.length, 3)
  assert.equal(doc.phase2CloudDemo.summary.rejectedAttempts, 2)
  assert.equal(doc.phase2CloudDemo.summary.verifiedAttempts, 1)
  assert.equal(doc.phase2CloudDemo.cloudSnapshots.postMerge.findingStatus, 'CLOSED')
})

test('phase2: missing artifact or tampered attempts are rejected', () => {
  const missing = new Map(phase2Assets)
  missing.delete('candidate.patch')
  assert.throws(() => validatePhase2(missing))

  const tampered = new Map(phase2Assets)
  const doc = JSON.parse(phase2Assets.get('attempts.json').toString('utf8'))
  doc.attempts.pop()
  tampered.set('attempts.json', Buffer.from(JSON.stringify(doc)))
  assert.throws(() => validatePhase2(tampered), assert.AssertionError)
})

test('recovery: built files match the pinned public export and stay outside overnight metrics', () => {
  const { doc, assets } = verifyRecovery(join(output, 'recovery'))
  assert.deepEqual(assets, verifyRecovery().assets)
  assert(!reports.some(report => report.summary.id === doc.id))
  assert.deepEqual(doc.tests.map(t => t.passed), [6, 9, 9])
  assert.equal(doc.duplicates, 0)
  assert.equal(doc.earlierAttempt.summary.operation, 'uncertain')
})

test('recovery: conflicting observations, replay, PID reuse or missing regression proof cannot pass', () => {
  const { doc, assets } = verifyRecovery()
  for (const change of [
    d => { d.observations.at(-1).proposalSha256 = 'changed' },
    d => { d.timeline.find(e => e.event === 'omega.resuming').checkpoint = 'different' },
    d => { d.observations.find(o => o.observation === 'exit').signal = null },
    d => { d.recoveryPid = d.originalPid },
    d => { d.timeline.push({ ...d.timeline.find(e => e.event === 'repair.requested'), time: d.ended }) },
    d => { d.earlierAttempt.summary.state = 'completed' },
  ]) {
    const altered = structuredClone(doc)
    change(altered)
    assert.throws(() => validateRecovery(altered, assets), assert.AssertionError)
  }
  const altered = new Map(assets)
  altered.set('guardian.tap', assets.get('scan-1.tap'))
  assert.throws(() => validateRecovery(doc, altered), assert.AssertionError)
})
