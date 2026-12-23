import { Database, ShieldCheck } from 'lucide-react'
import { number, seconds } from '../data/parser'
import type { Counts, Report } from '../data/types'
import { Recovery } from './Recovery'

function score(value?: Counts) {
  return value ? `${value.passed} / ${value.total} passed` : 'Unavailable'
}

export function Verification({ report }: { report: Report }) {
  const { summary: s, before, after } = report
  return <section id="verification" aria-label="Verification">
    <article className="panel">
      <h2><ShieldCheck size={20} />Quality assurance</h2>
      <dl>
        <div><dt>Scout baseline</dt><dd>{score(before)}</dd></div>
        <div><dt>Guardian retest</dt><dd className={after && after.passed === after.total ? 'success' : ''}>{score(after)}</dd></div>
        <div><dt>Independent handoff</dt><dd>{report.linked ? 'Distinct agent runs' : 'Not established'}</dd></div>
        <div><dt>Passing rescans</dt><dd>{report.cleanRescans} / {Math.max(0, s.scans - 1)}</dd></div>
        <div><dt>Patch scope</dt><dd>{report.comparisonOnly ? 'Comparison operators only' : 'See patch'}</dd></div>
        <div><dt>Rejected safety probes</dt><dd>{s.rejectedSafetyProbes}</dd></div>
      </dl>
      <p>Local verification only. No SonarQube gate result is attached to this historical overnight shift; see the SonarQube Repair view for the separate Phase 2 Cloud repair. {!s.pilot && !s.rehearsal && !s.rejectedSafetyProbes && 'No deliberate safety probe is documented for this shift.'}</p>
    </article>
    <article className="panel">
      <h2><Database size={19} />Resilience</h2>
      <dl>
        <div><dt>Durable checkpoints</dt><dd>{number(report.checkpoints)}</dd></div>
        <div><dt>Heartbeat gaps</dt><dd>{s.heartbeatGaps}</dd></div>
        <div><dt>Longest interval</dt><dd>{seconds(s.longestHeartbeatMs)}</dd></div>
        <div><dt>Restarts / recoveries</dt><dd>{s.restarts} / {s.recoveries}</dd></div>
        <div><dt>Duplicate repair requests</dt><dd>{report.duplicateRequests} of {s.repairRequests}</dd></div>
        <div><dt>Unmonitored time</dt><dd>{seconds(s.unmonitoredMs)}</dd></div>
      </dl>
      <p>{s.pilot ? 'Pilot' : s.rehearsal ? 'Rehearsal' : 'Formal shift'}{!s.restarts && !s.heartbeatGaps ? ' ran without restarts or heartbeat gaps.' : '.'} These counts exclude the <a href="#recovery">final-engine recovery demo</a>.</p>
    </article>
    <Recovery />
  </section>
}
