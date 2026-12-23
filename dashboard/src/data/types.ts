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

export interface SonarAgentReceipt {
  run: string
  provider: string
  tool: string
  calls: number
}

export interface SonarCheckpoint {
  time: string
  id: string
  phase: string
  next: string[]
}

export interface SonarFinding {
  id: string
  rule: string
  severity: string
  path: string
  line: number
}

export interface SonarAnalysis {
  project: string
  id: string
  revision: string
  gate: string
}

export interface SonarVerification {
  passed: number
  total: number
  rejected: boolean
  patchArtifact: string
  tapArtifact: string
}

export interface SonarAttempt {
  id: string
  label: string
  state: string
  operation: 'rejected' | 'verified' | string
  startedAt: string
  endedAt: string
  wallMs: number
  analysis: SonarAnalysis
  sourceSha256: string
  finding: SonarFinding
  scout: SonarAgentReceipt
  tirion: RepairReceipt
  proposal: { deleteLine?: string; action?: string }
  proposalSource: string
  rejectionReason: string | null
  guardian: SonarAgentReceipt | null
  verification: SonarVerification | null
  workflow: string
  checkpoints: SonarCheckpoint[]
}

export interface SonarCleanEngineScan {
  id: string
  state: string
  operation: string
  startedAt: string
  endedAt: string
  wallMs: number
  project: string
  analysis: SonarAnalysis
  openIssues: number
  scout: SonarAgentReceipt
  workflow: string
  checkpoints: SonarCheckpoint[]
}

export interface CloudSnapshot {
  analysisId: string
  revision: string
  date: string
  gate: string
  openIssues: number
  findingStatus: string
  findingResolution?: string
  closeDate?: string
}

export interface Phase2Dashboard {
  schemaVersion: string
  generatedBy: string
  historicalOvernight: {
    kind: 'historical_overnight'
    note: string
    shiftId: string
    wallMs: number
    monitoredMs: number
    targetMs: number
    sixHourRequirementMet: boolean
    sevenHourTargetMet: boolean
    scans: number
    repairedCount: number
  }
  phase2CloudDemo: {
    kind: 'phase2_sonar_cloud_demo'
    note: string
    project: string
    finding: SonarFinding
    revisions: {
      baseline: string
      repairCommit: string
      mergeCommit: string
    }
    runtimeModel: {
      scout: string
      tirion: string
      guardian: string
    }
    cloudSnapshots: {
      preRepair: CloudSnapshot
      postMerge: CloudSnapshot
      verifiedAt: string
      source: string
    }
    github: {
      demoRepository: string
      pullRequest: string
      repairCommit: string
      mergeCommit: string
      prCiRun: string
      mainCiRun: string
    }
    summary: {
      demoAttempts: number
      rejectedAttempts: number
      verifiedAttempts: number
      successfulShiftId: string
      changedFiles: number
      deletedLines: number
      beforeTests: string
      guardianTests: string
      afterTests: string
    }
    attempts: SonarAttempt[]
    cleanEngineScan: SonarCleanEngineScan
    artifacts: Record<string, string>
  }
}
