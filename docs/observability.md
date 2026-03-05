# Observability

This document describes the observability architecture, key metrics, dashboards, and alerting for the ticket-to-pr-pipeline.

## Architecture

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Cloud Run     │────▶│   Cloud        │────▶│   Pub/Sub       │
│   Services      │     │   Logging      │     │   Topic         │
└─────────────────┘     └─────────────────┘     └─────────────────┘
                               │                        │
                               │ Log Router             │
                               ▼                        ▼
                        ┌─────────────────┐     ┌─────────────────┐
                        │   Log Sink      │     │   Grafana       │
                        │   (Export)      │────▶│   Cloud         │
                        └─────────────────┘     └─────────────────┘
```

### Components

1. **Cloud Run Services**: api-gateway, notion-sync, pr-checker, retry-worker, orchestrator
2. **Cloud Logging**: Collects structured logs from all services
3. **Log Router**: Routes logs to export destinations based on filters
4. **Pub/Sub**: Intermediate message queue for log export
5. **Grafana Cloud**: Visualization, dashboards, and alerting

### Log Export Flow

1. Services emit structured JSON logs to stdout/stderr
2. Cloud Logging automatically captures logs from Cloud Run
3. Log Router filters and exports relevant logs to Pub/Sub topic
4. Grafana Cloud subscribes to Pub/Sub for real-time log ingestion

## Key Metrics

### Request Latency

Track request latency percentiles for API endpoints:

| Metric                | Description             | Target   |
| --------------------- | ----------------------- | -------- |
| `request_latency_p50` | 50th percentile latency | < 100ms  |
| `request_latency_p95` | 95th percentile latency | < 500ms  |
| `request_latency_p99` | 99th percentile latency | < 1000ms |

Endpoints to monitor:

- `POST /v1/tickets`
- `GET /v1/tickets/:id`
- `PATCH /v1/tickets/:id`
- `POST /v1/sync`
- `GET /orchestrator/health`
- `POST /orchestrator/events` (Slack webhook)

### Error Rates

| Metric                   | Description             | Alert Threshold    |
| ------------------------ | ----------------------- | ------------------ |
| `error_rate_4xx`         | Client error rate       | > 10% of requests  |
| `error_rate_5xx`         | Server error rate       | > 1% of requests   |
| `error_rate_by_endpoint` | Error rate per endpoint | Varies by endpoint |

### Ticket State Distribution

Track ticket pipeline progress:

| State         | Description             |
| ------------- | ----------------------- |
| `pending`     | Newly created tickets   |
| `in_progress` | Tickets being worked on |
| `pr_created`  | PR has been created     |
| `pr_merged`   | PR has been merged      |
| `completed`   | Ticket fully processed  |
| `failed`      | Processing failed       |

### Sync Queue Metrics

| Metric                 | Description                      | Alert Threshold |
| ---------------------- | -------------------------------- | --------------- |
| `sync_queue_depth`     | Messages in notion-sync-requests | > 100 messages  |
| `sync_queue_age_max`   | Oldest message age               | > 5 minutes     |
| `sync_processing_rate` | Messages processed per minute    | -               |

### Notion API Rate Limiting

| Metric                   | Description               | Alert Threshold |
| ------------------------ | ------------------------- | --------------- |
| `notion_rate_limit_hits` | 429 responses from Notion | > 10/minute     |
| `notion_backoff_seconds` | Current backoff period    | > 60 seconds    |
| `notion_api_latency`     | Notion API response time  | > 2000ms        |

### Database Metrics

| Metric                    | Description         | Alert Threshold      |
| ------------------------- | ------------------- | -------------------- |
| `db_connection_pool_size` | Active connections  | > 80% of max (12/15) |
| `db_query_latency_p95`    | Query latency       | > 100ms              |
| `db_connection_errors`    | Connection failures | > 0                  |

### Dead Letter Queue

| Metric              | Description        | Alert Threshold |
| ------------------- | ------------------ | --------------- |
| `dlq_message_count` | Messages in DLQ    | > 0 (critical)  |
| `dlq_message_age`   | Oldest DLQ message | > 1 hour        |

## Dashboards

### Overview Dashboard

**URL**: https://chrbyrne96.grafana.net/d/pipeline-overview

Panels:

1. **Service Health** - Status of all Cloud Run services
2. **Request Rate** - Requests per minute across services
3. **Error Rate** - 4xx/5xx breakdown
4. **Latency Distribution** - P50/P95/P99 over time
5. **Ticket Pipeline** - State distribution chart
6. **Queue Depths** - Pub/Sub message backlogs

### API Gateway Dashboard

**URL**: https://chrbyrne96.grafana.net/d/api-gateway

Panels:

1. **Endpoint Latency** - Per-endpoint latency percentiles
2. **Rate Limiting** - Rate limit hits and remaining quota
3. **Authentication** - Auth failures and agent distribution
4. **Error Analysis** - Error breakdown by type and endpoint

### Notion Sync Dashboard

**URL**: https://chrbyrne96.grafana.net/d/notion-sync

Panels:

1. **Sync Rate** - Successful syncs per minute
2. **Rate Limit Status** - Token bucket visualization
3. **Backoff Periods** - Historical backoff durations
4. **Sync Failures** - Failed syncs with error types

### Infrastructure Dashboard

**URL**: https://chrbyrne96.grafana.net/d/infrastructure

Panels:

1. **Cloud Run Instances** - CPU/Memory utilization
2. **Database Connections** - Pool status and queries/sec
3. **Redis Connections** - Connection count and memory
4. **Pub/Sub Throughput** - Message publish/consume rates

## Alert Rules

### Critical Alerts (PagerDuty)

| Alert                 | Condition             | For       |
| --------------------- | --------------------- | --------- |
| `ServiceDown`         | Health check fails    | 2 minutes |
| `DatabaseUnreachable` | DB connection errors  | 1 minute  |
| `HighErrorRate`       | 5xx > 5% of requests  | 5 minutes |
| `DLQHasMessages`      | DLQ message count > 0 | 0 minutes |

### Warning Alerts (Slack)

| Alert                | Condition                  | For        |
| -------------------- | -------------------------- | ---------- |
| `MaxRetriesExceeded` | Ticket reaches max retries | 0 minutes  |
| `HighLatency`        | P99 latency > 2s           | 5 minutes  |
| `QueueBacklog`       | Sync queue > 50 messages   | 10 minutes |
| `NotionRateLimited`  | Rate limit hits > 5/min    | 5 minutes  |
| `HighDBConnections`  | Pool usage > 80%           | 5 minutes  |

### Informational Alerts (Slack)

| Alert                   | Condition                 | For       |
| ----------------------- | ------------------------- | --------- |
| `DeploymentCompleted`   | New revision deployed     | 0 minutes |
| `TicketStuckInProgress` | Ticket unchanged > 1 hour | 0 minutes |

## Structured Logging

All services emit structured JSON logs with consistent fields:

```json
{
  "timestamp": "2024-01-15T10:30:00.000Z",
  "level": "info",
  "service": "api-gateway",
  "traceId": "abc123",
  "message": "Request completed",
  "context": {
    "method": "POST",
    "path": "/v1/tickets",
    "statusCode": 201,
    "latencyMs": 45,
    "agentId": "agent-123"
  }
}
```

### Log Levels

- `error`: Errors requiring attention
- `warn`: Degraded functionality, rate limits
- `info`: Normal operations, request completion
- `debug`: Detailed debugging (disabled in production)

## Grafana Cloud Setup

### Connection

- **Grafana URL**: https://chrbyrne96.grafana.net/
- **Data Source**: Google Cloud Logging via Pub/Sub
- **Authentication**: Service account with Pub/Sub Subscriber role

### Required Permissions

The Grafana service account needs:

- `pubsub.subscriptions.consume`
- `pubsub.subscriptions.get`
- `logging.logEntries.list` (for direct Cloud Logging queries)

## Local Development

For local observability during development:

```bash
# View logs from all services
docker compose logs -f

# View logs from specific service
docker compose logs -f api-gateway

# Query structured logs with jq
docker compose logs api-gateway 2>&1 | jq 'select(.level == "error")'
```
