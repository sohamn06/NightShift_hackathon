import type { Milestone, Phase2Dashboard, Repair, Report, RunEvent } from './types'

export const repository = 'https://github.com/sohamn06/NightShift_hackathon'
export const number = (value: number) => value.toLocaleString('en-US')
export const clock = (iso: string) => iso.slice(11, 19)
export const date = (iso: string) => new Date(iso).toLocaleDateString('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
})
export const seconds = (ms: number) => `${(ms / 1000).toFixed(3)} s`
export const duration = (ms: number) => [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
  .map(n => String(n).padStart(2, '0')).join(':')
export const precise = (ms: number) => `${duration(ms)}.${String(ms % 1000).padStart(3, '0')}`
export const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

export function url(report: Report, name: string) {
  return `/evidence/${encodeURIComponent(report.summary.id)}/${encodeURIComponent(name)}`
}

export function phase2Url(name: string) {
  return `/evidence/phase2/${encodeURIComponent(name)}`
}

export function safeExternalUrl(value: string) {
  return /^https:\/\/[^\s]+$/.test(value) ? value : undefined
}

export function sonarAnalysisUrl(project: string, analysisId?: string) {
  const base = `https://sonarcloud.io/project/activity?id=${encodeURIComponent(project)}`
  return analysisId ? `https://sonarcloud.io/dashboard?id=${encodeURIComponent(project)}` : base
}

export function sonarIssueUrl(project: string, issueId: string) {
  return `https://sonarcloud.io/project/issues?id=${encodeURIComponent(project)}&issues=${encodeURIComponent(issueId)}&open=${encodeURIComponent(issueId)}`
}

export function parseIndex(text: string): Report[] {
  const data = JSON.parse(text)
  if (!Array.isArray(data) || !data.every(r => r.summary?.id && Array.isArray(r.files) && Array.isArray(r.repairs))) {
    throw new Error('Invalid evidence index')
  }
  return data
}

export function parsePhase2(text: string): Phase2Dashboard {
  const data = JSON.parse(text) as Phase2Dashboard
  if (
    data?.schemaVersion !== '1.0' ||
    data.historicalOvernight?.kind !== 'historical_overnight' ||
    data.phase2CloudDemo?.kind !== 'phase2_sonar_cloud_demo' ||
    !Array.isArray(data.phase2CloudDemo.attempts) ||
    data.phase2CloudDemo.attempts.length === 0 ||
    !data.phase2CloudDemo.finding?.id
  ) {
    throw new Error('Invalid Phase 2 SonarQube evidence')
  }
  return data
}

export function parseEvents(text: string): RunEvent[] {
  return text.trimEnd().split('\n').map(line => JSON.parse(line))
}

export function describe({ comparison, test }: Repair) {
  if (!comparison) return test
  const { left, right, wasInclusive } = comparison
  const words = (key: string) => key.replace(/[A-Z]/g, c => ` ${c.toLowerCase()}`)
  const labels: Record<string, [string, string]> = {
    'now:cutoff': ['Pickup stayed open at the cutoff.', 'Pickup closed at the cutoff.'],
    'parcelGrams:availableGrams': ['Exact-fit parcels were rejected.', 'Exact-fit parcels were accepted.'],
    'attempts:maxAttempts': ['Retry blocked at the attempt limit.', 'Extra retry allowed at the limit.'],
  }
  return labels[`${left}:${right}`]?.[Number(wasInclusive)] ??
    `${capitalize(words(left))} ${wasInclusive ? 'included' : 'excluded'} the ${words(right)} boundary.`
}

export function patchExcerpt(text: string, name: string) {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith(` export function ${name}(`))
  const end = lines.findIndex((line, i) => i > start && line === ' }')
  return start >= 0 && end > start ? lines.slice(start, end + 1).join('\n') : text
}

export function milestoneLabel(item: Milestone) {
  switch (item.event) {
    case 'omega.checkpoint': return 'First durable checkpoint saved'
    case 'scout.scanned': return `Scout scan · ${item.passed} passed, ${item.failed} failed`
    case 'repair.requested': return 'Repair requested from Tirion'
    case 'repair.proposed': return 'Tirion proposed a patch'
    case 'guardian.verified': return `Guardian verified the patch · ${item.passed} tests passed`
    default: return capitalize(item.event.replace(/[._]/g, ' '))
  }
}
