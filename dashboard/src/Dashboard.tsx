import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, Layers } from 'lucide-react'
import { parseIndex, repository } from './data/parser'
import type { Report } from './data/types'
import { Resource } from './components/Resource'
import { Overview } from './components/Overview'
import { Repairs } from './components/Repairs'
import { Execution } from './components/Execution'
import { Verification } from './components/Verification'
import { Evidence } from './components/Evidence'

const sections = ['Overview', 'Repairs', 'Execution', 'Verification', 'Evidence']

function Navigation() {
  const [active, setActive] = useState('Overview')
  useEffect(() => {
    const header = document.querySelector('header')!
    const update = () => {
      const end = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const visible = sections.findLast(name => document.getElementById(name.toLowerCase())!.getBoundingClientRect().top <= header.offsetHeight + 48)
      setActive(end ? 'Evidence' : visible ?? 'Overview')
    }
    document.getElementById(location.hash.slice(1))?.scrollIntoView()
    update()
    window.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('hashchange', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('hashchange', update)
    }
  }, [])
  return <nav aria-label="Report sections">{sections.map(name =>
    <a key={name} aria-current={active === name ? 'location' : undefined} href={`#${name.toLowerCase()}`}>{name}</a>,
  )}</nav>
}

function Dashboard({ reports }: { reports: Report[] }) {
  const [index, select] = useState(0)
  const report = reports[index]
  if (!report) return <p className="notice">No approved reports are available.</p>
  return <>
    <a className="skip" href="#overview">Skip to report</a>
    <header><div className="wrap bar">
      <a className="brand" href="#overview"><img src="/shield.svg" alt="" width="28" height="28" />NightGuard</a>
      <Navigation />
      <label className="run-select"><Layers size={15} />
        <select value={index} aria-label="Select report run" title={report.summary.id} onChange={e => select(Number(e.target.value))}>
          {reports.map(({ summary }, i) => <option key={summary.id} value={i}>Run {summary.id.slice(0, 8)}</option>)}
        </select><ChevronDown size={14} />
      </label>
      <a className="source" href={repository}>GitHub <ArrowUpRight size={15} /></a>
    </div></header>
    <main key={report.summary.id} className="wrap">
      <Overview report={report} />
      <Repairs report={report} />
      <Execution report={report} />
      <Verification report={report} />
      <Evidence report={report} />
    </main>
    <footer className="wrap"><strong>NightGuard</strong><span>Built with Omega, Tirion and SonarQube</span>
      <a href={repository}>GitHub source</a><a href={`${repository}/blob/main/LICENSE`}>MIT License</a>
    </footer>
  </>
}

export default function App() {
  return <Resource src="/evidence/index.json" parse={parseIndex}>{reports => <Dashboard reports={reports} />}</Resource>
}
