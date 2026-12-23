import { useState } from 'react'
import { Download, ShieldCheck } from 'lucide-react'
import { date, precise } from '../data/parser'
import { Diff, Drawer } from './Drawer'
import { Resource } from './Resource'

type RecoveryData = typeof import('../../../recovery/evidence/recovery.json')
const base = '/evidence/recovery/'
const files = ['recovery.json', 'REPORT.md', 'manifest.json', 'scan-1.tap', 'guardian.tap', 'scan-2.tap', 'candidate.patch']

// The build verifies the pinned manifest and all receipts. Fail closed on a stale or mismatched response too.
function parseRecovery(text: string): RecoveryData {
  const data = JSON.parse(text) as RecoveryData
  const resume = data.timeline.find(e => e.event === 'omega.resuming')
  const requests = data.timeline.filter(e => e.event === 'repair.requested')
  if (data.kind !== 'final_engine_recovery' || data.result !== 'PASS' || !data.checkpoint ||
    resume?.checkpoint !== data.checkpoint || resume.pid !== data.recoveryPid || data.originalPid === data.recoveryPid ||
    !data.observations.some(o => o.observation === 'exit' && o.signal === 'SIGKILL' && o.worker === data.originalPid) ||
    requests.length !== 1 || requests[0].time >= data.killed || data.duplicates !== 0 || data.requestsAfterRestart !== 0 ||
    data.tests.map(t => t.passed).join() !== '6,9,9' || data.earlierAttempt.summary.state !== 'blocked') {
    throw new Error('Inconsistent recovery evidence')
  }
  return data
}

function RecoveryDetails({ data }: { data: RecoveryData }) {
  const [open, setOpen] = useState('')
  const [baseline, guardian, rescan] = data.tests
  const score = (test: typeof baseline) => `${test.passed}/${test.passed + test.failures.length}`
  const timeline = [
    [baseline.time, `Scout found ${baseline.failures.length} failures · ${score(baseline)} passed`],
    [data.saved, 'Tirion proposal saved · Guardian pending'],
    [data.killed, `Forced worker termination · SIGKILL sent to PID ${data.originalPid}`],
    [data.exited, `Worker ${data.originalPid} exited`],
    [data.resumed, 'Supervisor restarted the shift'],
    [data.omegaResume, `Worker ${data.recoveryPid} recovered the identical checkpoint`],
    [guardian.time, `Guardian verified the saved repair · ${score(guardian)} passed`],
    [rescan.time, `Scout rescan · ${score(rescan)} passed`],
  ]
  return <>
    <div className="heading"><h2><ShieldCheck size={20} />Final-engine recovery</h2>
      <strong className="recovery-status">{data.result}</strong></div>
    <p>Separate interruption demo · {date(data.started)} UTC · Engine <code>{data.engine.slice(0, 7)}</code> · Not part of the historical overnight shift</p>
    <div className="recovery-grid">
      <div>
        <dl>
          <div><dt>Regression results</dt><dd className="success">{score(baseline)} → {score(guardian)}</dd></div>
          <div><dt>Duplicate repair requests</dt><dd className="success">{data.duplicates} of {data.requests}</dd></div>
          <div><dt>Checkpoint recovered</dt><dd>Identical</dd></div>
          <div><dt>Wall time</dt><dd>{precise(data.wallMs)}</dd></div>
          <div><dt>Monitored time</dt><dd>{precise(data.monitoredMs)}</dd></div>
        </dl>
        <code className="recovery-id">{data.checkpoint}</code>
        <p>The worker stopped between repair and verification. Guardian used the saved proposal without a second request.</p>
      </div>
      <ol className="timeline" aria-label="Recovery timeline in UTC">{timeline.map(([time, label]) =>
        <li key={time}><time dateTime={time} title={time}>{time.slice(11, 23)}</time><span>{label}</span></li>,
      )}</ol>
    </div>
    <p>Earlier attempt: {data.earlierAttempt.summary.state} before interruption. Tirion’s response was unconfirmed. This successful shift used a fresh target.</p>
    <div className="recovery-links">
      <button onClick={() => setOpen('recovery.json')}>Inspect recovery evidence</button>
      <a download href={`${base}REPORT.md`}><Download size={15} />Recovery report</a>
      <a download href={`${base}recovery.json`}><Download size={15} />Timeline &amp; receipts</a>
    </div>
    {open && <Drawer title="Recovery evidence" close={() => setOpen('')}>
      <select aria-label="Recovery artifact" value={open} onChange={e => setOpen(e.target.value)}>
        {files.map(file => <option key={file}>{file}</option>)}
      </select>
      <a download href={base + open}><Download size={15} />Download {open}</a>
      <Resource src={base + open} parse={String}>{text => open === 'candidate.patch' ? <Diff text={text} /> : <pre>{text}</pre>}</Resource>
    </Drawer>}
  </>
}

export function Recovery() {
  return <article id="recovery" className="panel" aria-label="Resilience: final-engine recovery">
    <Resource src={`${base}recovery.json`} parse={parseRecovery}>{data => <RecoveryDetails data={data} />}</Resource>
  </article>
}
