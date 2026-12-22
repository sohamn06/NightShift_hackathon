import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { summarize } from './summarize.mjs'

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
