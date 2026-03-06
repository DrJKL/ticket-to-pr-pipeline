# Automation V2 — TODO

## Phase: Brainstorming & Ideation ✅

- [x] Audit current pipeline, skills, fleet, and daily workflow
- [x] Identify biggest time sinks (dispatch + pipeline shepherding, PR babysitting, reviews)
- [x] Decide trust model: autopilot with 1 gate (plan approval)
- [x] Decide post-PR loop: batched 20-min cycles, max 3, then escalate
- [x] Decide review flow: settle 30 min + pre-review + Slack findings
- [x] Decide human interface: hybrid Slack Block Kit + session deeplinks
- [x] ADR 001: Orchestration Model
- [x] Decide orchestrator architecture: hybrid (deterministic code + agent workers)
- [x] Generate comprehensive feature list: 39 features across P0/P1/P2
- [x] Decide event model: GitHub poll (5min) + Notion poll (5min) + Slack webhook
- [x] Design agent compliance: wrapper scripts + orchestrator verification
- [x] Decide branch naming: deterministic by orchestrator
- [x] Decide multi-repo: worktree-utils / wt-multi-new
- [x] Decide analytics: skill/script perf tracking, cycle times, cost, weekly retro
- [x] Decide SLA: import from comfy-kpi

## Phase: TDD Design ✅

- [x] Define test categories (unit, integration, e2e, shadow-mode)
- [x] Write test specs for event layer (GitHub poller, Notion poller, Slack webhook, event router)
- [x] Write test specs for orchestrator (priority queue, state machine, dispatch engine)
- [x] Write test specs for wrapper scripts (API writes, verification)
- [x] Write test specs for timer manager (settle timers, maintenance timers, retry timers)
- [x] Write test specs for maintenance loop (batched checks, escalation, bundled push)
- [x] Write test specs for Slack interface (Block Kit messages, interactivity, thread-per-PR)
- [x] Write test specs for resilience (checkpointing, recovery, idempotency, saga pattern)
- [x] Write test specs for analytics (cycle time, skill perf, cost tracking, failure patterns)
- [x] Define integration test boundaries and test infrastructure
- [x] Design shadow mode as testing strategy
- [x] Define DB schema extensions (pipeline_runs, checkpoints, maintenance_state, review_state, shadow_log, skill_executions, cycle_time_phases)
- [x] Define build order (test-first, 22-step sequence)
- [x] Total test count: 344 tests (302 unit, 20 integration, 9 e2e, 13 shadow)

## Phase: Implementation Planning ✅

- [x] Create detailed implementation plan with test-first approach
- [x] PR splitting strategy: 6 waves, feature branches into main per wave
- [x] Determine build order: Wave 0 (scaffold) → Wave 1 (6 pure logic) → Wave 2 (5 adapters) → Wave 3 (4 composition) → Wave 4 (2 workflows) → Wave 5 (1 integration)
- [x] Maximize parallelism: 6 concurrent agents max, ~5h wall clock vs ~15h sequential (3x speedup)
- [x] Define file ownership per task (no conflicts within a wave)
- [x] Agent dispatch cheatsheet and prompt template

## Phase: Implementation ✅

- [x] Wave 0: Scaffold orchestrator app + shared types + DB migrations (T0)
- [x] Wave 1: Priority Queue (T1), State Machine (T2), Timer Manager (T3), Event Router (T4), Message Builder (T5), Analytics (T6)
- [x] Wave 2: GitHub Poller (T7), Notion Poller (T8), Slack Webhook (T9), Slack Service (T10), Verification Engine (T11)
- [x] Wave 3: Wrapper Generator (T12), Dispatch Engine (T13), Checkpoint Manager (T14), Saga Coordinator (T15)
- [x] Wave 4: Maintenance Loop (T16), Review Flow (T17)
- [x] Wave 5: Orchestrator + E2E + Shadow Mode (T18)

**Total: 22 modules, 962 tests (all passing), 8 DB migrations. Coverage: 100% statements, 100% functions, 100% lines, 95.89% branches.**

## Phase: Validation & Deployment ← CURRENT

### Wave D0: Containerization & Infra (Dockerfile + Terraform + Nx) ✅

- [x] Create `apps/orchestrator/Dockerfile` (multi-stage pnpm build, follows api-gateway pattern)
- [x] Add `google_cloud_run_v2_service.orchestrator` to `terraform/cloud-run.tf` (min 1 / max 3 instances, always-on for polling)
- [x] Add `google_service_account.orchestrator` + IAM bindings to `terraform/iam.tf` (Cloud SQL, Secret Manager, Redis)
- [x] Add `slack-bot-token` secret to `terraform/secrets.tf` (orchestrator uses `@slack/web-api`, not just webhooks)
- [x] Add secret accessor IAM for orchestrator service account
- [x] Add Nx `docker-build` and `deploy` targets to orchestrator `package.json`
- [x] Add `deploy-orchestrator.yml` GitHub Actions workflow (build → push to Artifact Registry → deploy to Cloud Run)
- [x] Verify `pnpm nx build orchestrator` produces valid dist
- [x] Verify Docker build succeeds locally

### Wave D1: Monitoring & Observability ✅

- [x] Add orchestrator-specific widgets to `terraform/monitoring.tf` dashboard (shadow decisions, event counts, queue depth, instance count)
- [x] Add orchestrator log-based metrics (event processing rate, dispatch latency, shadow decisions/min)
- [x] Add orchestrator-specific alert policies (poll failures, high queue depth, dispatch errors)
- [x] Verify structured logging flows to Cloud Logging with correct service label

### Wave D2: Shadow Mode CI Integration ✅

- [x] Add shadow mode test step to `.github/workflows/test.yml` (run orchestrator shadow tests against recorded events)
- [x] Create golden event fixtures for CI regression testing (10 fixture sequences, 15 regression tests)
- [x] Verify shadow tests pass in CI with Postgres + Redis services (28 total shadow tests passing)

### Wave D3: Deploy Shadow ✅

- [x] Revert/rollback runbook created and reviewed (`docs/automation-v2/runbook-orchestrator.md`)
- [x] Create orchestrator HTTP server with health/ready endpoints (Hono, 12 tests)
- [x] Deploy orchestrator to Cloud Run with `ORCHESTRATOR_MODE=shadow`
- [x] Run DB migrations — 7 orchestrator tables + 3 pending (8 → 15 tables in production)
- [x] Build and push Docker image to Artifact Registry (`pipeline-workers/orchestrator`)
- [x] Create service account (`orchestrator-dev`) with Cloud SQL + Secret Manager IAM
- [x] Verify health check: `{"status":"ok","mode":"shadow"}`
- [x] Verify all 5 Cloud Run services running (no impact on existing 4)

### Wave D4: Gradual Rollout ← CURRENT

- [x] Create OrchestratorControl (Redis-backed pause/resume per workflow) with 20 tests
- [x] Create CostSnapshotService (GCP/Amp/dispatch cost tracking) with 14 tests
- [x] Create CostAlerting (spike detection, balance alerts, cooldown dedup) with 15 tests
- [x] Create cost_snapshots + orchestrator_control DB migration
- [x] Add orchestrator API endpoints (/api/status, /api/pause, /api/resume, /api/costs, /api/alerts) with 15 tests
- [x] Create deps.ts factory for real dependency injection
- [x] Wire up index.ts with control, costs, alerting + graceful shutdown
- [x] Create Dashboard Operations page (Vue 3): OrchestratorControls, CostDashboard, AlertBanner
- [x] Create dashboard API client for orchestrator endpoints
- [x] Add /operations route with nav link from main dashboard
- [x] Define rollout criteria: code reviews + newly assigned Notion tickets go live first
- [x] Define rollback criteria and kill switch: Redis-backed pause, env var flip, Cloud Run revision rollback
- [x] Add api-gateway proxy routes for orchestrator endpoints (/v1/orchestrator/\*) with 10 tests
- [x] Add public /orchestrator/status endpoint for unauthenticated health checks
- [x] Add ORCHESTRATOR_INTERNAL_URL env var to api-gateway Terraform config
- [x] Wire up full Orchestrator DI in index.ts for live mode (Octokit, Notion, Slack, Redis)
- [x] Switch first workflows to `ORCHESTRATOR_MODE=live` (code reviews + tickets) in Terraform
- [x] **Pre-deployment validation checklist:**
  - [x] Local E2E smoke test: 15 tests covering full gateway → orchestrator proxy chain (e2e-proxy.test.ts)
  - [x] Dashboard integration: verified `/v1/orchestrator/*` proxy routes with auth (status, costs, alerts, pause, resume)
  - [x] Kill switch E2E: 5-step pause → verify → resume → verify sequence test + per-workflow pause
  - [x] Live mode boot test: 3 tests verifying shadow/live DI wiring (index.boot.test.ts)
  - [x] Terraform plan review: `terraform validate` passes, 2 changes (ORCHESTRATOR_INTERNAL_URL + mode=live)
  - [x] Staged deployment: validate-deployment.sh script created for post-deploy verification
  - [x] Rollback dry-run: 8 tests covering all 3 rollback mechanisms (rollback.test.ts)
- [ ] Monitor for 48h, verify decisions match expectations
- [ ] Expand to additional workflows

### Completed

- [x] Documentation updates across repo (README, CONTRIBUTING, runbook, etc.) — PR #54

## ADRs

- [x] ADR 001: Orchestration Model (single gate, batched loops, hybrid Slack)
- [x] ADR 002: Hybrid Orchestrator Architecture (deterministic code + agent workers)
- [x] ADR 003: Event Detection via Polling (no webhooks)
- [x] ADR 004: Agent Compliance Enforcement (wrapper scripts + verification)
- [x] ADR 005: Slack as Primary Human Interface (Block Kit + deeplinks)
- [x] ADR 006: Post-PR Batched Maintenance Loop
- [x] ADR 007: Settle-Then-Act Pattern for Reviews
- [x] ADR 008: Deterministic Branch Naming
- [x] ADR 009: Resilience via Saga Pattern and Checkpointing

## Parking Lot

- Max settle timer cap (4 hours?) for PRs that never stop receiving commits
- Worker affinity (same worker for same repo) — only if easy to implement
- Review SLA tracker — check comfy-kpi for prior art before building
- Auto-branch naming needs skill updates across all 23 skills
- Shadow mode doubles as CI testing strategy (ADR 027 in dry-run mode)
- GitHub issue auto-generation from TODOs/linter warnings (F38) — needs scoping
