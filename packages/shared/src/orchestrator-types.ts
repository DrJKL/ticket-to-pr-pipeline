// Pipeline lifecycle states (orchestrator's internal states, not ticket states)
export type PipelineState =
  | 'QUEUED'
  | 'INTAKE'
  | 'RESEARCH'
  | 'PLANNING'
  | 'AWAITING_APPROVAL'
  | 'IMPLEMENTATION'
  | 'QA'
  | 'REVIEW'
  | 'PR_CREATION'
  | 'MAINTENANCE'
  | 'DONE'
  | 'ESCALATED'
  | 'FAILED'

// Review lifecycle states
export type ReviewState =
  | 'SETTLE_WAIT'
  | 'REVIEWING'
  | 'FINDINGS_READY'
  | 'AWAITING_SELECTION'
  | 'POSTING_REVIEW'
  | 'DONE'
  | 'RE_REVIEW_WAIT'
  | 'RESOLVING_COMMENTS'
  | 'AUTO_APPROVE_CHECK'
  | 'ESCALATED'

// Maintenance lifecycle states
export type MaintenanceState = 'CHECKING' | 'FIXING' | 'PUSHING' | 'IDLE' | 'DONE' | 'ESCALATED'

// Event types
export type EventType =
  | 'REVIEW_REQUEST'
  | 'RE_REVIEW'
  | 'NEW_TASK'
  | 'CODERABBIT_TASK'
  | 'PLAN_APPROVED'
  | 'PLAN_REJECTED'
  | 'REVIEW_COMMENTS_SELECTED'
  | 'ESCALATION_RESPONSE'

export type EventSource = 'github' | 'notion' | 'slack'

export interface OrchestratorEvent {
  id: string
  type: EventType
  source: EventSource
  payload: Record<string, unknown>
  priority: number
  idempotencyKey: string
  createdAt: Date
}

// Worker
export interface Worker {
  id: string
  hostname: string
  status: 'available' | 'busy' | 'offline'
  currentSessions: number
  maxSessions: number
}

// Pipeline Run
export interface PipelineRun {
  id: string
  ticketId: string
  state: PipelineState
  currentStep: string | null
  workerId: string | null
  branch: string | null
  cycleCount: number
  startedAt: Date
  completedAt: Date | null
  metadata: Record<string, unknown>
}

// Checkpoint
export interface Checkpoint {
  id: string
  pipelineRunId: string
  step: string
  state: string
  idempotencyKey: string
  metadata: Record<string, unknown>
  createdAt: Date
}

// Dispatch result
export interface DispatchResult {
  workerId: string
  sessionName: string
  branch: string
  success: boolean
  error?: string
}

// Verification result
export interface VerificationResult {
  success: boolean
  expectedState: string
  actualState: string
  retried: boolean
  error?: string
}

// Timer types
export type TimerType = 'settle' | 'maintenance' | 'retry'

export interface Timer {
  id: string
  type: TimerType
  targetId: string
  expiresAt: Date
  metadata: Record<string, unknown>
  resetCount: number
}

// Maintenance check result
export interface MaintenanceCheckResult {
  prUrl: string
  hasConflicts: boolean
  ciStatus: 'passing' | 'failing' | 'pending'
  unresolvedComments: number
  isApproved: boolean
  issues: MaintenanceIssue[]
}

export interface MaintenanceIssue {
  type: 'conflict' | 'ci_failure' | 'review_comment'
  fixable: boolean
  details: Record<string, unknown>
}

// Review findings
export interface ReviewFinding {
  index: number
  file: string
  line: number
  body: string
  severity: 'critical' | 'major' | 'minor' | 'suggestion'
}

// Slack callback payloads
export interface PlanApprovalCallback {
  ticketId: string
  approved: boolean
  userId: string
  modification?: string
}

export interface ReviewSelectionCallback {
  prUrl: string
  selectedIndices: number[]
  eventType: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'
  userId: string
}

// Shadow mode
export interface ShadowLogEntry {
  actionType: string
  target: string | null
  parameters: Record<string, unknown>
  decisionContext: Record<string, unknown>
  createdAt: Date
}

// Orchestrator config
export interface OrchestratorConfig {
  mode: 'live' | 'shadow'
  githubPollIntervalMs: number
  notionPollIntervalMs: number
  settleTimerMs: number
  settleTimerMaxMs: number
  maintenanceIntervalMs: number
  maxMaintenanceCycles: number
  maxRetries: number
  slackChannelId: string
  githubUser: string
  notionDatabaseId: string
}
