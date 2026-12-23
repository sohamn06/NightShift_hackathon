import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CloudCheck,
  Download,
  FileCode2,
  FileDiff,
  FileText,
  FolderGit2,
  GitPullRequest,
  Info,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import type { Phase2Dashboard, SonarAttempt } from '../data/types'
import {
  capitalize,
  clock,
  date,
  phase2Url,
  safeExternalUrl,
  seconds,
  sonarAnalysisUrl,
  sonarIssueUrl,
} from '../data/parser'
import { Diff, Drawer } from './Drawer'
import { Resource } from './Resource'
import './sonar.css'

const ARTIFACT_LABELS: Array<[string, string]> = [
  ['dashboard.json', 'Combined dashboard report (Phase 1 & 2)'],
  ['attempts.json', 'All three genuine attempts & clean engine scan'],
  ['candidate.patch', 'Verified single-line deletion diff'],
  ['guardian.tap', 'Independent Guardian verification output (5/5)'],
  ['before.tap', 'Baseline demo test results (5/5)'],
  ['before.lcov', 'Baseline demo coverage report'],
  ['after.tap', 'Post-repair demo test results (5/5)'],
  ['after.lcov', 'Post-repair demo coverage report'],
  ['manifest.json', 'Integrity manifest · SHA-256'],
]

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const safe = safeExternalUrl(href)
  if (!safe) return <span>{children}</span>
  return (
    <a href={safe} target="_blank" rel="noreferrer noopener">
      {children}
      <ArrowUpRight size={14} />
    </a>
  )
}

function Phase2Artifact({ name, children }: { name: string; children: (text: string) => React.ReactNode }) {
  return <Resource src={phase2Url(name)} parse={String}>{children}</Resource>
}

function AttemptDetail({ attempt }: { attempt: SonarAttempt }) {
  const rejected = attempt.operation === 'rejected'
  return (
    <>
      <span className={`state ${rejected ? 'info' : 'success'}`}>
        {rejected ? 'Blocked · Safety enforced' : 'Verified · Accepted'}
      </span>
      <p>
        Shift <code>{attempt.id}</code> · {date(attempt.startedAt)} · {clock(attempt.startedAt)} – {clock(attempt.endedAt)} UTC ({seconds(attempt.wallMs)})
      </p>
      {attempt.rejectionReason && (
        <>
          <h3>Why NightGuard rejected this proposal</h3>
          <p>{attempt.rejectionReason}</p>
        </>
      )}
      <h3>Model proposal ({attempt.proposalSource})</h3>
      <pre>{JSON.stringify(attempt.proposal, null, 2)}</pre>
      <h3>Omega Scout receipt</h3>
      <pre>{JSON.stringify(attempt.scout, null, 2)}</pre>
      <h3>Tirion repair receipt</h3>
      <pre>{JSON.stringify(attempt.tirion, null, 2)}</pre>
      <h3>Omega Guardian receipt</h3>
      {attempt.guardian ? (
        <>
          <pre>{JSON.stringify(attempt.guardian, null, 2)}</pre>
          {attempt.verification && (
            <p className="success">
              {attempt.verification.passed}/{attempt.verification.total} behavioral checks passed in an isolated workspace.
            </p>
          )}
        </>
      ) : (
        <p>Not executed. Scope validation rejected the proposal before Guardian verification.</p>
      )}
      <h3>Durable checkpoints ({attempt.checkpoints.length})</h3>
      <pre>{JSON.stringify(attempt.checkpoints, null, 2)}</pre>
    </>
  )
}

export function SonarReport({ data }: { data: Phase2Dashboard }) {
  const demo = data.phase2CloudDemo
  const { finding, revisions, cloudSnapshots, github, summary, attempts, cleanEngineScan, runtimeModel } = demo
  const verifiedAttempt = attempts.find(a => a.operation === 'verified')
  const [openAttempt, setOpenAttempt] = useState<SonarAttempt | null>(null)
  const [openStage, setOpenStage] = useState<{ title: string; content: React.ReactNode } | null>(null)
  const [openArtifact, setOpenArtifact] = useState<string>('')
  const availableArtifacts = new Set([...Object.values(demo.artifacts), 'manifest.json'])

  const metrics = [
    { icon: RefreshCw, title: 'Repair attempts', value: summary.demoAttempts, note: 'On live finding' },
    { icon: ShieldAlert, title: 'Safety rejections', value: summary.rejectedAttempts, note: 'Unsafe proposals blocked' },
    { icon: ShieldCheck, title: 'Verified repair', value: summary.verifiedAttempts, note: `${summary.changedFiles} file · ${summary.deletedLines} line deleted` },
    { icon: CircleCheck, title: 'Cloud finding', value: cloudSnapshots.postMerge.findingStatus, note: `Gate ${cloudSnapshots.postMerge.gate} · ${cloudSnapshots.postMerge.openIssues} open` },
  ]

  const stages = [
    {
      step: '1',
      name: 'SonarQube detection',
      role: 'Cloud baseline',
      icon: ScanSearch,
      task: `Flagged ${finding.rule} (${finding.severity}) on ${finding.path}:${finding.line}.`,
      actionLabel: `Gate ${cloudSnapshots.preRepair.gate}`,
      onInspect: () => setOpenStage({
        title: '1. SonarQube Cloud baseline detection',
        content: (
          <>
            <p>Defective baseline revision <code>{revisions.baseline}</code> emitted a real open finding before any repair ran.</p>
            <pre>{JSON.stringify({ finding, preRepair: cloudSnapshots.preRepair }, null, 2)}</pre>
            <ExternalLink href={sonarIssueUrl(demo.project, finding.id)}>Open finding in SonarQube Cloud</ExternalLink>
          </>
        ),
      }),
    },
    {
      step: '2',
      name: 'Omega Scout',
      role: runtimeModel.scout,
      icon: ScanSearch,
      task: 'Retrieved open issues, checked analysis pin, and selected the finding via read-only tool.',
      actionLabel: 'Inspect receipt',
      onInspect: () => setOpenStage({
        title: '2. Omega Scout execution receipt',
        content: (
          <>
            <p>All three attempts executed <code>scan_sonar_findings</code> once against analysis <code>{cloudSnapshots.preRepair.analysisId}</code>.</p>
            {attempts.map(a => (
              <div key={a.id}>
                <h4>{a.label} ({a.id.slice(0, 8)})</h4>
                <pre>{JSON.stringify(a.scout, null, 2)}</pre>
              </div>
            ))}
          </>
        ),
      }),
    },
    {
      step: '3',
      name: 'Tirion + Qwen',
      role: runtimeModel.tirion,
      icon: Wrench,
      task: 'Headless local model generated constrained repair proposals with zero edit tools.',
      actionLabel: 'Inspect proposals',
      onInspect: () => setOpenStage({
        title: '3. Tirion local repair proposals',
        content: (
          <>
            <p>Headless Tirion ran offline on <code>{runtimeModel.tirion}</code>. Two free-line outputs were blocked; the constrained retry returned <code>{`{"action":"delete"}`}</code>.</p>
            {attempts.map(a => (
              <div key={a.id}>
                <h4>{a.label} — {capitalize(a.operation)}</h4>
                <pre>{JSON.stringify({ tirion: a.tirion, proposal: a.proposal, rejectionReason: a.rejectionReason }, null, 2)}</pre>
              </div>
            ))}
          </>
        ),
      }),
    },
    {
      step: '4',
      name: 'Omega Guardian',
      role: runtimeModel.guardian,
      icon: ShieldCheck,
      task: 'Independently checked patch scope and ran 5 behavioral checks in an isolated workspace.',
      actionLabel: verifiedAttempt?.verification ? `${verifiedAttempt.verification.passed}/${verifiedAttempt.verification.total} passed` : 'Inspect receipt',
      onInspect: () => setOpenStage({
        title: '4. Independent Omega Guardian verification',
        content: verifiedAttempt ? (
          <>
            <p>Distinct agent run <code>{verifiedAttempt.guardian?.run}</code> (separate from Scout <code>{verifiedAttempt.scout.run}</code>) verified the exact single-line deletion.</p>
            <pre>{JSON.stringify({ guardian: verifiedAttempt.guardian, verification: verifiedAttempt.verification }, null, 2)}</pre>
            <Phase2Artifact name="guardian.tap">{text => <pre className="success">{text}</pre>}</Phase2Artifact>
          </>
        ) : <p>No Guardian execution recorded.</p>,
      }),
    },
    {
      step: '5',
      name: 'Reviewed GitHub PR',
      role: 'Pull request #1',
      icon: GitPullRequest,
      task: `Repair commit ${revisions.repairCommit.slice(0, 7)} passed PR CI and merged as ${revisions.mergeCommit.slice(0, 7)}.`,
      actionLabel: 'Open PR #1',
      href: github.pullRequest,
    },
    {
      step: '6',
      name: 'SonarQube reanalysis',
      role: `Gate ${cloudSnapshots.postMerge.gate}`,
      icon: CloudCheck,
      task: `Post-merge analysis closed ${finding.id} as ${cloudSnapshots.postMerge.findingStatus}/${cloudSnapshots.postMerge.findingResolution ?? 'FIXED'}.`,
      actionLabel: 'Inspect verdict',
      onInspect: () => setOpenStage({
        title: '6. Post-merge SonarQube Cloud reanalysis',
        content: (
          <>
            <p>After merging PR #1, GitHub Actions ran official SonarQube Cloud analysis on <code>main</code>.</p>
            <pre>{JSON.stringify(cloudSnapshots.postMerge, null, 2)}</pre>
            <ExternalLink href={sonarAnalysisUrl(demo.project, cloudSnapshots.postMerge.analysisId)}>View SonarQube Cloud project</ExternalLink>
          </>
        ),
      }),
    },
  ]

  return (
    <>
      <section id="overview">
        <div className="heading">
          <div className="title">
            <h1>SonarQube repair report</h1>
            <span className="state success">
              {cloudSnapshots.postMerge.findingStatus} · {cloudSnapshots.postMerge.findingResolution ?? 'FIXED'}
            </span>
          </div>
          <a className="primary" download href={phase2Url('dashboard.json')}>
            <Download size={16} />Download report JSON
          </a>
        </div>
        <div className="meta">
          <span><CalendarDays />{date(attempts[0].startedAt)}</span>
          <span><FolderGit2 />Demo subject <code>{demo.project}</code></span>
          <span><FileCode2 /><code>{finding.path}:{finding.line}</code> · <code>{finding.rule}</code></span>
        </div>
        <p className="brief">
          NightGuard detected genuine SonarQube finding <code>{finding.id}</code>, blocked {summary.rejectedAttempts} unsafe local proposals before execution, verified 1 constrained repair with Omega Guardian, and closed the issue in SonarQube Cloud after reviewed PR #1 merged.
        </p>
        <div className="metrics">
          {metrics.map(({ icon: Icon, title, value, note }) => (
            <div className="panel" key={title}>
              <div>{title}<Icon size={18} /></div>
              <strong>{value}</strong>
              <span>{note}</span>
            </div>
          ))}
        </div>
        <details className="attention">
          <summary>
            <Info size={19} />
            <strong>Scope note</strong>
            <span>Bounded one-shot Cloud repair demonstration — separate from the 6-hour+ historical overnight shift.</span>
            <ChevronDown size={17} />
          </summary>
          <div>
            <p>{demo.note}</p>
            <p>
              The separate historical overnight shift (<code>{data.historicalOvernight.shiftId.slice(0, 8)}</code>) satisfied the 6-hour requirement with {data.historicalOvernight.scans} scans and {data.historicalOvernight.repairedCount} local repairs; switch to <strong>Overnight Shift</strong> to inspect it.
            </p>
          </div>
        </details>
      </section>

      <section id="finding">
        <div className="heading">
          <h2>Finding and verified repair</h2>
          <button onClick={() => setOpenArtifact('candidate.patch')}>
            <FileDiff size={16} />Inspect patch
          </button>
        </div>
        <div className="panel table-wrap">
          <table aria-label="SonarQube finding and repair summary">
            <thead>
              <tr>
                <th>Finding ID</th>
                <th>Rule &amp; location</th>
                <th>Commit progression</th>
                <th>Behavioral tests</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr onClick={() => setOpenArtifact('candidate.patch')}>
                <th scope="row"><code>{finding.id}</code></th>
                <td>
                  <span className="file"><FileCode2 size={15} /><code>{finding.rule}</code> · <code>{finding.path}:{finding.line}</code></span>
                </td>
                <td>
                  <code>{revisions.baseline.slice(0, 7)}</code> → <code>{revisions.repairCommit.slice(0, 7)}</code> → <code>{revisions.mergeCommit.slice(0, 7)}</code>
                </td>
                <td>{summary.beforeTests} before · {summary.guardianTests} Guardian · {summary.afterTests} after</td>
                <td><span className="success"><CircleCheck size={15} />Verified</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="sonar-diff">
          <div className="diff-head">
            <span><strong>Verified diff</strong> · <code>{finding.path}</code> ({summary.changedFiles} file changed, {summary.deletedLines} line deleted)</span>
            <a download href={phase2Url('candidate.patch')}><Download size={14} />candidate.patch</a>
          </div>
          <Phase2Artifact name="candidate.patch">{text => <Diff text={text} />}</Phase2Artifact>
        </div>
      </section>

      <section id="workflow">
        <div className="heading" style={{ flexWrap: 'wrap' }}>
          <h2>Agent workflow</h2>
          <span>Local runtime: <code>{runtimeModel.tirion}</code></span>
        </div>
        <div className="panel flow-6">
          {stages.map(stage => {
            const Icon = stage.icon
            return (
              <div key={stage.name}>
                <h3><Icon size={17} />{stage.step}. {stage.name}<span>{stage.role}</span></h3>
                <p>{stage.task}</p>
                {stage.href ? (
                  <ExternalLink href={stage.href}>{stage.actionLabel}</ExternalLink>
                ) : (
                  <button onClick={stage.onInspect} aria-label={`Inspect ${stage.name}`}>
                    {stage.actionLabel}<ChevronRight size={15} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section id="history">
        <div className="heading" style={{ flexWrap: 'wrap' }}>
          <h2>Repair history</h2>
          <span>{summary.demoAttempts} genuine attempts · all preserved</span>
        </div>
        <div className="panel table-wrap">
          <table aria-label="Autonomous repair attempt history">
            <thead>
              <tr>
                <th>Attempt</th>
                <th>Shift ID</th>
                <th>Proposal outcome</th>
                <th>Safety enforcement / reason</th>
                <th>Guardian</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {attempts.map((attempt, i) => {
                const rejected = attempt.operation === 'rejected'
                return (
                  <tr key={attempt.id} onClick={() => setOpenAttempt(attempt)}>
                    <th scope="row" className="nowrap">
                      <button onClick={() => setOpenAttempt(attempt)}>Attempt {i + 1}</button>
                    </th>
                    <td className="nowrap"><code>{attempt.id.slice(0, 8)}</code></td>
                    <td>
                      {rejected ? (
                        <span className="state info">Blocked · Safety enforced</span>
                      ) : (
                        <span className="state success">Verified</span>
                      )}
                    </td>
                    <td>
                      {attempt.rejectionReason
                        ? attempt.rejectionReason
                        : 'Constrained {"action":"delete"} matched pinned source line 2.'}
                    </td>
                    <td>
                      {attempt.guardian
                        ? <span className="success"><CircleCheck size={15} />{attempt.verification?.passed}/{attempt.verification?.total}</span>
                        : 'Skipped (blocked)'}
                    </td>
                    <td>
                      <button aria-label={`Inspect attempt ${i + 1}`} onClick={() => setOpenAttempt(attempt)}>
                        Details<ChevronRight size={15} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="quality" aria-label="Quality gates and clean engine scan">
        <div className="sonar-grid">
          <article className="panel sonar-card">
            <h2><CloudCheck size={20} />Official Cloud &amp; CI quality gates</h2>
            <dl>
              <div>
                <dt>Defective baseline (<code>{revisions.baseline.slice(0, 7)}</code>)</dt>
                <dd><span className="state error">{cloudSnapshots.preRepair.gate}</span></dd>
              </div>
              <div>
                <dt>Repair pull request (#1 · <code>{revisions.repairCommit.slice(0, 7)}</code>)</dt>
                <dd><span className="state success">PASSED</span></dd>
              </div>
              <div>
                <dt>Post-merge <code>main</code> (<code>{revisions.mergeCommit.slice(0, 7)}</code>)</dt>
                <dd><span className="state success">{cloudSnapshots.postMerge.gate}</span></dd>
              </div>
              <div>
                <dt>Finding <code>{finding.id}</code></dt>
                <dd className="success">{cloudSnapshots.postMerge.findingStatus} / {cloudSnapshots.postMerge.findingResolution ?? 'FIXED'}</dd>
              </div>
              <div>
                <dt>Open issues after merge</dt>
                <dd>{cloudSnapshots.postMerge.openIssues}</dd>
              </div>
            </dl>
            <p>Verified against live read-only SonarQube Cloud API ({date(cloudSnapshots.verifiedAt)}). Baseline analysis <code>{cloudSnapshots.preRepair.analysisId.slice(0, 8)}</code> → post-merge analysis <code>{cloudSnapshots.postMerge.analysisId.slice(0, 8)}</code>.</p>
            <div className="ext-links">
              <ExternalLink href={github.pullRequest}>GitHub PR #1</ExternalLink>
              <ExternalLink href={github.prCiRun}>PR CI run</ExternalLink>
              <ExternalLink href={github.mainCiRun}>Main CI run</ExternalLink>
              <ExternalLink href={sonarAnalysisUrl(demo.project, cloudSnapshots.postMerge.analysisId)}>SonarQube Cloud</ExternalLink>
              <ExternalLink href={sonarIssueUrl(demo.project, finding.id)}>Finding record</ExternalLink>
            </div>
          </article>

          <article className="panel sonar-card">
            <h2><ShieldCheck size={20} />NightGuard engine clean scan</h2>
            <dl>
              <div>
                <dt>Project</dt>
                <dd><code>{cleanEngineScan.project}</code></dd>
              </div>
              <div>
                <dt>Analysis ID</dt>
                <dd><code>{cleanEngineScan.analysis.id.slice(0, 8)}…</code></dd>
              </div>
              <div>
                <dt>Scanned revision</dt>
                <dd><code>{cleanEngineScan.analysis.revision.slice(0, 7)}</code></dd>
              </div>
              <div>
                <dt>Quality gate</dt>
                <dd><span className="state success">{cleanEngineScan.analysis.gate}</span></dd>
              </div>
              <div>
                <dt>Open issues / operation</dt>
                <dd>{cleanEngineScan.openIssues} / {cleanEngineScan.operation}</dd>
              </div>
              <div>
                <dt>Scout receipt</dt>
                <dd><code>{cleanEngineScan.scout.run.slice(0, 12)}…</code></dd>
              </div>
            </dl>
            <p>Distinct from the three controlled demo repair attempts above. Confirms NightGuard&apos;s own engine repository scanned clean with zero issues and triggered no repair.</p>
            <div className="ext-links">
              <ExternalLink href={sonarAnalysisUrl(cleanEngineScan.project, cleanEngineScan.analysis.id)}>NightGuard SonarQube</ExternalLink>
              <ExternalLink href={github.demoRepository}>Demo repository</ExternalLink>
            </div>
          </article>
        </div>
      </section>

      <section id="evidence">
        <h2>Evidence and downloads</h2>
        <div className="panel files">
          {ARTIFACT_LABELS.filter(([name]) => availableArtifacts.has(name)).map(([name, label]) => (
            <div key={name}>
              <div><FileText size={16} /><code>{name}</code></div>
              <span>{label}</span>
              <div>
                <button onClick={() => setOpenArtifact(name)} aria-label={`Inspect ${name}`}>Inspect</button>
                <a download href={phase2Url(name)} aria-label={`Download ${name}`}><Download size={16} />Download</a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {openAttempt && (
        <Drawer title={`Attempt · ${openAttempt.id.slice(0, 8)}`} close={() => setOpenAttempt(null)}>
          <AttemptDetail attempt={openAttempt} />
        </Drawer>
      )}
      {openStage && (
        <Drawer title={openStage.title} close={() => setOpenStage(null)}>
          {openStage.content}
        </Drawer>
      )}
      {openArtifact && (
        <Drawer title={openArtifact} close={() => setOpenArtifact('')}>
          <a download href={phase2Url(openArtifact)}><Download size={15} />{openArtifact}</a>
          <Phase2Artifact name={openArtifact}>
            {text => (openArtifact.endsWith('.patch') ? <Diff text={text} /> : <pre>{text}</pre>)}
          </Phase2Artifact>
        </Drawer>
      )}
    </>
  )
}
