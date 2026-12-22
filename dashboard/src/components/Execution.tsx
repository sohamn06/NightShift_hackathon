import { useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ListFilter, ScanSearch, Search, ShieldCheck, Wrench } from 'lucide-react'
import type { Report, RunEvent } from '../data/types'
import { capitalize, clock, date, milestoneLabel, number, parseEvents, url } from '../data/parser'
import { Drawer } from './Drawer'
import { Resource } from './Resource'
import './execution.css'

function Workflow({ report }: { report: Report }) {
  const [selected, setSelected] = useState('')
  const agents = [
    { name: 'Scout', icon: ScanSearch, role: 'Omega agent', task: 'Scan for failing regressions', status: `${report.summary.scans} scans`, prefix: 'scout.' },
    { name: 'Tirion', icon: Wrench, role: 'Repair worker', task: 'Propose scoped code changes', status: report.proposal?.status, prefix: 'repair.' },
    { name: 'Guardian', icon: ShieldCheck, role: 'Omega agent', task: 'Independently verify the patch', status: report.guardian?.split('.')[1], prefix: 'guardian.' },
  ]
  return <>
    <h2>Agent workflow</h2>
    <div className="panel workflow">{agents.map(({ name, icon: Icon, role, task, status, prefix }, i) =>
      <div key={name}>
        <h3><Icon size={19} />{name}<span>{role}</span></h3>
        <p>{task}</p>
        <button onClick={() => setSelected(prefix)} aria-label={`Inspect ${name} receipts`}>{status ? capitalize(status) : 'No receipt'}<ChevronRight size={15} /></button>
        {i < agents.length - 1 && <ArrowRight className="flow-arrow" size={20} />}
      </div>,
    )}</div>
    {selected && <Drawer title={`${agents.find(a => a.prefix === selected)?.name} · execution receipts`} close={() => setSelected('')}>
      <Resource src={url(report, 'events.jsonl')} parse={parseEvents}>{events => {
        const entries = events.filter(e => e.event.startsWith(selected) || (selected === 'scout.' && e.event === 'guardian.handoff'))
        const first = entries.find(e => e.event === 'scout.scanned')
        const visible = entries.filter(e => e.event !== 'scout.scanned' || e === first)
        return <>
          {first && <p>First scan and handoff shown. Inspect all {report.summary.scans} scan receipts in the event log.</p>}
          {visible.length ? visible.map(e => <div key={e.time}><h3>{e.event}</h3><pre>{JSON.stringify(e, null, 2)}</pre></div>) : 'No receipts available.'}
        </>
      }}</Resource>
    </Drawer>}
  </>
}

const pageSize = 10
function EventLog({ events }: { events: RunEvent[] }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(0)
  const types = useMemo(() => [...new Set(events.map(e => e.event))].sort(), [events])
  const rows = useMemo(() => events.map((e, i) => ({ e, line: i + 1, text: JSON.stringify(e).toLowerCase() })), [events])
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    return rows.filter(row => (!kind || row.e.event === kind) && row.text.includes(term))
  }, [kind, query, rows])
  const start = page * pageSize
  return <div className="log">
    <div className="filters">
      <label><Search size={16} /><input type="search" placeholder="Search event data…" aria-label="Search events" value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} /></label>
      <select aria-label="Filter event type" value={kind} onChange={e => { setKind(e.target.value); setPage(0) }}>
        <option value="">All event types</option>{types.map(type => <option key={type}>{type}</option>)}
      </select>
      <button onClick={() => { setQuery(''); setKind(''); setPage(0) }}>Reset</button>
    </div>
    <div className="pager">
      <span role="status">{matches.length ? `${start + 1}–${Math.min(start + pageSize, matches.length)} of ${number(matches.length)}` : 'No matching events'}</span>
      <button disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={15} />Previous</button>
      <button disabled={start + pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next<ChevronRight size={15} /></button>
    </div>
    {matches.slice(start, start + pageSize).map(({ e, line }) => <details key={line}>
      <summary><span>#{line}</span><time>{e.time}</time><code>{e.event}</code><span>{e.pid}</span><ChevronDown size={15} /></summary>
      <pre>{JSON.stringify(e, null, 2)}</pre>
    </details>)}
  </div>
}

export function Execution({ report }: { report: Report }) {
  const [expanded, setExpanded] = useState(false)
  return <section id="execution">
    <Workflow report={report} />
    <div className="heading"><h2>Execution timeline</h2><span>UTC · {number(report.eventCount)} events</span></div>
    <div className="panel">
      <ol className="timeline">{report.timeline.map(item => <li key={`${item.time}-${item.event}`}>
        <time title={item.time}>{date(item.time).split(',')[0]} · {clock(item.time)}</time>
        <span>{milestoneLabel(item)}{item.event === 'scout.scanned' && item === report.timeline.findLast(event => event.event === item.event) && ' (final)'}</span>
      </li>)}</ol>
      <p className="totals">{number(report.summary.heartbeats)} heartbeats · {number(report.checkpoints)} checkpoints · {number(report.cycles)} completed cycles</p>
      <button className="toggle-log" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><ListFilter size={17} />{expanded ? 'Hide' : 'Explore'} event log<ChevronDown size={16} /></button>
      {expanded && <Resource src={url(report, 'events.jsonl')} parse={parseEvents}>{events => <EventLog events={events} />}</Resource>}
    </div>
  </section>
}
