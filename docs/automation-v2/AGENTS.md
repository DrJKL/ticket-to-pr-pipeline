# Automation V2 — Agent Instructions

This folder contains all design artifacts for the "Automation V2" project — the effort to remove human-in-the-loop bottlenecks from the ticket-to-PR pipeline.

## What This Project Is About

The pipeline infrastructure, agent fleet, and skills already exist. The orchestrator (`apps/orchestrator/`) provides **autonomous orchestration** — replacing the human as the glue between events, decisions, and dispatches.

**Status:** Implementation complete (364 tests across unit/integration/e2e/shadow). Currently in **Validation & Deployment** phase — containerizing, adding Terraform infra, and preparing for shadow mode deployment to GCP.

## Folder Structure

```
docs/automation-v2/
├── AGENTS.md                  # This file — agent instructions
├── architecture-overview.md   # System diagrams and workflow flows
├── implementation-plan.md     # 6-wave parallel build plan (19 tasks)
├── tdd-design.md              # Test-driven design specs (364 tests)
├── todo.md                    # Task tracking (implementation complete)
├── adr/                       # 9 Architecture Decision Records
│   ├── 001-orchestration-model.md
│   ├── 002-hybrid-orchestrator-architecture.md
│   ├── 003-event-detection-polling.md
│   ├── 004-agent-compliance-enforcement.md
│   ├── 005-slack-human-interface.md
│   ├── 006-post-pr-batched-maintenance.md
│   ├── 007-settle-then-act-reviews.md
│   ├── 008-deterministic-branch-naming.md
│   └── 009-resilience-saga-pattern.md
├── brainstorm/                # Brainstorming artifacts and feature lists
│   ├── decisions-log.md
│   └── feature-list.md
├── context-dumps/             # Raw context from audits and research
│   └── current-workflow-audit.md
└── reference/                 # External research, articles, prior art
```

## Source Code

The orchestrator implementation lives in:

- **App:** `apps/orchestrator/` — `@pipeline/orchestrator` package
  - `src/analytics/` — Cycle time, skill perf, cost tracking
  - `src/dispatch/` — Worker selection and skill dispatch
  - `src/events/` — GitHub/Notion pollers, Slack webhook, event router
  - `src/maintenance/` — PR maintenance loop (conflict, CI, review checks)
  - `src/queue/` — Priority queue (reviews > PR fixes > new tasks)
  - `src/resilience/` — Checkpointing, saga coordinator, recovery
  - `src/reviews/` — Review flow with settle-then-act pattern
  - `src/slack/` — Block Kit message builder, Slack service
  - `src/state/` — Pipeline/review/maintenance state machines
  - `src/timers/` — Settle timers, maintenance timers, retry timers
  - `src/verification/` — Post-dispatch state verification
  - `src/wrappers/` — Wrapper script generator for agent compliance
- **Shared types:** `packages/shared/src/orchestrator-types.ts` (18 types/interfaces)
- **Test utilities:** `packages/shared/src/orchestrator-test-utils.ts` (17 mock factories)
- **DB migrations:** `db/migrations/20260305*` (7 tables)

## Key Context

- **Pipeline repo**: ticket-to-pr-pipeline (this repo)
- **Fleet repo**: amp-fleet (sibling repo)
- **Skills**: 23 skills in `skills/` directory
- **Orchestrator state**: Implementation complete, Validation & Deployment phase (Wave D0–D4)
- **Architecture**: Deterministic code orchestrator + short-lived agent workers (ADR 002)
- **Human gate**: Plan approval via Slack only (ADR 001)
- **DB tables**: pipeline_runs, pipeline_checkpoints, maintenance_state, review_state, shadow_log, skill_executions, cycle_time_phases

## Deployment Architecture

The orchestrator deploys as its own Cloud Run service alongside the existing 4 services (api-gateway, pr-checker, notion-sync, retry-worker).

- **Cloud Run**: `min_instance_count = 1` (always-on for polling loops), `max_instance_count = 3`
- **Shared infra**: Same VPC, Cloud SQL instance, Redis/Memorystore, Artifact Registry, Secret Manager
- **Own service account**: `orchestrator-{env}` with least-privilege IAM (Cloud SQL client, secret accessor for DB + GitHub + Notion + Slack bot token)
- **New secret**: `slack-bot-token` (orchestrator uses `@slack/web-api` for interactive messages, not just webhooks)
- **Env vars**: `ORCHESTRATOR_MODE=shadow` (default), `DATABASE_URL`, `REDIS_URL`, `GITHUB_TOKEN`, `NOTION_API_KEY`, `SLACK_BOT_TOKEN`
- **Nx targets**: `build`, `docker-build`, `deploy` (consistent with other apps)
- **CI**: `deploy-orchestrator.yml` (build → push to Artifact Registry → deploy to Cloud Run)

Key difference from other services: the orchestrator is a **long-running poller** (GitHub 5min, Notion 5min) with persistent Redis connections, not a request-driven worker. It still exposes HTTP via Hono for health checks and Slack webhook interactivity.

## When Working Here

1. Always update `todo.md` when completing or adding tasks
2. Create ADRs for significant design decisions (9 exist)
3. Dump research findings into `context-dumps/`
4. Keep brainstorming artifacts in `brainstorm/`
5. Reference existing skills in `../../skills/` — don't duplicate their logic
6. Use mock factories from `@pipeline/shared/orchestrator-test-utils` for test code
7. Run `pnpm nx test orchestrator` to verify changes don't break existing tests

## Testing Philosophies

This project targets **100% code coverage** with extreme thoroughness. Every possible edge case, error path, and boundary condition must be tested.

### Core Principles

1. **TDD Always**: Write tests first, watch them fail, then implement. Red-Green-Refactor cycle.
2. **100% Coverage**: Every line, branch, and function must be covered. No exceptions.
3. **Test Categories**:
   - **Unit tests** (`src/**/*.test.ts`): Pure logic, no I/O, fast (< 5ms each)
   - **Integration tests** (`tests/integration/`): Real DB/Redis, test module boundaries
   - **E2E tests** (`tests/e2e/`): Full orchestrator lifecycle with real dependencies
   - **Shadow tests** (`tests/shadow/`): Regression tests using golden event fixtures
4. **Edge Case Creativity**: Go beyond happy paths. Test:
   - Null/undefined/empty inputs
   - Maximum/minimum values and boundary conditions
   - Concurrent operations and race conditions
   - Error cascades and partial failures
   - Recovery after crashes
   - Idempotency under duplicate events
   - State machine invalid transitions
   - Timer edge cases (expiry, cancellation, overlap)
   - Queue overflow and priority inversion
5. **Mock Factory Pattern**: Use `@pipeline/shared/orchestrator-test-utils` for consistent mock creation across all test files
6. **Golden Fixture Regression**: Record real-world event sequences as fixtures, replay in CI to catch regressions
7. **Shadow Mode as Test Strategy**: The shadow mode itself is a testing strategy — the orchestrator runs against real events but only logs decisions without acting
8. **Deterministic Tests**: No flaky tests. Use fake timers, deterministic IDs, and controlled async flows
9. **Test Isolation**: Each test must be independent. No shared mutable state between tests.
10. **Descriptive Test Names**: Use `it('should reject duplicate events with same idempotency key')` not `it('works')`

### Test Commands

```bash
pnpm nx test orchestrator              # Unit tests (342 tests)
pnpm nx run @pipeline/orchestrator:test:integration  # Integration tests
pnpm nx run @pipeline/orchestrator:test:e2e          # E2E tests
pnpm nx run @pipeline/orchestrator:test:shadow       # Shadow mode tests
```

### Coverage Requirements

- Statements: 100%
- Branches: 100%
- Functions: 100%
- Lines: 100%
