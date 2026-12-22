import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Download, X } from 'lucide-react'
import type { Report } from '../data/types'
import { url } from '../data/parser'
import { Resource } from './Resource'
import './drawer.css'

export function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} aria-labelledby="drawer-title" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="sheet">
      <div className="heading"><h2 id="drawer-title">{title}</h2><button onClick={close} aria-label="Close details"><X size={20} /></button></div>
      <div className="drawer-body">{children}</div>
    </div>
  </dialog>
}

export function Artifact({ report, name, children }: { report: Report; name: string; children: (text: string) => ReactNode }) {
  if (!report.files.includes(name)) return <p>{name} unavailable for this run.</p>
  return <Resource src={url(report, name)} parse={String}>{children}</Resource>
}

export function DownloadLink({ report, name }: { report: Report; name: string }) {
  if (!report.files.includes(name)) return <span>{name} unavailable</span>
  return <a download href={url(report, name)}><Download size={15} />{name}</a>
}

export function Diff({ text }: { text: string }) {
  return <pre className="diff" aria-label="Unified diff: minus original, plus corrected"><code>{text.trimEnd().split('\n').map((line, i) => {
    const style = line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''
    return <span className={style} key={i}>{line || ' '}</span>
  })}</code></pre>
}
