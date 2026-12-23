import assert from 'node:assert/strict'

function isHttpsUrl(value) {
  return typeof value === 'string' && /^https:\/\/[^\s]+$/.test(value)
}

export function validatePhase2(assets) {
  const read = name => assets.get(name)?.toString('utf8')
  const manifest = JSON.parse(read('manifest.json'))
  const dashboard = JSON.parse(read('dashboard.json'))
  const attemptsDoc = JSON.parse(read('attempts.json'))

  assert.equal(manifest.schemaVersion, '1.0')
  assert.equal(dashboard.schemaVersion, '1.0')
  assert.equal(attemptsDoc.schemaVersion, '1.0')

  const hist = dashboard.historicalOvernight
  assert.equal(hist?.kind, 'historical_overnight')
  assert.equal(hist.shiftId, '65f07374-c115-480f-bc7d-ace7bbafe3f1')
  assert.equal(hist.sixHourRequirementMet, true)
  assert.equal(hist.sevenHourTargetMet, false)

  const demo = dashboard.phase2CloudDemo
  assert.equal(demo?.kind, 'phase2_sonar_cloud_demo')
  assert.equal(demo.project, manifest.project)
  assert.equal(demo.finding?.id, manifest.findingId)
  assert.equal(demo.revisions?.baseline, manifest.baseline)
  assert.equal(demo.summary?.successfulShiftId, manifest.successfulShiftId)
  assert.deepEqual(demo.attempts, attemptsDoc.attempts)
  assert.deepEqual(demo.cleanEngineScan, attemptsDoc.cleanEngineScan)

  assert(Array.isArray(demo.attempts) && demo.attempts.length === 3, 'Expected three genuine demo attempts')
  const rejected = demo.attempts.filter(a => a.operation === 'rejected')
  const verified = demo.attempts.filter(a => a.operation === 'verified')
  assert.equal(rejected.length, demo.summary.rejectedAttempts)
  assert.equal(verified.length, demo.summary.verifiedAttempts)
  assert.equal(demo.attempts.length, demo.summary.demoAttempts)
  assert.equal(rejected.every(a => a.guardian === null && a.state === 'blocked'), true)
  assert.equal(verified.length, 1)
  assert(verified[0].guardian && verified[0].guardian.run !== verified[0].scout.run)

  assert.equal(demo.cloudSnapshots?.preRepair?.gate, 'ERROR')
  assert.equal(demo.cloudSnapshots?.postMerge?.gate, 'OK')
  assert.equal(demo.cloudSnapshots?.postMerge?.openIssues, 0)
  assert.equal(demo.cleanEngineScan?.analysis?.gate, 'OK')
  assert.equal(demo.cleanEngineScan?.openIssues, 0)

  for (const link of [
    demo.github?.demoRepository,
    demo.github?.pullRequest,
    demo.github?.prCiRun,
    demo.github?.mainCiRun,
  ]) {
    assert(isHttpsUrl(link), `Invalid external URL: ${link}`)
  }

  for (const name of Object.values(demo.artifacts ?? {})) {
    assert(assets.has(name), `Missing artifact referenced by dashboard.json: ${name}`)
  }

  const patch = read('candidate.patch')
  assert.deepEqual(patch.match(/^-(?!-).*$/gm), ['-  price = price;'])
  assert.equal(patch.match(/^\+(?!\+).*$/gm), null)

  for (const tap of ['before.tap', 'guardian.tap', 'after.tap']) {
    const content = read(tap)
    assert.match(content, /^# tests 5$/m, tap)
    assert.match(content, /^# pass 5$/m, tap)
    assert.match(content, /^# fail 0$/m, tap)
  }

  return dashboard
}
