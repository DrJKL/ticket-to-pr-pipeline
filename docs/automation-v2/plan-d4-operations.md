# D4 Operations Plan: Orchestrator DI, Kill Switch, Cost Monitoring & Dashboard

## Overview

Wire up the Orchestrator class with real dependency injection, add operational controls (pause/resume/kill switch), cost monitoring (GCP + Amp), and dashboard UI for operations management.

## Architecture Decisions

1. **Pause state persisted in Redis** — not in-memory. Survives restarts, works across instances.
2. **Cloud Run maxInstances=1** — orchestrator is a singleton poller, no leader election needed.
3. **Dashboard → api-gateway → orchestrator** — centralize auth/CORS/rate-limiting in api-gateway. Add `/v1/orchestrator/*` proxy routes.
4. **Cost snapshots via scheduled job** — don't query BigQuery/CLI inline. A periodic job writes `cost_snapshots` table; `/api/costs` reads from it.
5. **Amp cost tracking** — track per-dispatch estimated costs from `skill_executions` table (already has duration data). Run `amp usage` via Cloud Scheduler job for balance snapshots.
6. **GCP cost tracking** — BigQuery Billing Export (standard approach). Dashboard queries precomputed snapshots.
7. **Per-pipeline pause granularity** — pause by workflow type (reviews, tickets, all) stored as Redis hash.

## Workstreams

### WS1: Orchestrator DI + Lifecycle (apps/orchestrator)

| Task | File                                     | Description                                                                           |
| ---- | ---------------------------------------- | ------------------------------------------------------------------------------------- |
| T1   | `src/deps.ts` + `src/deps.test.ts`       | Factory function `createOrchestratorDeps()` that wires real deps                      |
| T2   | `src/control.ts` + `src/control.test.ts` | `OrchestratorControl` class with Redis-backed pause/resume per workflow               |
| T3   | `src/server.ts` + `src/server.test.ts`   | Add `/api/status`, `/api/pause`, `/api/resume`, `/api/costs`, `/api/alerts` endpoints |
| T4   | `src/index.ts`                           | Wire Orchestrator + deps + control + graceful shutdown                                |
| T5   | `src/costs/cost-snapshot.ts` + test      | Cost snapshot service: reads from `cost_snapshots` + `skill_executions`               |
| T6   | `src/costs/cost-alerting.ts` + test      | Cost spike detection: daily > 2x 7-day avg AND > absolute threshold                   |

### WS2: API Gateway Proxy (apps/api-gateway)

| Task | File                                | Description                                                        |
| ---- | ----------------------------------- | ------------------------------------------------------------------ |
| T7   | `src/routes/orchestrator.ts` + test | Proxy routes `/v1/orchestrator/*` → orchestrator Cloud Run service |
| T8   | `src/routes/public.ts`              | Add `/public/orchestrator/status` (read-only, no auth)             |

### WS3: Dashboard UI (apps/dashboard)

| Task | File                                             | Description                                       |
| ---- | ------------------------------------------------ | ------------------------------------------------- |
| T9   | `src/router.ts`                                  | Add `/operations` route                           |
| T10  | `src/views/OperationsView.vue` + test            | Operations page layout with tabs                  |
| T11  | `src/components/OrchestratorControls.vue` + test | Pause/resume per workflow, mode indicator, status |
| T12  | `src/components/CostDashboard.vue` + test        | GCP + Amp cost panels with daily trends           |
| T13  | `src/components/AlertBanner.vue` + test          | Cost spike alert banner                           |
| T14  | `src/lib/api/orchestrator.ts` + test             | API client for orchestrator endpoints             |

### WS4: Infrastructure & Docs

| Task | File                                         | Description                                               |
| ---- | -------------------------------------------- | --------------------------------------------------------- |
| T15  | `db/migrations/`                             | `cost_snapshots` table migration                          |
| T16  | `docs/automation-v2/runbook-orchestrator.md` | Update runbook with pause/resume, rollback, cost alerting |
| T17  | `docs/automation-v2/todo.md`                 | Update with D4 tasks                                      |

## Rollback Criteria

1. **Kill switch**: Set Redis key `orchestrator:paused:all = true` OR env var `ORCHESTRATOR_MODE=shadow`
2. **Manual override**: Direct Redis CLI `SET orchestrator:paused:all true`
3. **Cloud Run rollback**: `gcloud run services update-traffic orchestrator --to-revisions=PREVIOUS`
4. **Trigger conditions**: Cost spike >$50/day, dispatch failure rate >30%, unrecoverable crash loop

## Execution Order

1. T15 (DB migration) — no deps
2. T2 (OrchestratorControl) — needs Redis, tested standalone
3. T5, T6 (cost services) — need DB, tested standalone
4. T1 (deps factory) — needs all above
5. T3 (server endpoints) — needs control + costs
6. T4 (index.ts wiring) — needs everything
7. T7, T8 (api-gateway proxy) — parallel with above
8. T14 (dashboard API client) — parallel
9. T9-T13 (dashboard UI) — needs API client
10. T16, T17 (docs) — last
