import assert from 'node:assert/strict'

function parseTap(text, event) {
  if (!text) return null
  const cases = [...text.matchAll(/^(not )?ok \d+ - (.+)$/gm)]
  const total = Number(text.match(/^# tests (\d+)$/m)?.[1])
  const passed = Number(text.match(/^# pass (\d+)$/m)?.[1])
  assert.equal(cases.length, total)
  assert.equal(cases.filter(match => !match[1]).length, passed)
  assert.equal(passed, event.passed)
  assert.deepEqual(cases.filter(match => match[1]).map(match => match[2]), event.failures)
  return { total, passed, names: cases.filter(match => !match[1]).map(match => match[2]) }
}

// Only describe comparisons that can be traced to both the proposal and a diff hunk.
function comparisons(patch, proposal) {
  const changes = new Map()
  let file, name, before
  for (const line of patch?.split('\n') ?? []) {
    if (line.startsWith('+++ b/')) file = line.slice(6)
    if (line.startsWith('@@')) name = undefined
    if (line.startsWith(' export function ')) name = line.match(/function (\w+)/)?.[1]
    if (line.startsWith('- ')) before = line.slice(1)
    if (file && name && before && line.startsWith('+ ') && proposal?.changes?.[name] === line.slice(1)) {
      const expr = /^\s*return (\w+) ([<>]=?) (\w+);$/
      const old = before.match(expr)
      const next = line.slice(1).match(expr)
      const comparison = old && next && old[1] === next[1] && old[3] === next[3] && old[2][0] === next[2][0] && old[2] !== next[2]
      changes.set(name, { file, comparison: comparison ? { left: old[1], right: old[3], wasInclusive: old[2].endsWith('=') } : null })
      before = undefined
    }
  }
  return changes
}

export function summarize(id, assets) {
  const read = name => assets.get(name)?.toString()
  const { summary, events: embedded, artifacts } = JSON.parse(read('morning.json'))
  const events = read('events.jsonl').trimEnd().split('\n').map(line => JSON.parse(line))
  assert.equal(summary.id, id)
  assert.deepEqual(events, embedded)
  assert.deepEqual(artifacts, events.flatMap(e => e.artifact ? [e.artifact] : []))
  assert(events.every((e, i) => e.shift === id && ['worker', 'supervisor'].includes(e.pid) &&
    Number.isFinite(Date.parse(e.time)) && (!i || e.time >= events[i - 1].time)))
  assert.equal(summary.wallMs, Date.parse(summary.ended) - Date.parse(summary.started))
  assert.equal(summary.monitoredMs + summary.unmonitoredMs, summary.wallMs)
  assert.equal(summary.durationMet, summary.monitoredMs >= summary.targetMs)
  if (assets.has('morning.md')) assert(read('morning.md').includes(`- id: ${id}\n`))

  const select = kind => events.filter(e => e.event === kind)
  const scans = select('scout.scanned')
  const checkpoints = select('omega.checkpoint')
  const requests = select('repair.requested')
  const proposal = select('repair.proposed').at(-1)
  const guardian = select('guardian.verified').at(-1)
  const handoff = select('guardian.handoff').at(-1)
  const receipt = select('guardian.executed').at(-1)
  const baseline = scans.find(e => e.receipt?.run === handoff?.scoutRun) ?? scans[0]
  const linked = Boolean(handoff && baseline?.receipt?.run === handoff.scoutRun &&
    handoff.scoutRun === receipt?.scoutRun && handoff.revision === summary.revision &&
    receipt?.receipt?.run && receipt.receipt.run !== handoff.scoutRun)
  assert.equal(scans.length, summary.scans)
  assert.equal(requests.length, summary.repairRequests)
  assert.equal(select('heartbeat').length, summary.heartbeats)
  const results = new Map()
  for (const e of [...scans, ...select('guardian.verified')]) {
    results.set(e.artifact, parseTap(read(e.artifact), e))
  }
  const before = results.get(baseline?.artifact)
  const after = results.get(guardian?.artifact)
  const changes = comparisons(read('candidate.patch'), proposal)
  const repairs = summary.findings.map(test => {
    const name = test.split(' ')[0]
    const change = changes.get(name)
    const verified = Boolean(change && linked && baseline.failures.includes(test) && after?.names.includes(test) &&
      guardian.exit === 0 && summary.operation === 'verified')
    return { name, test, ...change, verified }
  })
  const issues = events.filter(e => /fail|reject|uncertain|error|interrupt|abort/i.test(e.event))
  const milestones = new Set([checkpoints[0], baseline, scans.at(-1), ...issues])
  const timeline = events.filter(e => milestones.has(e) || /^(shift\.|repair\.|guardian\.verified|.*recover|.*restart)/.test(e.event))
    .map(({ time, event, passed, failures }) => ({ time, event, passed, failed: failures?.length }))
  const checks = select('preflight.passed')[0]?.checks
  const counts = result => result && { passed: result.passed, total: result.total }
  const patch = read('candidate.patch')
  return {
    summary, repairs, timeline, linked, before: counts(before), after: counts(after),
    files: [...assets.keys()], eventCount: events.length, cycles: select('cycle.completed').length,
    checkpoints: new Set(checkpoints.map(e => e.checkpoint).filter(Boolean)).size,
    baseline: baseline?.artifact, proposal: proposal?.receipt, guardian: guardian?.event,
    warnings: [...(checks?.warnings ?? []), ...(checks?.blockers ?? []), ...new Set(issues.map(e => e.event))],
    comparisonOnly: Boolean(changes.size && [...changes.values()].every(c => c.comparison) &&
      patch.match(/^[+-](?![+-])/gm)?.length === changes.size * 2),
    cleanRescans: scans.slice(1).filter(e => {
      const result = results.get(e.artifact)
      return result && e.exit === 0 && result.passed === result.total
    }).length,
    duplicateRequests: requests.length - new Set(requests.map(e => JSON.stringify([...e.findings].sort()))).size,
  }
}
