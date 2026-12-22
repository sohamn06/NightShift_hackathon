import { CalendarDays, ChevronDown, CircleCheck, Clock3, Download, FolderGit2, RefreshCw, ShieldCheck, Timer, TriangleAlert } from 'lucide-react'
import { capitalize, clock, date, duration, number, precise, seconds, url } from '../data/parser'
import type { Report } from '../data/types'

const requirement = 6 * 3600000

function Attention({ report }: { report: Report }) {
  const { summary: s, warnings } = report
  const pending = s.findings.length - s.verifiedLocally
  const margin = s.monitoredMs - requirement
  const needsReview = s.failedCycles > 0 || s.rejectedSafetyProbes > 0 || pending > 0 || s.next.length > 0 || s.operation !== 'verified'
  return <details className="attention" open={needsReview}>
    <summary>
      <TriangleAlert size={19} /><strong>Attention required</strong>
      <span>Monitoring {margin >= 0 ? 'met' : 'missed'} the 6-hour requirement{s.durationMet ? ' and met' : ' but fell '}
        {!s.durationMet && <b>{seconds(s.targetMs - s.monitoredMs)} short of</b>} the {s.targetMs / 3600000}-hour target.</span>
      <ChevronDown size={17} />
    </summary>
    <div>
      <p>{precise(s.monitoredMs)} monitored, {precise(s.wallMs)} elapsed. Monitoring includes scheduled waits but excludes {seconds(s.unmonitoredMs)} without heartbeat coverage.</p>
      <p>Verification is local only. No publication or hosted quality verdict is recorded.</p>
      {warnings.map(w => <p key={w}>{w}</p>)}
    </div>
    {needsReview &&
      <p className="failure">Operation: {s.operation} · {s.failedCycles} failed cycles · {s.rejectedSafetyProbes} rejected safety probes · {pending} unverified. {s.next.join(' · ')}</p>}
  </details>
}

export function Overview({ report }: { report: Report }) {
  const { summary: s, after, before } = report
  const target = [...new Set(report.repairs.flatMap(r => r.file ? [r.file] : []))].join(', ')
  const metrics = [
    { icon: Timer, title: 'Monitored time', value: duration(s.monitoredMs), note: `${duration(s.wallMs)} wall clock` },
    { icon: RefreshCw, title: 'Scan cycles', value: number(report.cycles), note: `${s.failedCycles} failed cycles` },
    { icon: ShieldCheck, title: 'Verified repairs', value: s.verifiedLocally, note: `${s.findings.length} defects found` },
    { icon: CircleCheck, title: 'Regression tests', value: after ? <>{after.passed}<small> / {after.total}</small></> : '—', note: after ? 'Passed in Guardian' : 'Result unavailable' },
  ]
  return <section id="overview">
    <div className="heading">
      <div className="title"><h1>Overnight report</h1>
        <span className={`state ${s.state === 'completed' ? 'success' : 'warning'}`}>{capitalize(s.state)}</span>
      </div>
      {report.files.includes('morning.md') && <a className="primary" download href={url(report, 'morning.md')}><Download size={16} />Download report</a>}
    </div>
    <div className="meta">
      <span><CalendarDays />{date(s.started)}{date(s.started) !== date(s.ended) && ` – ${date(s.ended)}`}</span>
      <span title={`${s.started} – ${s.ended}`}><Clock3 />{clock(s.started)} – {clock(s.ended)} UTC</span>
      {target && <span><FolderGit2 />Parcel dispatch demo <code>{target}</code></span>}
    </div>
    <p className="brief">Scout found {s.findings.length} defects. {report.linked ? `Guardian verified ${s.verifiedLocally} repairs locally.` : 'Independent verification unavailable.'} {before && after && `Regression results: ${before.passed}/${before.total} passed before, ${after.passed}/${after.total} after.`}</p>
    <div className="metrics">{metrics.map(({ icon: Icon, title, value, note }) =>
      <div className="panel" key={title}>
        <div>{title}<Icon size={18} /></div>
        <strong>{value}</strong><span>{note}</span>
      </div>,
    )}</div>
    <Attention report={report} />
  </section>
}
