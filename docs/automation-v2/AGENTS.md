# Automation V2 — Agent Instructions

This folder contains all design artifacts for the "Automation V2" project — the effort to remove human-in-the-loop bottlenecks from the ticket-to-PR pipeline.

## What This Project Is About

The pipeline infrastructure, agent fleet, and skills already exist. The orchestrator (`apps/orchestrator/`) provides **autonomous orchestration** — replacing the human as the glue between events, decisions, and dispatches.

**Status:** Implementation complete (364 tests across unit/integration/e2e/shadow). Currently in shadow mode validation.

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
- **Orchestrator state**: Implementation complete, shadow mode validation
- **Architecture**: Deterministic code orchestrator + short-lived agent workers (ADR 002)
- **Human gate**: Plan approval via Slack only (ADR 001)
- **DB tables**: pipeline_runs, pipeline_checkpoints, maintenance_state, review_state, shadow_log, skill_executions, cycle_time_phases

## When Working Here

1. Always update `todo.md` when completing or adding tasks
2. Create ADRs for significant design decisions (9 exist)
3. Dump research findings into `context-dumps/`
4. Keep brainstorming artifacts in `brainstorm/`
5. Reference existing skills in `../../skills/` — don't duplicate their logic
6. Use mock factories from `@pipeline/shared/orchestrator-test-utils` for test code
7. Run `pnpm nx test orchestrator` to verify changes don't break existing tests
