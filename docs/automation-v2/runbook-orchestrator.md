# Orchestrator Deployment & Rollback Runbook

> **Service:** `orchestrator` (Cloud Run)
> **Project:** `ticket-pipeline-486202`
> **Region:** `us-central1`
> **Image:** `us-central1-docker.pkg.dev/ticket-pipeline-486202/pipeline-workers/orchestrator`
> **Service Account:** `orchestrator-dev`
> **Initial Mode:** `ORCHESTRATOR_MODE=shadow` (observe-only, no side effects)

---

## 1. Pre-Deployment Checklist

- [ ] All tests pass: `pnpm nx test orchestrator` (unit + integration)
- [ ] Shadow mode tests pass: `pnpm nx test:shadow orchestrator`
- [ ] Docker image builds locally: `docker build -f apps/orchestrator/Dockerfile -t orchestrator:local .`
- [ ] Terraform plan shows only expected changes: `terraform plan` (new Cloud Run service, IAM, monitoring)
- [ ] Required secrets exist in GCP Secret Manager:
  - `database-url`
  - `github-token`
  - `notion-api-key`
  - `slack-bot-token`
- [ ] `ORCHESTRATOR_MODE=shadow` is set in `terraform/cloud-run.tf` (line 406)
- [ ] Note current Cloud SQL active connection count baseline (Cloud Monitoring → Cloud SQL → Active Connections)
- [ ] Note current Redis connection count baseline
- [ ] Existing services unaffected: `api-gateway`, `pr-checker`, `notion-sync`, `retry-worker` are NOT touched

---

## 2. Deployment Steps (Wave D3: Shadow Deploy)

### Step 1: Run DB Migrations

The orchestrator adds 7 new tables (does NOT modify existing tables):

| Migration        | Table                  |
| ---------------- | ---------------------- |
| `20260305000001` | `pipeline_runs`        |
| `20260305000002` | `pipeline_checkpoints` |
| `20260305000003` | `maintenance_state`    |
| `20260305000004` | `review_state`         |
| `20260305000005` | `shadow_log`           |
| `20260305000006` | `skill_executions`     |
| `20260305000007` | `cycle_time_phases`    |

```bash
# Connect via Cloud SQL Auth Proxy or use the production DATABASE_URL
dbmate --url "$DATABASE_URL" up
```

Verify migrations applied:

```bash
psql "$DATABASE_URL" -c "\dt pipeline_runs; \dt shadow_log; \dt cycle_time_phases;"
```

### Step 2: Build and Push Image

**Option A: Via GitHub Actions (preferred)**

Push to `main` with changes in `apps/orchestrator/` or manually trigger:

```bash
gh workflow run deploy-orchestrator.yml
```

**Option B: Manual build and push**

```bash
IMAGE="us-central1-docker.pkg.dev/ticket-pipeline-486202/pipeline-workers/orchestrator"

docker build -f apps/orchestrator/Dockerfile \
  -t "$IMAGE:$(git rev-parse HEAD)" \
  -t "$IMAGE:latest" \
  .

docker push "$IMAGE:$(git rev-parse HEAD)"
docker push "$IMAGE:latest"
```

### Step 3: Deploy to Cloud Run

If not using GitHub Actions:

```bash
gcloud run deploy orchestrator \
  --image="us-central1-docker.pkg.dev/ticket-pipeline-486202/pipeline-workers/orchestrator:latest" \
  --region=us-central1 \
  --project=ticket-pipeline-486202
```

Or apply Terraform:

```bash
cd terraform && terraform apply
```

### Step 4: Verify Health Check

```bash
# Get the service URL
SERVICE_URL=$(gcloud run services describe orchestrator --region=us-central1 --format='value(status.url)')

# Check health endpoint
curl -s "$SERVICE_URL/health" | jq .
```

Expected: `200 OK` with health status.

### Step 5: Verify Startup Logs

```bash
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator" AND "Orchestrator starting"' \
  --limit=5 --format=json --project=ticket-pipeline-486202
```

Expected: Log entries showing `Orchestrator starting` with `mode=shadow`.

### Step 6: Verify Shadow Log Population

Wait 5–10 minutes (one or two poll cycles), then:

```bash
psql "$DATABASE_URL" -c "SELECT COUNT(*) FROM shadow_log;"
psql "$DATABASE_URL" -c "SELECT action_type, COUNT(*) FROM shadow_log GROUP BY action_type ORDER BY count DESC;"
```

Expected: Row count > 0, showing the orchestrator is observing events and logging decisions.

### Step 7: Monitor Dashboard (15 min)

Open **Cloud Monitoring → Dashboards → "Ticket Pipeline"** and verify:

- Orchestrator instance count = 1
- Event processing rate > 0
- Shadow decisions/min > 0
- No error spikes
- Cloud SQL active connections increased by 1–3 (not more)
- Redis connections increased by 1–3 (not more)

---

## 3. Rollback Procedures

> **Key principle:** The orchestrator is a standalone NEW service. No other services depend on it. Rollback is always safe and has zero impact on existing pipeline services.

### Scenario A: Orchestrator Not Starting (Crash Loop)

**Symptoms:** Service keeps restarting, health check fails, logs show repeated startup errors.

```bash
# Option 1: Scale to zero (keeps service definition, easy to restart later)
gcloud run services update orchestrator \
  --min-instances=0 --max-instances=0 \
  --region=us-central1

# Option 2: Delete entirely
gcloud run services delete orchestrator \
  --region=us-central1 --quiet
```

**Impact:** None — no other service depends on the orchestrator.

**Next steps:** Check logs for root cause, fix, redeploy.

### Scenario B: Orchestrator Causing High DB Load

**Symptoms:** Cloud SQL CPU/connection spikes, existing services (`api-gateway`, `pr-checker`, etc.) slow down.

```bash
# 1. Scale orchestrator to zero immediately
gcloud run services update orchestrator \
  --min-instances=0 --max-instances=0 \
  --region=us-central1

# 2. Verify connections returning to baseline
# Cloud Monitoring → Cloud SQL → Active Connections

# 3. Investigate query patterns
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator" AND severity>=WARNING' \
  --limit=100 --format=json
```

**Next steps:** Check for missing indexes, runaway queries, or connection pool misconfiguration. The 7 new tables have their own indexes (migration `20260305000001` through `20260305000007`). Existing tables are not modified.

### Scenario C: Orchestrator in Live Mode Causing Unwanted Actions

**Symptoms:** Orchestrator is creating PRs, posting Slack messages, or modifying Notion when it shouldn't.

```bash
# Flip to shadow mode — instant, no redeployment needed
gcloud run services update orchestrator \
  --set-env-vars ORCHESTRATOR_MODE=shadow \
  --region=us-central1
```

**How it works:** Cloud Run creates a new revision with the updated env var. Traffic shifts within seconds. The orchestrator switches to observe-only mode — all actions are logged to `shadow_log` instead of executed.

**Verify:**

```bash
# Confirm shadow_log entries resume (live actions stop)
psql "$DATABASE_URL" -c "SELECT * FROM shadow_log ORDER BY created_at DESC LIMIT 5;"
```

### Scenario D: Full Removal of Orchestrator

If you need to completely remove the orchestrator and all its data:

```bash
# 1. Scale to zero or delete the Cloud Run service
gcloud run services delete orchestrator --region=us-central1 --quiet
```

```sql
-- 2. Drop the 7 new tables (order matters for foreign keys)
DROP TABLE IF EXISTS shadow_log CASCADE;
DROP TABLE IF EXISTS cycle_time_phases CASCADE;
DROP TABLE IF EXISTS skill_executions CASCADE;
DROP TABLE IF EXISTS maintenance_state CASCADE;
DROP TABLE IF EXISTS review_state CASCADE;
DROP TABLE IF EXISTS pipeline_checkpoints CASCADE;
DROP TABLE IF EXISTS pipeline_runs CASCADE;
```

Or use dbmate to roll back migrations in reverse order:

```bash
# Roll back all 7 orchestrator migrations
dbmate --url "$DATABASE_URL" rollback  # repeat 7 times
```

```bash
# 3. Remove Terraform resources (optional — inactive resources cost nothing)
# Delete the orchestrator blocks from terraform/cloud-run.tf, iam.tf, monitoring.tf
# Then: terraform apply

# 4. Disable the deploy workflow (comment out push trigger)
# In .github/workflows/deploy-orchestrator.yml, remove the push trigger
```

**Impact:** None on existing services. The 7 tables are independent and have no foreign keys into existing tables (only `pipeline_runs.ticket_id` references `tickets.id`, and dropping with CASCADE handles this).

---

## 4. Kill Switch

The fastest way to stop the orchestrator from taking any real action:

```bash
gcloud run services update orchestrator \
  --set-env-vars ORCHESTRATOR_MODE=shadow \
  --region=us-central1
```

| Property         | Detail                                                                               |
| ---------------- | ------------------------------------------------------------------------------------ |
| **Mechanism**    | Environment variable `ORCHESTRATOR_MODE=shadow`                                      |
| **Effect**       | All real actions (GitHub, Notion, Slack writes) are replaced with shadow log entries |
| **Latency**      | Takes effect on next request (seconds for Cloud Run new revision)                    |
| **Reversible**   | Yes — set `ORCHESTRATOR_MODE=live` to re-enable                                      |
| **Side effects** | None — shadow mode is the default and designed operational state                     |

---

## 5. Monitoring & Verification

### Dashboard

**Cloud Monitoring → Dashboards → "Ticket Pipeline"**

### Key Metrics to Watch

| Metric                       | Expected (Shadow Mode) | Alert Threshold   |
| ---------------------------- | ---------------------- | ----------------- |
| Cloud SQL active connections | Baseline + 1–3         | Baseline + 10     |
| Redis connections            | Baseline + 1–3         | Baseline + 10     |
| Orchestrator instance count  | 1                      | > 3               |
| `shadow_log` row count       | Growing steadily       | Flat for > 30 min |
| Orchestrator error rate      | 0                      | > 0               |
| Event processing rate        | > 0 events/5min        | 0 for > 15 min    |
| Dispatch latency             | N/A in shadow          | > 30s             |

### Log Queries

```bash
# All orchestrator logs
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator"' \
  --limit=50 --format=json

# Errors only
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator" AND severity>=ERROR' \
  --limit=20 --format=json

# Shadow decisions
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator" AND jsonPayload.type="shadow_decision"' \
  --limit=20 --format=json
```

### Cloud Logging Filter (for console)

```
resource.type="cloud_run_revision"
resource.labels.service_name="orchestrator"
```

---

## 6. Useful Commands

```bash
# ─── Service Status ───────────────────────────────────────────────
gcloud run services describe orchestrator --region=us-central1

# ─── View Recent Logs ─────────────────────────────────────────────
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="orchestrator"' \
  --limit=50 --format=json

# ─── Check Shadow Log ─────────────────────────────────────────────
psql "$DATABASE_URL" -c "SELECT COUNT(*) FROM shadow_log;"
psql "$DATABASE_URL" -c "SELECT action_type, COUNT(*) FROM shadow_log GROUP BY action_type ORDER BY count DESC;"
psql "$DATABASE_URL" -c "SELECT * FROM shadow_log ORDER BY created_at DESC LIMIT 10;"

# ─── Check Pipeline Runs ──────────────────────────────────────────
psql "$DATABASE_URL" -c "SELECT state, COUNT(*) FROM pipeline_runs GROUP BY state;"

# ─── Scale to Zero (Emergency) ────────────────────────────────────
gcloud run services update orchestrator \
  --min-instances=0 --max-instances=0 \
  --region=us-central1

# ─── Flip to Shadow Mode (Kill Switch) ────────────────────────────
gcloud run services update orchestrator \
  --set-env-vars ORCHESTRATOR_MODE=shadow \
  --region=us-central1

# ─── Flip to Live Mode ────────────────────────────────────────────
gcloud run services update orchestrator \
  --set-env-vars ORCHESTRATOR_MODE=live \
  --region=us-central1

# ─── Full Delete ───────────────────────────────────────────────────
gcloud run services delete orchestrator --region=us-central1 --quiet

# ─── Check Revisions ──────────────────────────────────────────────
gcloud run revisions list --service=orchestrator --region=us-central1

# ─── Roll Back to Previous Revision ───────────────────────────────
gcloud run services update-traffic orchestrator \
  --to-revisions=REVISION_NAME=100 \
  --region=us-central1

# ─── DB Migration Status ──────────────────────────────────────────
dbmate --url "$DATABASE_URL" status
```

---

## 7. Contact & Escalation

| Level                | Action                                                                       |
| -------------------- | ---------------------------------------------------------------------------- |
| **First**            | Check Cloud Monitoring dashboard for alerts                                  |
| **Automatic**        | Alert policies in `terraform/monitoring.tf` fire to Slack (#pipeline-alerts) |
| **Shadow mode**      | No notification needed — safe to flip anytime                                |
| **Live mode issues** | Flip to shadow immediately, then investigate                                 |
| **DB issues**        | Scale orchestrator to 0, check Cloud SQL metrics                             |

No other team members need to be notified for shadow mode changes. The orchestrator is fully independent of existing services.

---

## Appendix: Architecture Quick Reference

```
Event Sources (GitHub/Notion/Slack polling)
        │
        ▼
┌──────────────────────┐
│   ORCHESTRATOR       │  ← Cloud Run (1–3 instances)
│                      │
│  Event Router        │  ← Classifies events → workflows
│  Priority Queue      │  ← Reviews > PR fixes > New tasks
│  State Machine       │  ← Ticket/review/maintenance lifecycle
│  Dispatch Engine     │  ← Picks worker, generates branch, invokes agent
│  Verification Engine │  ← Confirms API state transitions
│                      │
│  Mode: shadow/live   │  ← Kill switch
└──────────┬───────────┘
           │
    ┌──────┴──────┐
    ▼             ▼
Cloud SQL      Redis
(7 new tables) (cache/queues)
```

**New tables:** `pipeline_runs`, `pipeline_checkpoints`, `maintenance_state`, `review_state`, `shadow_log`, `skill_executions`, `cycle_time_phases`, `cost_snapshots`, `orchestrator_control`

**Existing services (unaffected):** `api-gateway`, `pr-checker`, `notion-sync`, `retry-worker`

---

## 9. Kill Switch & Pause/Resume

### Dashboard Kill Switch (Recommended)

The Operations page at `/operations` provides a UI kill switch:

- **Global Kill Switch**: Pauses all orchestrator activity (polling, dispatch, event processing)
- **Per-Workflow Pause**: Independently pause `reviews` or `tickets` pipelines
- **Cost Alerts**: Automatic alerting when daily cost > $50 or Amp balance < $50

### Manual Kill Switch (Emergency)

If the dashboard is unreachable, use these methods:

**Option 1: API endpoint**

```bash
# Pause all workflows
curl -X POST https://orchestrator-856475788601.us-central1.run.app/api/pause \
  -H 'Content-Type: application/json' \
  -d '{"workflow": "all", "actor": "manual", "reason": "emergency"}'
```

**Option 2: Environment variable**

```bash
# Switch to shadow mode (observe-only)
gcloud run services update orchestrator \
  --region us-central1 \
  --update-env-vars ORCHESTRATOR_MODE=shadow
```

**Option 3: Cloud Run revision rollback**

```bash
# Roll back to previous revision
gcloud run services update-traffic orchestrator \
  --region us-central1 \
  --to-revisions=PREVIOUS
```

**Option 4: Scale to zero**

```bash
# Emergency: stop all instances
gcloud run services update orchestrator \
  --region us-central1 \
  --min-instances=0 --max-instances=0
```

### Rollback Criteria

Trigger a rollback if any of these conditions are met:

| Condition             | Threshold                    | Action                  |
| --------------------- | ---------------------------- | ----------------------- |
| Daily cost spike      | > $50/day AND > 2x 7-day avg | Pause all, investigate  |
| Dispatch failure rate | > 30% over 1 hour            | Pause affected workflow |
| Crash loop            | > 3 restarts in 10 min       | Revert to shadow mode   |
| Queue depth           | > 100 events                 | Pause ingestion         |
| Amp balance           | < $20 remaining              | Pause all dispatches    |

### Resuming After Pause

```bash
# Resume via API
curl -X POST https://orchestrator-856475788601.us-central1.run.app/api/resume \
  -H 'Content-Type: application/json' \
  -d '{"workflow": "all", "actor": "manual", "reason": "issue resolved"}'

# Verify status
curl https://orchestrator-856475788601.us-central1.run.app/api/status
```

---

## 10. Cost Monitoring

### Cost Sources

| Source                      | Tracking Method                                |
| --------------------------- | ---------------------------------------------- |
| GCP (Cloud Run, SQL, Redis) | BigQuery Billing Export → cost_snapshots table |
| Amp (AI agent usage)        | `amp usage` CLI → cost_snapshots table         |
| Dispatch (agent execution)  | skill_executions.duration_ms × $0.01/min       |

### Dashboard

The `/operations` page shows:

- **Daily/Weekly/Monthly** cost breakdown by source (GCP, Amp, Dispatch)
- **Amp balance** with low-balance warnings
- **30-day trend** chart
- **Cost spike alerts** with acknowledge/dismiss

### Alert Configuration

Default thresholds (configurable via `orchestrator_control` DB table):

```json
{
  "daily_absolute_usd": 50,
  "daily_multiplier": 2.0,
  "alert_cooldown_hours": 4
}
```
