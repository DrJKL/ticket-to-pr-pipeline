# Monitoring & Alerting

The pipeline uses GCP Cloud Monitoring with optional Grafana Cloud integration.

## Architecture

```
Cloud Run Services → Cloud Logging → Cloud Monitoring → Alerts → Slack
                                            ↓
                                    Grafana Cloud (optional)
```

## Alerts Configured

| Alert                  | Trigger                     | Notification |
| ---------------------- | --------------------------- | ------------ |
| Cloud Run 5xx Errors   | >5 errors in 5 min          | Slack        |
| Cloud Run Latency      | P95 > 5s for 5 min          | Slack        |
| Pub/Sub DLQ Messages   | Any messages in DLQ         | Slack        |
| Cloud SQL Connections  | No connections for 5 min    | Slack        |
| Sync Failures          | >3 failures in 5 min        | Slack        |
| Orchestrator Saga Fail | Saga compensation triggered | Slack        |
| Dispatch Failure       | Skill dispatch fails        | Slack        |

## GCP Dashboard

Access the dashboard at:

```
https://console.cloud.google.com/monitoring/dashboards?project=ticket-pipeline-486202
```

Dashboard includes:

- Request count by service
- P95 latency by service
- Error rate
- Pub/Sub undelivered messages

## Grafana Cloud Integration (Optional)

To connect Grafana Cloud to GCP Cloud Monitoring:

1. **Create a GCP Service Account**

   ```bash
   gcloud iam service-accounts create grafana-cloud \
     --display-name="Grafana Cloud Monitoring" \
     --project=ticket-pipeline-486202
   ```

2. **Grant Monitoring Viewer role**

   ```bash
   gcloud projects add-iam-policy-binding ticket-pipeline-486202 \
     --member="serviceAccount:grafana-cloud@ticket-pipeline-486202.iam.gserviceaccount.com" \
     --role="roles/monitoring.viewer"
   ```

3. **Create and download key**

   ```bash
   gcloud iam service-accounts keys create grafana-key.json \
     --iam-account=grafana-cloud@ticket-pipeline-486202.iam.gserviceaccount.com
   ```

4. **In Grafana Cloud**
   - Go to Connections → Add new data source
   - Select "Google Cloud Monitoring"
   - Upload the service account key JSON
   - Configure default project: `ticket-pipeline-486202`

## Structured Logging

Services use the `@pipeline/logger` package for structured JSON logging:

```typescript
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'my-service' })

logger.info({ ticketId: '123' }, 'Processing ticket')
logger.error({ err }, 'Failed to process')
```

On Cloud Run, logs are formatted for GCP Cloud Logging with proper severity levels.

### Orchestrator Logging

The orchestrator emits structured logs with additional context fields:

```typescript
// Orchestrator-specific log fields
{
  "service": "orchestrator",
  "pipelineRunId": "run-123",
  "eventType": "NEW_TASK",
  "skillName": "ticket-intake",
  "workerId": "worker-1",
  "sagaId": "saga-456"
}
```

## Log Queries

Search logs in Cloud Logging:

```
# Errors from all services
resource.type="cloud_run_revision"
severity>=ERROR

# Specific service
resource.labels.service_name="api-gateway"

# By ticket ID (structured logs)
jsonPayload.ticketId="abc123"
```

## Slack Webhook Setup

The Slack webhook URL is stored in Secret Manager:

```bash
# Update the webhook URL
echo -n "https://hooks.slack.com/services/YOUR/WEBHOOK/URL" | \
  gcloud secrets versions add slack-webhook-url-dev --data-file=-
```

## Terraform Deployment

Apply monitoring infrastructure:

```bash
cd terraform
terraform plan -target=google_monitoring_alert_policy.cloud_run_errors
terraform apply
```
