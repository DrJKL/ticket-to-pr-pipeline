# Automation V2 — Parallel Implementation Plan

Maximized for concurrent execution via git worktrees and parallel subagents. 19 tasks across 6 waves. Max parallelism: 6 agents.

## Execution Summary

| Wave  | Agents    | Tasks  | Tests   | Est. Time | Cumulative         |
| ----- | --------- | ------ | ------- | --------- | ------------------ |
| 0     | 1         | 1      | 0       | 30 min    | 30 min             |
| 1     | 6         | 6      | 135     | 45 min    | 1h 15m             |
| 2     | 5         | 5      | 71      | 45 min    | 2h 00m             |
| 3     | 4         | 4      | 63      | 45 min    | 2h 45m             |
| 4     | 2         | 2      | 39      | 60 min    | 3h 45m             |
| 5     | 1         | 1      | 38      | 60 min    | 4h 45m             |
| **∑** | **6 max** | **19** | **346** | —         | **~5h wall clock** |

Sequential build order from TDD design would take ~15h. This plan achieves ~3x speedup.

---

## Worktree Strategy

Each wave merges into `main` (or a shared `automation-v2/base` branch) before the next wave starts. Within a wave, each agent works in its own worktree on a feature branch.

```bash
# Wave 0 creates the shared foundation branch
wt-new automation-v2/scaffold

# Wave 1 — each agent gets a worktree (from automation-v2/scaffold)
wt-new automation-v2/priority-queue
wt-new automation-v2/state-machine
wt-new automation-v2/timer-manager
wt-new automation-v2/event-router
wt-new automation-v2/message-builder
wt-new automation-v2/analytics

# After Wave 1 merges → Wave 2 branches from updated main
# ... and so on
```

### File Conflict Avoidance Rules

1. **Each task owns its directory** — modules live in separate dirs under `apps/orchestrator/src/`
2. **Shared types go in Wave 0** — all interfaces/types are defined before anyone writes code
3. **No two agents edit the same file** — type imports are fine, type modifications are Wave 0 only
4. **package.json touched only in Wave 0** — dependencies declared upfront

---

## Wave 0 — Foundation (1 agent, ~30 min)

### T0: Scaffold Orchestrator App + Shared Types + DB Migrations

**Branch**: `automation-v2/scaffold`
**Purpose**: Create the app skeleton, define ALL shared types/interfaces, write DB migrations, and extend test utilities. This is the foundation everything else imports from.

**Files to create/modify**:

```
apps/orchestrator/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── vitest.integration.config.ts
├── src/
│   ├── index.ts                     # Entry point (stub)
│   ├── config.ts                    # OrchestratorConfig type + loader
│   └── types.ts                     # ALL orchestrator types (below)

packages/shared/src/
├── orchestrator-types.ts            # Shared types used by orchestrator + other packages
├── orchestrator-test-utils.ts       # Mock factories for orchestrator entities
├── orchestrator-test-utils.test.ts  # Tests for mock factories

db/migrations/
├── NNNN_create_pipeline_runs.sql
├── NNNN_create_pipeline_checkpoints.sql
├── NNNN_create_maintenance_state.sql
├── NNNN_create_review_state.sql
├── NNNN_create_shadow_log.sql
├── NNNN_create_skill_executions.sql
├── NNNN_create_cycle_time_phases.sql

docker/docker-compose.test.yml       # Add redis-test service
```

**Types to define in `apps/orchestrator/src/types.ts`** (internal orchestrator types):

```typescript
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
  targetId: string // PR URL or ticket ID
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

// Config
export interface OrchestratorConfig {
  mode: 'live' | 'shadow'
  githubPollIntervalMs: number // default: 300_000 (5 min)
  notionPollIntervalMs: number // default: 300_000 (5 min)
  settleTimerMs: number // default: 1_800_000 (30 min)
  settleTimerMaxMs: number // default: 14_400_000 (4 hours)
  maintenanceIntervalMs: number // default: 1_200_000 (20 min)
  maxMaintenanceCycles: number // default: 3
  maxRetries: number // default: 3
  slackChannelId: string
  githubUser: string
  notionDatabaseId: string
}
```

**Types to define in `packages/shared/src/orchestrator-types.ts`** (shared across packages):

```typescript
// Re-export the subset of types that other packages need
// (pipeline-client, slack, etc.)
export type { PipelineState, ReviewState, MaintenanceState } from '../../apps/orchestrator/src/types.js'
```

> Actually, keep it simpler — just put the shared subset in `packages/shared/` and keep internal types in `apps/orchestrator/`. Shared package should only export types needed by multiple packages.

**package.json** for orchestrator:

```json
{
  "name": "@pipeline/orchestrator",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc --build --force",
    "start": "node dist/index.js",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:integration": "vitest run --config vitest.integration.config.ts",
    "test:e2e": "vitest run --config vitest.e2e.config.ts",
    "test:shadow": "vitest run --config vitest.shadow.config.ts"
  },
  "dependencies": {
    "@hono/node-server": "^1.14.1",
    "@hono/zod-validator": "^0.4.3",
    "@octokit/rest": "^21.0.0",
    "@notionhq/client": "^2.2.0",
    "@slack/web-api": "^7.0.0",
    "@pipeline/db": "workspace:*",
    "@pipeline/logger": "workspace:*",
    "@pipeline/shared": "workspace:*",
    "@pipeline/slack": "workspace:*",
    "@pipeline/client": "workspace:*",
    "hono": "^4.7.5",
    "ioredis": "^5.4.2",
    "pg": "^8.13.1",
    "zod": "^3.24.2"
  },
  "devDependencies": {
    "@types/node": "^22.15.3",
    "@types/pg": "^8.11.13",
    "tsx": "^4.19.4",
    "typescript": "^5.7.3",
    "vitest": "^2.1.9"
  }
}
```

**Mock factories to add** (`packages/shared/src/orchestrator-test-utils.ts`):

```typescript
createMockOrchestratorEvent(overrides?)
createMockPipelineRun(overrides?)
createMockCheckpoint(overrides?)
createMockWorker(overrides?)
createMockDispatchResult(overrides?)
createMockVerificationResult(overrides?)
createMockTimer(overrides?)
createMockMaintenanceCheckResult(overrides?)
createMockReviewFinding(overrides?)
createMockPlanApprovalCallback(overrides?)
createMockReviewSelectionCallback(overrides?)
createMockShadowLogEntry(overrides?)
createMockGitHubPR(overrides?)
createMockGitHubIssue(overrides?)
createMockNotionTask(overrides?)
createMockOctokit()           // Returns object with vi.fn() stubs
createMockSlackWebClient()    // Returns object with vi.fn() stubs
createMockRedis()             // Returns object with vi.fn() stubs
```

**Acceptance**: `pnpm test` passes for orchestrator-test-utils tests. `pnpm typecheck` passes. DB migrations apply to test DB. `pnpm install` succeeds in monorepo root.

---

## Wave 1 — Pure Logic Leaves (6 agents, ~45 min)

All 6 tasks are fully independent. No shared files. Each owns its own directory.

### T1: Priority Queue

**Branch**: `automation-v2/priority-queue`
**Directory**: `apps/orchestrator/src/queue/`
**Files**:

```
apps/orchestrator/src/queue/
├── priority-queue.ts
├── priority-queue.test.ts
├── priority-queue.integration.test.ts
└── index.ts
```

**Tests**: 12 unit + 4 integration = 16
**Imports from T0**: `OrchestratorEvent` type
**Dependencies**: None (pure data structure + Redis for integration)
**Key logic**: Sorted set with `(priority, sequence)` composite key. Dequeue returns highest priority (lowest number). FIFO within same priority via monotonic sequence counter.
**Acceptance**: `vitest run src/queue/` — all 16 tests green.

---

### T2: Pipeline State Machine

**Branch**: `automation-v2/state-machine`
**Directory**: `apps/orchestrator/src/state/`
**Files**:

```
apps/orchestrator/src/state/
├── pipeline-state-machine.ts
├── pipeline-state-machine.test.ts
├── transitions.ts              # VALID_TRANSITIONS maps for all 3 lifecycles
└── index.ts
```

**Tests**: 30 unit
**Imports from T0**: `PipelineState`, `ReviewState`, `MaintenanceState` types
**Dependencies**: None (pure logic)
**Key logic**: Three `VALID_TRANSITIONS` maps (ticket lifecycle, review lifecycle, maintenance lifecycle). `transition(current, next)` returns new state or throws `TransitionError`. State is serializable to JSON.
**Acceptance**: `vitest run src/state/` — all 30 tests green.

---

### T3: Timer Manager

**Branch**: `automation-v2/timer-manager`
**Directory**: `apps/orchestrator/src/timers/`
**Files**:

```
apps/orchestrator/src/timers/
├── timer-manager.ts
├── timer-manager.test.ts
├── timer-manager.integration.test.ts
└── index.ts
```

**Tests**: 22 unit + 5 integration = 27
**Imports from T0**: `Timer`, `TimerType` types
**Dependencies**: None for unit tests. Redis for integration tests.
**Key logic**: Uses `vi.useFakeTimers()` in unit tests. Timer IDs are deterministic `${targetId}:${type}`. Settle timer: 30 min, resets on event, caps at 4h. Maintenance timer: 20 min recurring, max 3 cycles. Emits events via EventEmitter pattern.
**Acceptance**: `vitest run src/timers/` — all 27 tests green.

---

### T4: Event Router

**Branch**: `automation-v2/event-router`
**Directory**: `apps/orchestrator/src/events/`
**Files**:

```
apps/orchestrator/src/events/
├── event-router.ts
├── event-router.test.ts
└── index.ts
```

**Tests**: 15 unit
**Imports from T0**: `OrchestratorEvent`, `EventType` types
**Dependencies**: None (pure classification logic)
**Key logic**: `classifyEvent(rawEvent) → OrchestratorEvent`. Maps PR reviewer assignment → REVIEW_REQUEST, issue assignment → NEW_TASK, etc. Generates idempotency keys from `${eventType}:${sourceId}`. Priority assignment: reviews=1, PR fixes=2, new tasks=3.
**Acceptance**: `vitest run src/events/event-router.test.ts` — all 15 tests green.

---

### T5: Message Builder (Slack Block Kit)

**Branch**: `automation-v2/message-builder`
**Directory**: `apps/orchestrator/src/slack/`
**Files**:

```
apps/orchestrator/src/slack/
├── message-builder.ts
├── message-builder.test.ts
└── index.ts
```

**Tests**: 25 unit
**Imports from T0**: `ReviewFinding`, `PlanApprovalCallback`, `PipelineRun` types. Also imports existing `SlackBlock` types from `@pipeline/slack`.
**Dependencies**: None (pure data construction)
**Key logic**: Builds Block Kit JSON for plan approval, review findings, escalation, morning briefing, thread updates, weekly retro. All pure functions — `buildPlanApprovalMessage(plan, ticket) → SlackMessage`. Respects Slack limits (3000 char blocks, 50 blocks max).
**Acceptance**: `vitest run src/slack/message-builder.test.ts` — all 25 tests green.

---

### T6: Analytics (Cycle Time + Skill Tracker)

**Branch**: `automation-v2/analytics`
**Directory**: `apps/orchestrator/src/analytics/`
**Files**:

```
apps/orchestrator/src/analytics/
├── cycle-time-tracker.ts
├── cycle-time-tracker.test.ts
├── skill-tracker.ts
├── skill-tracker.test.ts
└── index.ts
```

**Tests**: 9 + 11 = 20 unit
**Imports from T0**: `PipelineRun`, `Checkpoint` types
**Dependencies**: None for unit tests (DB is mocked via `vi.mock('@pipeline/db')`)
**Key logic**: Pure computation over data rows. `getCycleTime(ticketId) → { total, phases[] }`. `getSkillStats(dateRange) → { perSkill[] }`. `getFailurePatterns(dateRange) → { patterns[] }`.
**Acceptance**: `vitest run src/analytics/` — all 20 tests green.

---

### Wave 1 Merge Point

All 6 branches merge into `main`. Run `pnpm test` and `pnpm typecheck` across entire monorepo to catch any type conflicts. **135 new tests** should pass.

---

## Wave 2 — External Adapters (5 agents, ~45 min)

These modules interact with external APIs (mocked in unit tests). Each owns its own directory. No file conflicts.

### T7: GitHub Poller

**Branch**: `automation-v2/github-poller`
**Directory**: `apps/orchestrator/src/events/` (adds to directory created in T4)
**Files**:

```
apps/orchestrator/src/events/
├── github-poller.ts             # NEW
├── github-poller.test.ts        # NEW
├── github-poller.integration.test.ts  # NEW
```

**Tests**: 17 unit + 3 integration = 20
**Imports**: `OrchestratorEvent` from T0, `EventRouter` from T4 (import type only — calls are mocked)
**Dependencies**: Mocked `@octokit/rest`, mocked Redis
**Key logic**: `poll()` calls GitHub API for PRs + issues assigned to configured user. Dedup via Redis set. Returns `OrchestratorEvent[]`. Handles rate limits, pagination, errors gracefully.
**Acceptance**: `vitest run src/events/github-poller` — all 20 tests green.

---

### T8: Notion Poller

**Branch**: `automation-v2/notion-poller`
**Directory**: `apps/orchestrator/src/events/` (adds to directory)
**Files**:

```
apps/orchestrator/src/events/
├── notion-poller.ts             # NEW
├── notion-poller.test.ts        # NEW
```

**Tests**: 12 unit
**Imports**: `OrchestratorEvent` from T0
**Dependencies**: Mocked `@notionhq/client`, mocked Redis
**Key logic**: `poll()` queries Notion database for assigned tasks. Priority weighting: Urgent=4, High=3, Medium=2, Low=1. Dedup via Redis. Handles 429 with Retry-After.
**Acceptance**: `vitest run src/events/notion-poller` — all 12 tests green.

---

### T9: Slack Webhook

**Branch**: `automation-v2/slack-webhook`
**Directory**: `apps/orchestrator/src/events/` (adds to directory)
**Files**:

```
apps/orchestrator/src/events/
├── slack-webhook.ts             # NEW
├── slack-webhook.test.ts        # NEW
```

**Tests**: 14 unit
**Imports**: `PlanApprovalCallback`, `ReviewSelectionCallback` from T0
**Dependencies**: Hono (HTTP framework, already in package.json from T0)
**Key logic**: HMAC SHA-256 signature verification. Returns 200 immediately, processes async. Routes `block_actions` payloads to callback handlers. Parses plan approval, review selection, escalation responses.
**Acceptance**: `vitest run src/events/slack-webhook` — all 14 tests green.

---

### T10: Slack Service

**Branch**: `automation-v2/slack-service`
**Directory**: `apps/orchestrator/src/slack/` (adds to directory created in T5)
**Files**:

```
apps/orchestrator/src/slack/
├── slack-service.ts             # NEW
├── slack-service.test.ts        # NEW
```

**Tests**: 12 unit
**Imports**: `SlackMessage` types from `@pipeline/slack`, message builder types from T5 (import type only)
**Dependencies**: Mocked `@slack/web-api`
**Key logic**: `sendPlanApproval(message) → { ts }`. `threadReply(threadTs, message)`. Thread-per-PR mapping stored in Redis. `updateMessage(ts, message)` for disabling buttons after action.
**Acceptance**: `vitest run src/slack/slack-service` — all 12 tests green.

---

### T11: Verification Engine

**Branch**: `automation-v2/verification-engine`
**Directory**: `apps/orchestrator/src/verification/`
**Files**:

```
apps/orchestrator/src/verification/
├── verification-engine.ts
├── verification-engine.test.ts
└── index.ts
```

**Tests**: 13 unit
**Imports**: `VerificationResult` from T0
**Dependencies**: Mocked `@pipeline/client` (PipelineClient)
**Key logic**: `verify(ticketId, expectedState) → VerificationResult`. Calls pipeline API `getTicket()`, compares state. On mismatch: retries API write once. Skill-specific verification: different expected states per skill (intake→RESEARCH, research→PLANNING, etc.).
**Acceptance**: `vitest run src/verification/` — all 13 tests green.

---

### Wave 2 Merge Point

All 5 branches merge. `pnpm test` — **71 more tests** pass. Cumulative: 206 tests.

---

## Wave 3 — Composition Layer (4 agents, ~45 min)

These compose Wave 1+2 modules. Each agent mocks its dependencies via `vi.mock()`.

### T12: Wrapper Generator

**Branch**: `automation-v2/wrapper-generator`
**Directory**: `apps/orchestrator/src/wrappers/`
**Files**:

```
apps/orchestrator/src/wrappers/
├── wrapper-generator.ts
├── wrapper-generator.test.ts
└── index.ts
```

**Tests**: 14 unit
**Imports**: `PipelineRun`, `DispatchResult` from T0
**Mocks**: None needed — generates bash script strings (pure function)
**Key logic**: `generateFullWrapper(run, skill) → string`. Produces bash script with env var exports, pre-skill commands (git checkout, API register), skill invocation (`amp-dispatch`), post-skill (state transition, verification trigger). Script is idempotent. Does not leak secrets in logged output.
**Acceptance**: `vitest run src/wrappers/` — all 14 tests green.

---

### T13: Dispatch Engine

**Branch**: `automation-v2/dispatch-engine`
**Directory**: `apps/orchestrator/src/dispatch/`
**Files**:

```
apps/orchestrator/src/dispatch/
├── dispatch-engine.ts
├── dispatch-engine.test.ts
├── branch-naming.ts             # deterministic branch name generation
├── skill-mapping.ts             # pipeline state → skill name mapping
└── index.ts
```

**Tests**: 22 unit
**Mocks**: `vi.mock()` for PriorityQueue (T1), PipelineStateMachine (T2), WrapperGenerator (T12), child_process (for amp-dispatch)
**Key logic**: `dispatch(event) → DispatchResult`. Picks worker via amp-worker-pick (mocked child_process). Generates branch name. Creates wrapper script. Invokes amp-dispatch. Records checkpoint. Branch naming: `ticket/{id}-{slug}`, `issue/{number}-{slug}`, `coderabbit/{number}-{slug}`. Skill mapping: state→skill name.
**Acceptance**: `vitest run src/dispatch/` — all 22 tests green.

---

### T14: Checkpoint Manager

**Branch**: `automation-v2/checkpoint-manager`
**Directory**: `apps/orchestrator/src/resilience/`
**Files**:

```
apps/orchestrator/src/resilience/
├── checkpoint-manager.ts
├── checkpoint-manager.test.ts
├── checkpoint-manager.integration.test.ts
└── index.ts
```

**Tests**: 10 unit + 5 integration = 15
**Mocks**: `vi.mock('@pipeline/db')` for unit tests. Real Postgres for integration.
**Key logic**: `createCheckpoint(runId, step, state, idempotencyKey)`. `getLastCheckpoint(runId) → Checkpoint | null`. `isCompleted(idempotencyKey) → boolean`. `resumeFromCheckpoint(runId) → nextStep`. Uses `pipeline_checkpoints` table from T0 migrations.
**Acceptance**: `vitest run src/resilience/checkpoint` — all 15 tests green.

---

### T15: Saga Coordinator

**Branch**: `automation-v2/saga-coordinator`
**Directory**: `apps/orchestrator/src/resilience/` (adds to directory)
**Files**:

```
apps/orchestrator/src/resilience/
├── saga-coordinator.ts          # NEW
├── saga-coordinator.test.ts     # NEW
```

**Tests**: 12 unit
**Mocks**: `vi.mock()` for CheckpointManager (T14)
**Key logic**: `executeSaga(steps[], compensations[]) → result`. Executes steps in order, checkpoints after each. On failure: runs compensations in reverse. Compensation examples: delete branch, revert state, kill session. Recovery: detects incomplete saga via checkpoints, resumes from last success. Idempotent: same saga ID → skip if already completed.
**NOTE**: T15 depends on T14 for CheckpointManager import types, but mocks the implementation. Can run in parallel with T14 if types are in T0. However, to be safe, schedule after T14 starts (they're in same wave, T15 agent waits for T14's `index.ts` export to exist).
**Acceptance**: `vitest run src/resilience/saga-coordinator` — all 12 tests green.

---

### Wave 3 Merge Point

All 4 branches merge. `pnpm test` — **63 more tests** pass. Cumulative: 269 tests.

---

## Wave 4 — Workflow Engines (2 agents, ~60 min)

These are the most complex modules — they compose many Wave 1-3 modules. More time allocated.

### T16: Maintenance Loop

**Branch**: `automation-v2/maintenance-loop`
**Directory**: `apps/orchestrator/src/maintenance/`
**Files**:

```
apps/orchestrator/src/maintenance/
├── maintenance-loop.ts
├── maintenance-loop.test.ts
├── maintenance-loop.integration.test.ts
├── pr-checker.ts                # GitHub API checks (conflicts, CI, comments)
└── index.ts
```

**Tests**: 19 unit + 3 integration = 22
**Mocks**: `vi.mock()` for DispatchEngine (T13), TimerManager (T3), VerificationEngine (T11), SlackService (T10), Octokit, PipelineClient
**Key logic**: `checkPR(prUrl) → MaintenanceCheckResult`. Checks conflicts, CI, review comments in single call. `fixIssues(issues[])` dispatches rebase / ci-checker / resolving-comments as needed. `bundlePush()` commits all fixes in single push. Cycle management: increments counter, escalates after 3, notifies "ready to merge" when clean. Escalates unfixable issues immediately.
**Acceptance**: `vitest run src/maintenance/` — all 22 tests green.

---

### T17: Review Flow

**Branch**: `automation-v2/review-flow`
**Directory**: `apps/orchestrator/src/reviews/`
**Files**:

```
apps/orchestrator/src/reviews/
├── review-flow.ts
├── review-flow.test.ts
├── coderabbit-flow.ts           # CodeRabbit-specific logic
└── index.ts
```

**Tests**: 17 unit
**Mocks**: `vi.mock()` for TimerManager (T3), DispatchEngine (T13), SlackService (T10), MessageBuilder (T5), Octokit
**Key logic**: `startReview(prUrl)` → creates settle timer → on expiry: dispatches reviewing-external-prs → collects findings → posts to Slack → awaits callback → posts review to GitHub. Re-review: `handleReAssignment(prUrl)` → dispatches resolving-comments → auto-approve check (round ≥ 2 + all resolved + CI green → LGTM). CodeRabbit flow: `handleCodeRabbitIssue(issue)` → complexity assessment → simple=terminal, complex=full pipeline.
**Acceptance**: `vitest run src/reviews/` — all 17 tests green.

---

### Wave 4 Merge Point

Both branches merge. `pnpm test` — **39 more tests** pass. Cumulative: 308 tests.

---

## Wave 5 — Integration (1 agent, ~60 min)

### T18: Orchestrator Top-Level + E2E + Shadow Mode

**Branch**: `automation-v2/orchestrator`
**Directory**: `apps/orchestrator/src/` (top-level) + `apps/orchestrator/tests/`
**Files**:

```
apps/orchestrator/src/
├── orchestrator.ts              # Main orchestrator class
├── orchestrator.test.ts         # Unit tests

apps/orchestrator/tests/
├── e2e/
│   └── orchestrator.e2e.test.ts # Full flow E2E tests
├── shadow/
│   ├── orchestrator.shadow.test.ts
│   └── fixtures/
│       └── golden-events.json   # Recorded event sequence for regression

apps/orchestrator/
├── vitest.e2e.config.ts
├── vitest.shadow.config.ts
```

**Tests**: 16 unit + 9 E2E + 13 shadow = 38
**Imports**: Everything from Waves 1-4
**Key logic**: `Orchestrator` class wires together all modules. `start()` initializes pollers, webhook, recovers in-flight pipelines, re-creates timers. Event processing loop: dequeue from priority queue, dispatch via dispatch engine, verify via verification engine. Graceful shutdown: SIGTERM → stop pollers → checkpoint → close connections. Shadow mode: `config.mode === 'shadow'` → all side effects become log entries instead.
**Acceptance**: `vitest run` + `vitest run --config vitest.e2e.config.ts` + `vitest run --config vitest.shadow.config.ts` — all 38 tests green. Total: **346 tests**.

---

## Directory Structure (Final)

```
apps/orchestrator/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── vitest.integration.config.ts
├── vitest.e2e.config.ts
├── vitest.shadow.config.ts
├── Dockerfile
├── src/
│   ├── index.ts
│   ├── config.ts
│   ├── types.ts
│   ├── orchestrator.ts
│   ├── orchestrator.test.ts
│   ├── events/
│   │   ├── event-router.ts          # T4
│   │   ├── event-router.test.ts
│   │   ├── github-poller.ts         # T7
│   │   ├── github-poller.test.ts
│   │   ├── github-poller.integration.test.ts
│   │   ├── notion-poller.ts         # T8
│   │   ├── notion-poller.test.ts
│   │   ├── slack-webhook.ts         # T9
│   │   ├── slack-webhook.test.ts
│   │   └── index.ts
│   ├── queue/
│   │   ├── priority-queue.ts        # T1
│   │   ├── priority-queue.test.ts
│   │   ├── priority-queue.integration.test.ts
│   │   └── index.ts
│   ├── state/
│   │   ├── pipeline-state-machine.ts  # T2
│   │   ├── pipeline-state-machine.test.ts
│   │   ├── transitions.ts
│   │   └── index.ts
│   ├── timers/
│   │   ├── timer-manager.ts         # T3
│   │   ├── timer-manager.test.ts
│   │   ├── timer-manager.integration.test.ts
│   │   └── index.ts
│   ├── dispatch/
│   │   ├── dispatch-engine.ts       # T13
│   │   ├── dispatch-engine.test.ts
│   │   ├── branch-naming.ts
│   │   ├── skill-mapping.ts
│   │   └── index.ts
│   ├── verification/
│   │   ├── verification-engine.ts   # T11
│   │   ├── verification-engine.test.ts
│   │   └── index.ts
│   ├── wrappers/
│   │   ├── wrapper-generator.ts     # T12
│   │   ├── wrapper-generator.test.ts
│   │   └── index.ts
│   ├── maintenance/
│   │   ├── maintenance-loop.ts      # T16
│   │   ├── maintenance-loop.test.ts
│   │   ├── maintenance-loop.integration.test.ts
│   │   ├── pr-checker.ts
│   │   └── index.ts
│   ├── reviews/
│   │   ├── review-flow.ts           # T17
│   │   ├── review-flow.test.ts
│   │   ├── coderabbit-flow.ts
│   │   └── index.ts
│   ├── slack/
│   │   ├── message-builder.ts       # T5
│   │   ├── message-builder.test.ts
│   │   ├── slack-service.ts         # T10
│   │   ├── slack-service.test.ts
│   │   └── index.ts
│   ├── resilience/
│   │   ├── checkpoint-manager.ts    # T14
│   │   ├── checkpoint-manager.test.ts
│   │   ├── checkpoint-manager.integration.test.ts
│   │   ├── saga-coordinator.ts      # T15
│   │   ├── saga-coordinator.test.ts
│   │   └── index.ts
│   └── analytics/
│       ├── cycle-time-tracker.ts    # T6
│       ├── cycle-time-tracker.test.ts
│       ├── skill-tracker.ts
│       ├── skill-tracker.test.ts
│       └── index.ts
└── tests/
    ├── e2e/
    │   └── orchestrator.e2e.test.ts  # T18
    └── shadow/
        ├── orchestrator.shadow.test.ts  # T18
        └── fixtures/
            └── golden-events.json
```

---

## Merge Strategy

### Option A: Feature branches into main (recommended for small team)

```
main ← automation-v2/scaffold (Wave 0)
main ← automation-v2/priority-queue (Wave 1)
main ← automation-v2/state-machine (Wave 1)
main ← automation-v2/timer-manager (Wave 1)
... etc
```

### Option B: Stacked on integration branch

```
main ← automation-v2/base ← all feature branches
                          ← final merge to main when complete
```

**Recommendation**: Option A with fast-forward merges. Each wave's branches merge before next wave branches. Simple, low conflict risk.

---

## Agent Dispatch Cheatsheet

```bash
# Wave 0 (run first, wait for completion)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/scaffold "T0: scaffold orchestrator"

# Wave 1 (all 6 in parallel after Wave 0 merges)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/priority-queue "T1: priority queue"
amp-dispatch worker-2 ticket-to-pr-pipeline automation-v2/state-machine "T2: state machine"
amp-dispatch worker-3 ticket-to-pr-pipeline automation-v2/timer-manager "T3: timer manager"
amp-dispatch worker-4 ticket-to-pr-pipeline automation-v2/event-router "T4: event router"
amp-dispatch worker-5 ticket-to-pr-pipeline automation-v2/message-builder "T5: message builder"
amp-dispatch worker-6 ticket-to-pr-pipeline automation-v2/analytics "T6: analytics"

# Wave 2 (all 5 in parallel after Wave 1 merges)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/github-poller "T7: github poller"
amp-dispatch worker-2 ticket-to-pr-pipeline automation-v2/notion-poller "T8: notion poller"
amp-dispatch worker-3 ticket-to-pr-pipeline automation-v2/slack-webhook "T9: slack webhook"
amp-dispatch worker-4 ticket-to-pr-pipeline automation-v2/slack-service "T10: slack service"
amp-dispatch worker-5 ticket-to-pr-pipeline automation-v2/verification-engine "T11: verification"

# Wave 3 (4 in parallel after Wave 2 merges)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/wrapper-generator "T12: wrappers"
amp-dispatch worker-2 ticket-to-pr-pipeline automation-v2/dispatch-engine "T13: dispatch"
amp-dispatch worker-3 ticket-to-pr-pipeline automation-v2/checkpoint-manager "T14: checkpoints"
amp-dispatch worker-4 ticket-to-pr-pipeline automation-v2/saga-coordinator "T15: saga"

# Wave 4 (2 in parallel after Wave 3 merges)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/maintenance-loop "T16: maintenance"
amp-dispatch worker-2 ticket-to-pr-pipeline automation-v2/review-flow "T17: review flow"

# Wave 5 (1 agent after Wave 4 merges)
amp-dispatch worker-1 ticket-to-pr-pipeline automation-v2/orchestrator "T18: orchestrator + e2e + shadow"
```

---

## Per-Agent Prompt Template

Each dispatched agent should receive:

```
You are implementing task T{N} for the Automation V2 orchestrator.

## Context
- Read docs/automation-v2/tdd-design.md for full test specifications
- Read docs/automation-v2/implementation-plan.md for your task details
- Read apps/orchestrator/src/types.ts for all shared types
- Read packages/shared/src/orchestrator-test-utils.ts for mock factories

## Your Task: T{N} — {name}
{copy the task section from this plan}

## TDD Approach
1. Write the test file FIRST with all test cases from tdd-design.md
2. Run tests — verify they all FAIL (red phase)
3. Implement the module to make tests pass (green phase)
4. Refactor if needed

## Conventions
- Follow existing patterns in apps/api-gateway/src/ for file structure
- Use vi.mock() for dependency isolation (see apps/notion-sync/src/handler.test.ts)
- Use createMock* factories from packages/shared/src/ for test data
- Use @pipeline/logger for logging (createLogger)
- Use hono for HTTP endpoints (if applicable)
- Use zod for validation (if applicable)

## Verification
- Run: cd apps/orchestrator && pnpm test
- All tests in your directory must pass
- pnpm typecheck must pass
```

---

## Deployment Plan (Waves D0–D4)

Implementation (Waves 0–5) is complete. The deployment phase follows:

### Wave D0: Containerization & Infra

**Goal**: Make the orchestrator deployable to Cloud Run alongside the existing 4 services.

**Files to create/modify**:

```
apps/orchestrator/
├── Dockerfile                    # Multi-stage pnpm build (follows api-gateway pattern)

terraform/
├── cloud-run.tf                  # + google_cloud_run_v2_service.orchestrator (min=1, max=3)
├── iam.tf                        # + google_service_account.orchestrator + IAM bindings
├── secrets.tf                    # + slack-bot-token secret

.github/workflows/
├── deploy-orchestrator.yml       # Build → push to Artifact Registry → deploy to Cloud Run
```

**Key decisions**:

- **Always-on** (`min_instance_count = 1`): orchestrator runs continuous polling loops (GitHub 5min, Notion 5min) and holds persistent Redis connections
- **Shared infra**: Same VPC, Cloud SQL, Redis/Memorystore, Artifact Registry, Secret Manager as other services
- **Own service account**: Least-privilege — Cloud SQL client, secret accessor for DB + GitHub + Notion + Slack bot token
- **New secret**: `slack-bot-token` (interactive Slack messages via `@slack/web-api`, distinct from the existing webhook-only secret)
- **Env vars**: `ORCHESTRATOR_MODE=shadow` (default), `DATABASE_URL`, `REDIS_URL`, `GITHUB_TOKEN`, `NOTION_API_KEY`, `SLACK_BOT_TOKEN`

### Wave D1: Monitoring & Observability

Add orchestrator-specific widgets to the existing `terraform/monitoring.tf` dashboard:

- Shadow decisions per minute
- Event processing rate (by source: GitHub/Notion/Slack)
- Queue depth over time
- Poll cycle duration
- Dispatch latency

Add alert policies:

- Poll failures (GitHub/Notion API errors)
- High queue depth (> 20 items for > 5 min)
- Dispatch errors (consecutive failures)

### Wave D2: Shadow Mode CI Integration

Add shadow mode tests to CI pipeline (`.github/workflows/test.yml`):

- Run `pnpm nx test:shadow orchestrator` alongside existing unit/integration tests
- Uses the same Postgres + Redis CI services already provisioned
- Golden event fixtures for regression testing

### Wave D3: Deploy Shadow

Deploy to production Cloud Run with `ORCHESTRATOR_MODE=shadow`:

1. Run DB migrations (7 tables)
2. Deploy container
3. Verify shadow_log is populated
4. Verify monitoring dashboard shows metrics

### Wave D4: Gradual Rollout

1. **First**: CodeRabbit triage (lowest risk, simplest flow)
2. **Then**: PR review flow (settle-then-act)
3. **Then**: New task pipeline (full lifecycle)
4. **Rollback**: Flip `ORCHESTRATOR_MODE=shadow` via env var (no redeployment needed)
