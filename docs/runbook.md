# Operations Runbook

Step-by-step procedures for deployment, rollback, secret rotation, alert handling, and database maintenance.

## Table of Contents

- [Deploying New Versions](#deploying-new-versions)
- [Rolling Back](#rolling-back)
- [Rotating Secrets](#rotating-secrets)
- [Handling Alerts](#handling-alerts)
- [Database Maintenance](#database-maintenance)
- [Scaling Guidance](#scaling-guidance)
- [Service Health Checks](#service-health-checks)
- [Troubleshooting Common Issues](#troubleshooting-common-issues)
- [Emergency Contacts](#emergency-contacts)
- [Incident Response Template](#incident-response-template)

---

## Deploying New Versions

### Prerequisites

- GCP project access (`ticket-pipeline`)
- `gcloud` CLI authenticated
- GitHub repository write access

### Standard Deployment (CI/CD)

1. Merge PR to `main` branch
2. GitHub Actions builds and pushes Docker images
3. Cloud Run services auto-deploy with new images
4. Monitor deployment in [GitHub Actions](https://github.com/your-org/ticket-to-pr-pipeline/actions)

### Manual Deployment

```bash
# Build and push container image
cd apps/<service-name>
docker build -t gcr.io/ticket-pipeline/<service>:$(git rev-parse --short HEAD) .
docker push gcr.io/ticket-pipeline/<service>:$(git rev-parse --short HEAD)

# Deploy to Cloud Run
gcloud run deploy <service>-prod \
  --image gcr.io/ticket-pipeline/<service>:$(git rev-parse --short HEAD) \
  --region us-central1 \
  --project ticket-pipeline
```

### Post-Deployment Verification

```bash
# Check service health
curl -f https://<service>-prod-xxx.run.app/health/ready

# View recent logs
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="<service>-prod"' \
  --limit=20 --project=ticket-pipeline

# Monitor error rates in Grafana for 10 minutes
```

---

## Rolling Back

### Immediate Rollback via CLI

```bash
# List recent revisions
gcloud run revisions list \
  --service <service>-prod \
  --region us-central1 \
  --project ticket-pipeline

# Route 100% traffic to previous revision
gcloud run services update-traffic <service>-prod \
  --to-revisions <previous-revision>=100 \
  --region us-central1 \
  --project ticket-pipeline
```

### Rollback via Cloud Console

1. Navigate to Cloud Run in GCP Console
2. Select the affected service
3. Click "Revisions" tab
4. Select previous healthy revision
5. Click "Manage Traffic" → route 100% to selected revision

### Database Migration Rollback

```bash
# Connect via Cloud SQL proxy
cloud_sql_proxy -instances=ticket-pipeline:us-central1:pipeline-db-prod=tcp:5432 &

# Rollback last migration
DATABASE_URL="postgres://postgres:$DB_PASSWORD@localhost:5432/pipeline" dbmate down

# Rollback to specific migration
DATABASE_URL="postgres://postgres:$DB_PASSWORD@localhost:5432/pipeline" dbmate rollback \
  --target=20260201000005_create_sync_log_table.sql
```

### Rollback Verification

- [ ] Traffic shifted to previous revision
- [ ] Error rates returning to baseline
- [ ] Health endpoints responding 200
- [ ] Create incident post-mortem

---

## Rotating Secrets

### API Keys (Notion, GitHub)

```bash
# 1. Generate new key in respective service (GitHub Settings, Notion Integration)

# 2. Add new version to Secret Manager
echo -n "new-secret-value" | gcloud secrets versions add NOTION_API_KEY --data-file=-

# 3. Restart affected services to pick up new secret
gcloud run services update notion-sync-prod \
  --update-secrets=NOTION_API_KEY=NOTION_API_KEY:latest \
  --region us-central1

# 4. Verify service is healthy
curl -f https://notion-sync-prod-xxx.run.app/health/ready

# 5. Disable old secret version after 24 hours
gcloud secrets versions disable <old-version> --secret=NOTION_API_KEY
```

### Database Credentials

```bash
# 1. Generate new password
NEW_PASS=$(openssl rand -base64 32)

# 2. Update Cloud SQL user password
gcloud sql users set-password postgres \
  --instance=pipeline-db-prod \
  --password="$NEW_PASS"

# 3. Update DATABASE_URL secret
echo -n "postgres://postgres:${NEW_PASS}@/pipeline?host=/cloudsql/ticket-pipeline:us-central1:pipeline-db-prod" | \
  gcloud secrets versions add DATABASE_URL --data-file=-

# 4. Restart all services to pick up new credentials
for svc in api-gateway-prod notion-sync-prod pr-checker-prod retry-worker-prod orchestrator-prod; do
  gcloud run services update $svc \
    --update-secrets=DATABASE_URL=DATABASE_URL:latest \
    --region us-central1
done

# 5. Verify all services healthy
```

### Secret Rotation Checklist

- [ ] New secret created and tested
- [ ] Old secret still functional (for rollback)
- [ ] Secret Manager updated
- [ ] Services restarted
- [ ] Health checks passing
- [ ] Old secret disabled after 24-hour grace period
- [ ] Document rotation in security log

---

## Handling Alerts

This section covers response procedures for each alert configured in `terraform/monitoring.tf`.

### Cloud Run 5xx Error Rate

**Alert Name**: `Cloud Run 5xx Error Rate`  
**Severity**: Critical  
**Trigger**: >5 errors in 5 minutes

**Response Steps:**

1. **Identify affected service** via Cloud Monitoring or Slack alert:

   ```bash
   gcloud logging read \
     'resource.type="cloud_run_revision" AND severity>=ERROR' \
     --limit=20 --project=ticket-pipeline-486202 --format=json | jq '.[] | {service: .resource.labels.service_name, message: .textPayload}'
   ```

2. **Check recent deployments**:

   ```bash
   gcloud run revisions list --service=<service-name> --region=us-central1 --limit=5
   ```

3. **Check external dependencies**:
   - [Notion Status](https://status.notion.so/)
   - [GitHub Status](https://www.githubstatus.com/)
   - [GCP Status](https://status.cloud.google.com/)

4. **If deployment-related → Rollback immediately** (see [Rolling Back](#rolling-back))

5. **If external dependency → Enable circuit breaker** or wait

---

### Cloud Run High Latency

**Alert Name**: `Cloud Run High Latency`  
**Severity**: Warning  
**Trigger**: P95 latency > 5 seconds for 5 minutes

**Response Steps:**

1. **Identify slow endpoints** via Cloud Logging:

   ```bash
   gcloud logging read \
     'resource.type="cloud_run_revision" AND httpRequest.latency>"5s"' \
     --limit=20 --project=ticket-pipeline-486202
   ```

2. **Check database query performance**:

   ```sql
   SELECT query, calls, mean_exec_time, total_exec_time
   FROM pg_stat_statements
   ORDER BY mean_exec_time DESC
   LIMIT 10;
   ```

3. **Check for connection pool exhaustion**:

   ```sql
   SELECT count(*), state FROM pg_stat_activity GROUP BY state;
   ```

4. **If external API slow** → Check rate limiting in Redis:

   ```bash
   redis-cli -h <redis-host> GET notion:backoff
   ```

5. **Scale up if needed** (see [Scaling Guidance](#scaling-guidance))

---

### Pub/Sub Dead Letter Queue Messages

**Alert Name**: `Pub/Sub Dead Letter Queue Messages`  
**Severity**: Warning  
**Trigger**: Any messages in DLQ

**Response Steps:**

1. **Check DLQ message count**:

   ```bash
   gcloud pubsub subscriptions list --filter="name~dlq" \
     --format="table(name,ackDeadlineSeconds,messageRetentionDuration)"
   ```

2. **Review failed messages** in retry-worker logs:

   ```bash
   gcloud logging read \
     'resource.type="cloud_run_revision" AND resource.labels.service_name="retry-worker" AND severity>=WARNING' \
     --limit=50 --project=ticket-pipeline-486202
   ```

3. **Common causes and fixes**:
   - **Notion API errors** → Check [Notion Status](https://status.notion.so/), wait for recovery
   - **Invalid ticket data** → Fix data in database, then requeue
   - **Rate limiting** → Wait for backoff, messages will auto-retry
   - **Permanent failure** → Mark ticket as FAILED, investigate root cause

4. **Manually acknowledge and clear stale DLQ messages** (if data is stale):
   ```bash
   gcloud pubsub subscriptions pull dead-letter-subscription --auto-ack --limit=100
   ```

---

### Cloud SQL Connection Issues

**Alert Name**: `Cloud SQL Connection Issues`  
**Severity**: Critical  
**Trigger**: No active connections for 5 minutes

**Response Steps:**

1. **Check Cloud SQL instance status**:

   ```bash
   gcloud sql instances describe pipeline-db --project=ticket-pipeline-486202 \
     --format="value(state,settings.activationPolicy)"
   ```

2. **Verify instance isn't stopped** (activation policy):

   ```bash
   gcloud sql instances patch pipeline-db --activation-policy=ALWAYS
   ```

3. **Check connection count and kill stuck connections**:

   ```sql
   SELECT usename, application_name, state, query_start, query
   FROM pg_stat_activity WHERE state != 'idle';

   SELECT pg_terminate_backend(pid)
   FROM pg_stat_activity
   WHERE state = 'active' AND query_start < now() - interval '10 minutes';
   ```

4. **If pool exhausted → Restart all services**:

   ```bash
   for svc in api-gateway pr-checker notion-sync retry-worker; do
     gcloud run services update $svc --region=us-central1 --project=ticket-pipeline-486202
   done
   ```

5. **If Cloud SQL down → Check [GCP Status](https://status.cloud.google.com/)**

---

### Pipeline Sync Failures

**Alert Name**: `Pipeline Sync Failures`  
**Severity**: Warning  
**Trigger**: >3 sync failures in 5 minutes

**Response Steps:**

1. **Identify failing service** (notion-sync or pr-checker):

   ```bash
   gcloud logging read \
     'resource.type="cloud_run_revision" AND jsonPayload.error IS NOT NULL' \
     --limit=20 --project=ticket-pipeline-486202
   ```

2. **Check for rate limiting** in Redis:

   ```bash
   redis-cli -h <redis-host> GET notion:rate_limit:tokens
   ```

3. **Review specific ticket failures**:

   ```sql
   SELECT id, title, state, notion_sync_error, updated_at
   FROM tickets WHERE notion_sync_error IS NOT NULL
   ORDER BY updated_at DESC LIMIT 10;
   ```

4. **If widespread → Check external API status**

5. **If isolated → Fix individual ticket data** and trigger manual sync

---

## Database Maintenance

### Running Migrations

```bash
# Connect via Cloud SQL proxy
cloud_sql_proxy -instances=ticket-pipeline:us-central1:pipeline-db-prod=tcp:5432 &

# Run pending migrations
DATABASE_URL="postgres://postgres:$DB_PASSWORD@localhost:5432/pipeline" dbmate up

# Check migration status
DATABASE_URL="postgres://postgres:$DB_PASSWORD@localhost:5432/pipeline" dbmate status
```

### Backup and Restore

```bash
# List existing backups
gcloud sql backups list --instance=pipeline-db-prod

# Create on-demand backup before risky operations
gcloud sql backups create --instance=pipeline-db-prod --description="Pre-migration backup"

# Restore from backup (creates new instance)
gcloud sql backups restore <BACKUP_ID> \
  --restore-instance=pipeline-db-restored \
  --backup-instance=pipeline-db-prod
```

### Cleanup Old Data

Remove old `state_history` and `sync_log` entries to manage database size:

```sql
-- Delete state_history older than 90 days
DELETE FROM state_history WHERE created_at < NOW() - INTERVAL '90 days';

-- Delete successful sync_log entries older than 30 days
DELETE FROM sync_log WHERE status = 'success' AND created_at < NOW() - INTERVAL '30 days';

-- Vacuum to reclaim space
VACUUM ANALYZE state_history;
VACUUM ANALYZE sync_log;
```

### Query Performance

```sql
-- Find slow queries (requires pg_stat_statements extension)
SELECT query, calls, mean_time, total_time
FROM pg_stat_statements
ORDER BY mean_time DESC
LIMIT 10;

-- Check active connections
SELECT usename, application_name, state, query_start
FROM pg_stat_activity
WHERE state = 'active';

-- Kill stuck queries (> 5 minutes)
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE state = 'active'
  AND query_start < now() - interval '5 minutes';
```

### Table Size Check

```sql
SELECT
  schemaname,
  tablename,
  pg_size_pretty(pg_total_relation_size(schemaname || '.' || tablename)) as size
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY pg_total_relation_size(schemaname || '.' || tablename) DESC;
```

---

## Scaling Guidance

### When to Scale

| Symptom            | Metric                     | Action                 |
| ------------------ | -------------------------- | ---------------------- |
| High latency       | P95 > 3s                   | Increase min instances |
| Request throttling | 429 responses              | Increase max instances |
| Memory pressure    | Memory utilization > 80%   | Increase memory limits |
| Queue backlog      | Undelivered messages > 100 | Scale workers          |

### Scaling Cloud Run Services

```bash
# Scale up min instances (reduces cold starts)
gcloud run services update api-gateway \
  --min-instances=2 \
  --max-instances=20 \
  --region=us-central1

# Increase memory
gcloud run services update notion-sync \
  --memory=1Gi \
  --region=us-central1
```

### Scaling Cloud SQL

```bash
# Scale up database tier (causes brief downtime)
gcloud sql instances patch pipeline-db --tier=db-custom-2-8192

# Increase storage (no downtime)
gcloud sql instances patch pipeline-db --storage-size=50GB
```

### Scaling Recommendations by Service

| Service      | Default        | High Load      | Notes                          |
| ------------ | -------------- | -------------- | ------------------------------ |
| api-gateway  | 0-10 instances | 2-20 instances | Set min=2 for production       |
| notion-sync  | 0-5 instances  | 1-10 instances | Bound by Notion rate limits    |
| pr-checker   | 0-5 instances  | 0-5 instances  | Runs on schedule               |
| retry-worker | 0-3 instances  | 0-5 instances  | Scale during incident recovery |
| orchestrator | 1-1 instances  | 1-2 instances  | Singleton; only scale for HA   |

---

## Service Health Checks

### Endpoint Health

```bash
# Liveness check
curl -f https://api-gateway-<hash>.run.app/health/live

# Readiness check
curl -f https://api-gateway-<hash>.run.app/health/ready

# Full health check with dependency status
curl https://api-gateway-<hash>.run.app/health | jq
```

### Health Check All Services

```bash
#!/bin/bash
REGION="us-central1"

for service in api-gateway notion-sync pr-checker retry-worker orchestrator; do
  URL=$(gcloud run services describe $service --region=$REGION --format="value(status.url)")
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$URL/health/ready")
  echo "$service: $STATUS"
done
```

### Database Health

```sql
SELECT
  pg_is_in_recovery() as is_replica,
  pg_postmaster_start_time() as started_at,
  (SELECT count(*) FROM pg_stat_activity) as connections;
```

### Redis Health

```bash
redis-cli -h <redis-host> ping
redis-cli -h <redis-host> info memory | grep used_memory_human
```

---

## Troubleshooting Common Issues

### Ticket Stuck in State

**Symptoms**: Ticket hasn't progressed for hours

```sql
SELECT id, title, state, state_changed_at, agent_vm_id
FROM tickets
WHERE state NOT IN ('DONE', 'ABANDONED', 'FAILED')
  AND state_changed_at < NOW() - INTERVAL '4 hours'
ORDER BY state_changed_at;
```

**Resolution**: Manually transition state if agent crashed:

```sql
UPDATE tickets
SET state = 'BLOCKED', previous_state = state, state_changed_at = NOW()
WHERE id = '<ticket-id>';
```

### Notion Sync Not Updating

**Symptoms**: Ticket state changed but Notion page wasn't updated

1. **Check sync queue**:

   ```sql
   SELECT * FROM sync_queue WHERE ticket_id = '<ticket-id>' ORDER BY created_at DESC LIMIT 5;
   ```

2. **Force sync**:
   ```bash
   curl -X POST https://api.pipeline.example.com/v1/tickets/<ticket-id>/sync \
     -H "Authorization: Bearer $API_TOKEN"
   ```

### PR Merge Not Detected

**Symptoms**: PR was merged but ticket still in PR_CREATED state

1. **Manually trigger check**:
   ```bash
   gcloud scheduler jobs run pr-checker-schedule --location=us-central1
   ```

### Rate Limiting Issues

**Symptoms**: Notion or GitHub API returning 429 errors

1. **Check rate limit state in Redis**:

   ```bash
   redis-cli -h <redis-host> GET notion:rate_limit:tokens
   redis-cli -h <redis-host> TTL notion:backoff
   ```

2. **Clear backoff (if stuck)**:
   ```bash
   redis-cli -h <redis-host> DEL notion:backoff
   ```

---

## Emergency Contacts

| Role             | Contact                  |
| ---------------- | ------------------------ |
| On-call Engineer | Check PagerDuty schedule |
| Platform Lead    | @platform-lead           |
| GCP Support      | GCP Console → Support    |
| Notion Support   | support@notion.so        |

---

## Incident Response Template

```markdown
## Incident: [Title]

**Severity**: P1/P2/P3
**Status**: Investigating/Identified/Monitoring/Resolved
**Started**: YYYY-MM-DD HH:MM UTC
**Resolved**: YYYY-MM-DD HH:MM UTC

### Summary

Brief description of the incident.

### Impact

- Users affected:
- Services affected:
- Duration:

### Timeline

- HH:MM - Alert triggered
- HH:MM - Investigation started
- HH:MM - Root cause identified
- HH:MM - Fix deployed
- HH:MM - Resolution confirmed

### Root Cause

Description of what caused the incident.

### Resolution

What was done to resolve the incident.

### Action Items

- [ ] Short-term fix
- [ ] Long-term prevention
- [ ] Documentation updates
```
