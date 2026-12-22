export interface ShiftSummary {
  id: string
  state: string
  revision: string
  started: string
  deadline: string
  lastHeartbeat: string
  ended: string
  scans: number
  findings: string[]
  operation: string
  verifiedLocally: number
  next: string[]
  pilot: boolean
  rehearsal: boolean
  restarts: number
  wallMs: number
  monitoredMs: number
  unmonitoredMs: number
  heartbeatGaps: number
  longestHeartbeatMs: number
  targetMs: number
  durationMet: boolean
  heartbeats: number
  recoveries: number
  repairRequests: number
  failedCycles: number
  rejectedSafetyProbes: number
  guardianRuns: number
}

interface AgentReceipt {
  run: string
  provider: string
  tool: string
  calls: number
  usage: { inputTokens: number; outputTokens: number; totalTokens: number }
}

interface RepairReceipt {
  provider: string
  effective: string
  steps: number
  status: string
}

export interface RunEvent {
  time: string
  event: string
  pid: 'worker' | 'supervisor'
  shift: string
  receipt?: AgentReceipt | RepairReceipt
  scoutRun?: string
  artifact?: string
  passed?: number
  failures?: string[]
  operation?: string
  checkpoint?: string
  exit?: number
}

export interface MorningReport {
  summary: ShiftSummary
  events: RunEvent[]
  artifacts: string[]
}

export interface Repair {
  name: string
  test: string
  file?: string
  comparison?: { left: string; right: string; wasInclusive: boolean }
  verified: boolean
}

export interface Milestone {
  time: string
  event: string
  passed?: number
  failed?: number
}

export interface Counts { passed: number; total: number }

export interface Report {
  summary: ShiftSummary
  files: string[]
  eventCount: number
  cycles: number
  checkpoints: number
  before?: Counts
  after?: Counts
  baseline?: string
  proposal?: RepairReceipt
  guardian?: string
  linked: boolean
  repairs: Repair[]
  warnings: string[]
  timeline: Milestone[]
  comparisonOnly: boolean
  cleanRescans: number
  duplicateRequests: number
}
