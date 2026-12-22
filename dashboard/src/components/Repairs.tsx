import { useState } from 'react'
import { Check, ChevronRight, CircleCheck, FileDiff, FileCode2 } from 'lucide-react'
import type { Repair, Report } from '../data/types'
import { describe, patchExcerpt } from '../data/parser'
import { Artifact, Diff, DownloadLink, Drawer } from './Drawer'

function RepairDetail({ repair, report }: { repair: Repair; report: Report }) {
  const { proposal, baseline } = report
  return <>
    <p>{describe(repair)}</p>
    {repair.comparison && <p>The original comparison returned <code>{String(repair.comparison.wasInclusive)}</code> when <code>{repair.comparison.left}</code> equaled <code>{repair.comparison.right}</code>. The patch changes the equality case only.</p>}
    <h3>{repair.file ?? 'Patch'} · original (−) and corrected (+)</h3>
    <Artifact report={report} name="candidate.patch">{text => <Diff text={patchExcerpt(text, repair.name)} />}</Artifact>
    <DownloadLink report={report} name="candidate.patch" />
    <h3>Regression evidence</h3>
    <p>{repair.verified ? 'Guardian verified this repair locally.' : 'Local verification not established.'}</p>
    {[baseline, 'guardian.tap'].map((name, i) => name && <div key={name}>
      <h4>{i ? 'Guardian · after' : 'Scout · before'}</h4>
      <Artifact report={report} name={name}>{text => {
        const lines = text.split('\n').filter(line => /^(not )?ok /.test(line) && line.endsWith(` - ${repair.test}`))
        return lines.length ? <pre className={lines[0].startsWith('not') ? 'failure' : 'success'}>{lines.join('\n')}</pre> : <p>Test result unavailable.</p>
      }}</Artifact>
      <DownloadLink report={report} name={name} />
    </div>)}
    <h3>Repair receipt</h3>
    <p>{proposal ? <>Tirion · {proposal.provider} · <code>{proposal.effective}</code> · {proposal.status}</> : 'No proposal receipt recorded.'}</p>
    <DownloadLink report={report} name="events.jsonl" />
  </>
}

export function Repairs({ report }: { report: Report }) {
  const [open, setOpen] = useState<Repair | 'patch' | null>(null)
  return <section id="repairs">
    <div className="heading"><h2>Defects and repairs</h2>
      {report.files.includes('candidate.patch') && <button onClick={() => setOpen('patch')}><FileDiff size={16} />View patch</button>}
    </div>
    {report.repairs.length ? <div className="panel table-wrap">
      <table aria-label="Defects and repairs">
        <thead><tr><th>Function</th><th>File</th><th>Defect</th><th>Repair</th><th>Verification</th><th aria-label="Actions" /></tr></thead>
        <tbody>{report.repairs.map(r => <tr key={r.test} onClick={() => setOpen(r)}>
          <th scope="row"><button onClick={() => setOpen(r)}><code>{r.name}()</code></button></th>
          <td><span className="file"><FileCode2 size={15} /><code>{r.file ?? 'Unavailable'}</code></span></td>
          <td>{describe(r)}</td>
          <td>{r.verified ? <span className="success"><Check size={16} />Repaired</span> : r.file ? 'Proposed' : 'Unavailable'}</td>
          <td>{r.verified ? <span className="success"><CircleCheck size={15} />Verified</span> : 'Not verified'}</td>
          <td><button aria-label={`View details for ${r.name}`} onClick={() => setOpen(r)}>View details<ChevronRight size={15} /></button></td>
        </tr>)}</tbody>
      </table>
    </div> : <p>No defects recorded.</p>}
    {open && <Drawer title={open === 'patch' ? 'candidate.patch' : `${open.name}()`} close={() => setOpen(null)}>
      {open === 'patch' ? <><Artifact report={report} name="candidate.patch">{text => <Diff text={text} />}</Artifact>
        <DownloadLink report={report} name="candidate.patch" /></> : <RepairDetail report={report} repair={open} />}
    </Drawer>}
  </section>
}
