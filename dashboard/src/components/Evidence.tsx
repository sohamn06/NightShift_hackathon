import { useState } from 'react'
import { Download, FileText } from 'lucide-react'
import type { Report } from '../data/types'
import { url } from '../data/parser'
import { Artifact, Diff, DownloadLink, Drawer } from './Drawer'

// The export uses only headings, paragraphs, bullet lists and relative artifact links.
// Never insert HTML or resolve a link outside the validated manifest.
function Markdown({ report, text }: { report: Report; text: string }) {
  const [limit, setLimit] = useState(100)
  const lines = text.trimEnd().split('\n')
  return <article className="markdown">
    {lines.slice(0, limit).map((line, i) => {
      if (line.startsWith('#')) return <h3 key={i}>{line.replace(/^#+ /, '')}</h3>
      if (!line.startsWith('- ')) return line && <p key={i}>{line}</p>
      const match = line.match(/\[([^\]]+)\]\(([^)]+)\)/)
      return <div key={i}>• {match && report.files.includes(match[2]) ? <>
        {line.slice(2, match.index)}<a download href={url(report, match[2])}>{match[1]}</a>{line.slice(match.index! + match[0].length)}
      </> : line.slice(2)}</div>
    })}
    {lines.length > limit && <button onClick={() => setLimit(limit + 250)}>Show more ({lines.length - limit} lines remaining)</button>}
  </article>
}

export function Evidence({ report }: { report: Report }) {
  const [open, setOpen] = useState('')
  const [index, select] = useState(0)
  const scans = report.files.filter(n => /^scan-\d+\.tap$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const files = [
    ['morning.md', 'Morning report'], ['morning.json', 'Machine-readable report'],
    ['events.jsonl', 'Execution event log'], ['candidate.patch', 'Proposed code changes'],
    ['guardian.tap', 'Guardian test output'], [scans[index], 'Individual scan output'],
    ['manifest.json', 'Integrity manifest · SHA-256'],
  ]
  return <section id="evidence">
    <h2>Evidence and downloads</h2>
    <div className="panel files">{files.map(([name, label]) => <div key={label}>
      <div><FileText size={16} />{name && name === scans[index] ?
        <select aria-label="Select scan output" value={index} onChange={e => select(Number(e.target.value))}>
          {scans.map((scan, i) => <option key={scan} value={i}>{scan}</option>)}
        </select> : <code>{name || 'Scan outputs'}</code>}</div>
      <span>{label}</span>
      {report.files.includes(name) ? <div>
        {name === 'events.jsonl' || name === 'morning.json' ? null : <button onClick={() => setOpen(name)} aria-label={`Inspect ${name}`}>Inspect</button>}
        <a download href={url(report, name)} aria-label={`Download ${name}`}><Download size={16} />Download</a>
      </div> : <span>Unavailable</span>}
    </div>)}</div>
    {open && <Drawer title={open} close={() => setOpen('')}>
      <DownloadLink name={open} report={report} />
      <Artifact name={open} report={report}>{text => {
        if (open === 'morning.md') return <Markdown report={report} text={text} />
        if (open === 'candidate.patch') return <Diff text={text} />
        return <pre>{text}</pre>
      }}</Artifact>
    </Drawer>}
  </section>
}
