# Operations Runbook

Step-by-step procedures for deployment, rollback, secret rotation, alert handling, and database maintenance.

## Table of Contents

- [Deploying New Versions](#deploying-new-versions)
- [Rolling Back](#rolling-back)
- [Rotating Secrets](#rotating-secrets)
- [Handling Alerts](#handling-alerts)
- [Database Maintenance](#database-maintenance)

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
for svc in api-gateway-prod notion-sync-prod pr-checker-prod retry-worker-prod; do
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

### Max Retries Exceeded

**Severity**: Warning  
**Trigger**: Message in dead-letter queue exceeds retry limit

1. Check the ticket in Notion for context
2. Review retry-worker logs:

```bash
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="retry-worker-prod" AND jsonPayload.ticketId="<ticket-id>"' \
  --limit=50 --project=ticket-pipeline
```

3. Common causes and fixes:
   - **Notion API errors** → Check [Notion Status](https://status.notion.so/)
   - **Invalid ticket data** → Fix data in database, retry
   - **Rate limiting** → Wait for backoff, retry later

4. Manually retry:

```bash
curl -X POST https://api.pipeline.example.com/v1/sync \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"ticketId": "<ticket-id>", "priority": "high"}'
```

### High Error Rate

**Severity**: Critical  
**Trigger**: Error rate > 5% for 5 minutes

1. Check which endpoint is failing (Grafana dashboard)
2. Review recent deployments—was anything just shipped?
3. Check external dependencies:
   - [Notion Status](https://status.notion.so/)
   - [GitHub Status](https://www.githubstatus.com/)
4. If deployment-related → **Rollback immediately** (see above)
5. If external dependency → Wait or implement circuit breaker

### Sync Queue Backlog

**Severity**: Warning  
**Trigger**: Queue depth > 100 messages for 10 minutes

1. Check Notion API rate limit status:

```bash
# View rate limit state in Redis
redis-cli -u $REDIS_URL GET notion:rate_limit:tokens
redis-cli -u $REDIS_URL GET notion:backoff
```

2. Verify notion-sync worker is running:

```bash
gcloud run services describe notion-sync-prod --region us-central1 \
  --format="value(status.conditions)"
```

3. Check for processing errors in logs
4. If rate limited → Wait for backoff period
5. If worker unhealthy → Restart service:

```bash
gcloud run services update notion-sync-prod --region us-central1
```

### Database Connection Issues

**Severity**: Critical

1. Check Cloud SQL instance status in GCP Console
2. Verify connection count isn't exhausted:

```sql
SELECT count(*) FROM pg_stat_activity;
```

3. If instance down → Check [GCP Status](https://status.cloud.google.com/)
4. If pool exhausted → Restart services to reset connection pools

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

## Emergency Contacts

| Role | Contact |
|------|---------|
| On-call Engineer | Check PagerDuty schedule |
| Platform Lead | @platform-lead |
| GCP Support | GCP Console → Support |
| Notion Support | support@notion.so |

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
