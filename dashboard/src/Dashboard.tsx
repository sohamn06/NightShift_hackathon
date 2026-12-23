import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, Layers, Moon, Sun } from 'lucide-react'
import { parseIndex, parsePhase2, repository } from './data/parser'
import type { Report } from './data/types'
import { Resource } from './components/Resource'
import { Overview } from './components/Overview'
import { Repairs } from './components/Repairs'
import { Execution } from './components/Execution'
import { Verification } from './components/Verification'
import { Evidence } from './components/Evidence'
import { SonarReport } from './components/SonarReport'
import './components/sonar.css'

type View = 'overnight' | 'sonar'
type Theme = 'light' | 'dark'

const THEME_KEY = 'nightguard-theme'

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // ignore storage errors
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

const sectionsByView: Record<View, string[]> = {
  overnight: ['Overview', 'Repairs', 'Execution', 'Verification', 'Evidence'],
  sonar: ['Overview', 'Finding', 'Workflow', 'Quality', 'Evidence'],
}

function initialView(): View {
  return new URLSearchParams(location.search).get('view') === 'sonar' ? 'sonar' : 'overnight'
}

function Navigation({ view }: { view: View }) {
  const sections = sectionsByView[view]
  const [active, setActive] = useState('Overview')
  useEffect(() => {
    const header = document.querySelector('header')!
    const update = () => {
      const end = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const visible = sections.findLast(name => {
        const el = document.getElementById(name.toLowerCase())
        return el ? el.getBoundingClientRect().top <= header.offsetHeight + 48 : false
      })
      setActive(end ? sections.at(-1)! : visible ?? 'Overview')
    }
    const target = document.getElementById(location.hash.slice(1))
    if (target) target.scrollIntoView()
    update()
    window.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('hashchange', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('hashchange', update)
    }
  }, [sections])
  return <nav aria-label="Report sections">{sections.map(name =>
    <a key={name} aria-current={active === name ? 'location' : undefined} href={`#${name.toLowerCase()}`}>{name}</a>,
  )}</nav>
}

function Dashboard({ reports }: { reports: Report[] }) {
  const [view, setView] = useState<View>(initialView)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [index, select] = useState(0)
  const report = reports[index]

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      try {
        if (localStorage.getItem(THEME_KEY)) return
      } catch {
        // ignore storage errors
      }
      setTheme(event.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // ignore storage errors
    }
  }

  const switchView = (next: View) => {
    setView(next)
    const params = new URLSearchParams(location.search)
    if (next === 'sonar') params.set('view', 'sonar')
    else params.delete('view')
    const query = params.toString()
    history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}#overview`)
    window.scrollTo({ top: 0 })
  }

  return <>
    <a className="skip" href="#overview">Skip to report</a>
    <header><div className="wrap bar">
      <a className="brand" href="#overview"><img src="/shield.svg" alt="" width="28" height="28" />NightGuard</a>
      <Navigation view={view} />
      <div className="header-actions">
        {view === 'overnight' && report && (
          <label className="run-select"><Layers size={15} />
            <select value={index} aria-label="Select report run" title={report.summary.id} onChange={e => select(Number(e.target.value))}>
              {reports.map(({ summary }, i) => <option key={summary.id} value={i}>Run {summary.id.slice(0, 8)}</option>)}
            </select><ChevronDown size={14} />
          </label>
        )}
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-pressed={theme === 'dark'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <a className="source" href={repository}>GitHub <ArrowUpRight size={15} /></a>
      </div>
    </div></header>
    <main className="wrap">
      <div className="view-bar">
        <div className="view-switch" role="group" aria-label="Select NightGuard report">
          <button type="button" aria-pressed={view === 'overnight'} onClick={() => switchView('overnight')}>
            Overnight Shift
          </button>
          <button type="button" aria-pressed={view === 'sonar'} onClick={() => switchView('sonar')}>
            SonarQube Repair
          </button>
        </div>
        <span className="view-hint">
          {view === 'overnight'
            ? 'Historical 7-hour target overnight shift · local fixture'
            : 'Phase 2 bounded SonarQube Cloud repair · live demo repo'}
        </span>
      </div>
      {view === 'overnight' ? (
        report ? (
          <div key={report.summary.id}>
            <Overview report={report} />
            <Repairs report={report} />
            <Execution report={report} />
            <Verification report={report} />
            <Evidence report={report} />
          </div>
        ) : <p className="notice">No approved reports are available.</p>
      ) : (
        <Resource src="/evidence/phase2/dashboard.json" parse={parsePhase2}>
          {data => <SonarReport data={data} />}
        </Resource>
      )}
    </main>
    <footer className="wrap"><strong>NightGuard</strong><span>Built with Omega, Tirion and SonarQube</span>
      <a href={repository}>GitHub source</a><a href={`${repository}/blob/main/LICENSE`}>MIT License</a>
    </footer>
  </>
}

export default function App() {
  return <Resource src="/evidence/index.json" parse={parseIndex}>{reports => <Dashboard reports={reports} />}</Resource>
}
