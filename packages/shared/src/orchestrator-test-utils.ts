import type {
  OrchestratorEvent,
  PipelineRun,
  Checkpoint,
  Worker,
  DispatchResult,
  VerificationResult,
  Timer,
  MaintenanceCheckResult,
  ReviewFinding,
  PlanApprovalCallback,
  ReviewSelectionCallback,
  ShadowLogEntry,
} from './orchestrator-types.js'

let orchestratorCounter = 0

export function resetOrchestratorCounter(): void {
  orchestratorCounter = 0
}

export function createMockOrchestratorEvent(
  overrides: Partial<OrchestratorEvent> = {}
): OrchestratorEvent {
  orchestratorCounter++
  return {
    id: overrides.id ?? `event-${orchestratorCounter}`,
    type: overrides.type ?? 'NEW_TASK',
    source: overrides.source ?? 'notion',
    payload: overrides.payload ?? {},
    priority: overrides.priority ?? 3,
    idempotencyKey: overrides.idempotencyKey ?? `idem-${orchestratorCounter}`,
    createdAt: overrides.createdAt ?? new Date(),
  }
}

export function createMockPipelineRun(overrides: Partial<PipelineRun> = {}): PipelineRun {
  orchestratorCounter++
  return {
    id: overrides.id ?? `run-${orchestratorCounter}`,
    ticketId: overrides.ticketId ?? `ticket-${orchestratorCounter}`,
    state: overrides.state ?? 'QUEUED',
    currentStep: overrides.currentStep ?? null,
    workerId: overrides.workerId ?? null,
    branch: overrides.branch ?? null,
    cycleCount: overrides.cycleCount ?? 0,
    startedAt: overrides.startedAt ?? new Date(),
    completedAt: overrides.completedAt ?? null,
    metadata: overrides.metadata ?? {},
  }
}

export function createMockCheckpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  orchestratorCounter++
  return {
    id: overrides.id ?? `checkpoint-${orchestratorCounter}`,
    pipelineRunId: overrides.pipelineRunId ?? `run-${orchestratorCounter}`,
    step: overrides.step ?? 'INTAKE',
    state: overrides.state ?? 'completed',
    idempotencyKey: overrides.idempotencyKey ?? `cp-idem-${orchestratorCounter}`,
    metadata: overrides.metadata ?? {},
    createdAt: overrides.createdAt ?? new Date(),
  }
}

export function createMockWorker(overrides: Partial<Worker> = {}): Worker {
  orchestratorCounter++
  return {
    id: overrides.id ?? `worker-${orchestratorCounter}`,
    hostname: overrides.hostname ?? `worker-${orchestratorCounter}.internal`,
    status: overrides.status ?? 'available',
    currentSessions: overrides.currentSessions ?? 0,
    maxSessions: overrides.maxSessions ?? 4,
  }
}

export function createMockDispatchResult(overrides: Partial<DispatchResult> = {}): DispatchResult {
  orchestratorCounter++
  return {
    workerId: overrides.workerId ?? `worker-${orchestratorCounter}`,
    sessionName: overrides.sessionName ?? `session-${orchestratorCounter}`,
    branch: overrides.branch ?? `ticket/${orchestratorCounter}-test`,
    success: overrides.success ?? true,
    error: overrides.error,
  }
}

export function createMockVerificationResult(
  overrides: Partial<VerificationResult> = {}
): VerificationResult {
  return {
    success: overrides.success ?? true,
    expectedState: overrides.expectedState ?? 'RESEARCH',
    actualState: overrides.actualState ?? 'RESEARCH',
    retried: overrides.retried ?? false,
    error: overrides.error,
  }
}

export function createMockTimer(overrides: Partial<Timer> = {}): Timer {
  orchestratorCounter++
  return {
    id: overrides.id ?? `timer-${orchestratorCounter}`,
    type: overrides.type ?? 'settle',
    targetId: overrides.targetId ?? `https://github.com/owner/repo/pull/${orchestratorCounter}`,
    expiresAt: overrides.expiresAt ?? new Date(Date.now() + 1_800_000),
    metadata: overrides.metadata ?? {},
    resetCount: overrides.resetCount ?? 0,
  }
}

export function createMockMaintenanceCheckResult(
  overrides: Partial<MaintenanceCheckResult> = {}
): MaintenanceCheckResult {
  return {
    prUrl: overrides.prUrl ?? 'https://github.com/owner/repo/pull/1',
    hasConflicts: overrides.hasConflicts ?? false,
    ciStatus: overrides.ciStatus ?? 'passing',
    unresolvedComments: overrides.unresolvedComments ?? 0,
    isApproved: overrides.isApproved ?? false,
    issues: overrides.issues ?? [],
  }
}

export function createMockReviewFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  orchestratorCounter++
  return {
    index: overrides.index ?? orchestratorCounter,
    file: overrides.file ?? `src/file-${orchestratorCounter}.ts`,
    line: overrides.line ?? 42,
    body: overrides.body ?? `Review finding ${orchestratorCounter}`,
    severity: overrides.severity ?? 'minor',
  }
}

export function createMockPlanApprovalCallback(
  overrides: Partial<PlanApprovalCallback> = {}
): PlanApprovalCallback {
  orchestratorCounter++
  return {
    ticketId: overrides.ticketId ?? `ticket-${orchestratorCounter}`,
    approved: overrides.approved ?? true,
    userId: overrides.userId ?? `user-${orchestratorCounter}`,
    modification: overrides.modification,
  }
}

export function createMockReviewSelectionCallback(
  overrides: Partial<ReviewSelectionCallback> = {}
): ReviewSelectionCallback {
  return {
    prUrl: overrides.prUrl ?? 'https://github.com/owner/repo/pull/1',
    selectedIndices: overrides.selectedIndices ?? [0, 1, 2],
    eventType: overrides.eventType ?? 'COMMENT',
    userId: overrides.userId ?? 'user-1',
  }
}

export function createMockShadowLogEntry(overrides: Partial<ShadowLogEntry> = {}): ShadowLogEntry {
  return {
    actionType: overrides.actionType ?? 'DISPATCH',
    target: 'target' in overrides ? (overrides.target as string | null) : 'ticket-1',
    parameters: overrides.parameters ?? {},
    decisionContext: overrides.decisionContext ?? {},
    createdAt: overrides.createdAt ?? new Date(),
  }
}

// GitHub PR mock for poller tests
export interface MockGitHubPR {
  number: number
  html_url: string
  title: string
  user: { login: string }
  state: string
  requested_reviewers: { login: string }[]
  labels: { name: string }[]
  head: { ref: string; sha: string }
  base: { ref: string }
  merged: boolean
  draft: boolean
}

export function createMockGitHubPR(overrides: Partial<MockGitHubPR> = {}): MockGitHubPR {
  orchestratorCounter++
  return {
    number: overrides.number ?? orchestratorCounter,
    html_url: overrides.html_url ?? `https://github.com/owner/repo/pull/${orchestratorCounter}`,
    title: overrides.title ?? `PR ${orchestratorCounter}`,
    user: overrides.user ?? { login: 'author' },
    state: overrides.state ?? 'open',
    requested_reviewers: overrides.requested_reviewers ?? [{ login: 'c-byrne' }],
    labels: overrides.labels ?? [],
    head: overrides.head ?? {
      ref: `feature-${orchestratorCounter}`,
      sha: `sha-${orchestratorCounter}`,
    },
    base: overrides.base ?? { ref: 'main' },
    merged: overrides.merged ?? false,
    draft: overrides.draft ?? false,
  }
}

// GitHub Issue mock
export interface MockGitHubIssue {
  number: number
  html_url: string
  title: string
  user: { login: string }
  state: string
  assignees: { login: string }[]
  labels: { name: string }[]
  pull_request?: { url: string }
}

export function createMockGitHubIssue(overrides: Partial<MockGitHubIssue> = {}): MockGitHubIssue {
  orchestratorCounter++
  return {
    number: overrides.number ?? orchestratorCounter,
    html_url: overrides.html_url ?? `https://github.com/owner/repo/issues/${orchestratorCounter}`,
    title: overrides.title ?? `Issue ${orchestratorCounter}`,
    user: overrides.user ?? { login: 'reporter' },
    state: overrides.state ?? 'open',
    assignees: overrides.assignees ?? [{ login: 'c-byrne' }],
    labels: overrides.labels ?? [],
    pull_request: overrides.pull_request,
  }
}

// Notion task mock
export interface MockNotionTask {
  id: string
  properties: {
    Name: { title: { plain_text: string }[] }
    Status: { status: { name: string } }
    Priority: { select: { name: string } | null }
    Assignee: { people: { name: string }[] }
  }
  created_time: string
  last_edited_time: string
}

export function createMockNotionTask(overrides: Partial<MockNotionTask> = {}): MockNotionTask {
  orchestratorCounter++
  return {
    id: overrides.id ?? `notion-task-${orchestratorCounter}`,
    properties: overrides.properties ?? {
      Name: { title: [{ plain_text: `Task ${orchestratorCounter}` }] },
      Status: { status: { name: 'Not Started' } },
      Priority: { select: { name: 'Medium' } },
      Assignee: { people: [{ name: 'C Byrne' }] },
    },
    created_time: overrides.created_time ?? new Date().toISOString(),
    last_edited_time: overrides.last_edited_time ?? new Date().toISOString(),
  }
}

// Mock Octokit (GitHub API client)
export function createMockOctokit() {
  return {
    rest: {
      pulls: {
        list: async () => ({ data: [] as MockGitHubPR[] }),
        get: async () => ({ data: createMockGitHubPR() }),
        createReview: async () => ({ data: { id: 1 } }),
        listReviewComments: async () => ({ data: [] }),
      },
      issues: {
        list: async () => ({ data: [] as MockGitHubIssue[] }),
        listComments: async () => ({ data: [] }),
      },
      repos: {
        getCombinedStatusForRef: async () => ({ data: { state: 'success' as const } }),
      },
      checks: {
        listForRef: async () => ({ data: { check_runs: [] } }),
      },
    },
  }
}

// Mock Slack Web API client
export function createMockSlackWebClient() {
  return {
    chat: {
      postMessage: async () => ({ ok: true as const, ts: '1234567890.123456' }),
      update: async () => ({ ok: true as const }),
    },
    reactions: {
      add: async () => ({ ok: true as const }),
    },
  }
}

// Mock Redis client
export function createMockRedis() {
  const store = new Map<string, string>()
  return {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => {
      store.set(key, value)
      return 'OK' as const
    },
    del: async (key: string) => {
      store.delete(key)
      return 1
    },
    sadd: async (_key: string, ..._members: string[]) => 1,
    sismember: async (_key: string, _member: string) => 0,
    smembers: async (_key: string) => [] as string[],
    zadd: async (_key: string, ..._args: (string | number)[]) => 1,
    zpopmin: async (_key: string) => [] as string[],
    zrangebyscore: async (_key: string, _min: string | number, _max: string | number) =>
      [] as string[],
    zrem: async (_key: string, ..._members: string[]) => 1,
    zcard: async (_key: string) => 0,
    quit: async () => 'OK' as const,
    disconnect: async () => {},
  }
}
