# Outbox Publisher Implementation Plan

## Overview

The Outbox Publisher is responsible for reliably publishing pending sync events from the `sync_outbox` table to the `notion-sync-requests` Pub/Sub topic. This implements the "transactional outbox pattern" ensuring that database writes and event publishing maintain eventual consistency.

### Value Proposition

- **Reliability**: Events are persisted to the database first, then published asynchronously
- **At-least-once delivery**: Failed publishes can be retried without data loss
- **Decoupling**: The pr-checker worker doesn't need to block on Notion API calls
- **Auditability**: Complete record of all sync requests in the outbox table

## Current State Analysis

### What Exists

1. **sync_outbox table** ([db/migrations/20260201000004_create_sync_outbox_table.sql](file:///home/cbyrne/repos/ticket-to-pr-pipeline/db/migrations/20260201000004_create_sync_outbox_table.sql))
   - Schema: `id`, `ticket_id`, `action`, `payload`, `idempotency_key`, `published`, `published_at`, `created_at`
   - Supports idempotency via unique `idempotency_key` column

2. **Outbox publishing function** ([apps/pr-checker/src/outbox-publisher.ts](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/pr-checker/src/outbox-publisher.ts))
   - `publishPendingOutbox(pool)` - fetches unpublished rows, publishes to Pub/Sub, marks as published
   - Publishes to `NOTION_SYNC_TOPIC` (default: `notion-sync-requests`)
   - Processes up to 100 items per invocation

3. **Outbox writes from pr-checker** ([apps/pr-checker/src/handler.ts#L96-L107](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/pr-checker/src/handler.ts#L96-L107))
   - Writes `UPDATE_NOTION_STATUS` action with state transition payload
   - Done within the same transaction as the state transition

4. **pr-checker integration** ([apps/pr-checker/src/index.ts#L41-L42](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/pr-checker/src/index.ts#L41-L42))
   - Currently calls `publishPendingOutbox()` after each PR check
   - Logs the count of published items

5. **notion-sync worker** ([apps/notion-sync/src/handler.ts](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/notion-sync/src/handler.ts))
   - Expects `SyncMessage` with: `ticketId`, `notionPageId`, `action`, `payload`, `idempotencyKey`
   - Actions: `update_status`, `update_pr_url`, `mark_done`

### The Gap

**Message format mismatch**: The outbox publisher sends:

```typescript
{
  ticketId: row.ticket_id,
  action: row.action,  // "UPDATE_NOTION_STATUS"
  payload: row.payload,
  outboxId: row.id
}
```

The notion-sync handler expects:

```typescript
{
  ticketId: string,
  notionPageId: string,  // MISSING from outbox
  action: 'update_status' | 'update_pr_url' | 'mark_done',  // Different format
  payload: { status?: string, prUrl?: string },
  idempotencyKey: string  // MISSING from outbox message
}
```

**Key issues:**

1. `notionPageId` is not included in the outbox message
2. Action names differ (`UPDATE_NOTION_STATUS` vs `update_status`)
3. `idempotencyKey` is not passed in the message (only stored in outbox)
4. The outbox publisher only runs when pr-checker processes a message (not independently)

## Implementation Options

### Option A: Enhance pr-checker's Inline Publishing (Current Approach)

**How it works**: Keep the current approach where `publishPendingOutbox()` is called after each pr-checker invocation.

**Pros:**

- Already partially implemented
- No new infrastructure needed
- Publishes immediately after state changes

**Cons:**

- Only runs when pr-checker runs (every 4 hours via scheduler)
- If pr-checker has no work, outbox isn't processed
- Other services writing to outbox (future) wouldn't trigger publishing
- Tightly couples outbox publishing to pr-checker lifecycle

**Verdict**: Not recommended for production reliability.

---

### Option B: Scheduled Cloud Run Job (Recommended)

**How it works**: Create a dedicated Cloud Scheduler job that triggers outbox publishing on a fixed interval (e.g., every 1-2 minutes).

**Architecture:**

```
Cloud Scheduler (*/1 * * * *)
    → Pub/Sub topic (outbox-publisher-trigger)
    → Cloud Run (outbox-publisher service OR pr-checker /publish-outbox endpoint)
```

**Pros:**

- Runs independently of other workers
- Configurable frequency
- Minimal new infrastructure (just scheduler + topic)
- Can reuse existing pr-checker service with new endpoint
- Easy to monitor and alert on

**Cons:**

- Polling-based (up to 1-2 min delay)
- Extra scheduler/subscription to maintain

**Verdict**: Recommended. Balances reliability with simplicity.

---

### Option C: Postgres NOTIFY + Listener

**How it works**: Use Postgres LISTEN/NOTIFY. A trigger fires on outbox INSERT, notifying a listener that publishes immediately.

**Pros:**

- Near real-time publishing
- No polling overhead

**Cons:**

- Requires long-running connection to Postgres
- Cloud Run's request-based model doesn't suit persistent connections
- Would need Cloud Run Jobs or Compute Engine
- More complex failure handling

**Verdict**: Over-engineered for current scale.

---

### Option D: Direct Pub/Sub from pr-checker (Skip Outbox)

**How it works**: Remove the outbox and publish directly to Pub/Sub from pr-checker after state transitions.

**Pros:**

- Simpler architecture
- Lower latency

**Cons:**

- Loses transactional guarantee (state transition commits, but Pub/Sub publish fails)
- Loses audit trail
- No retry mechanism if Pub/Sub is down

**Verdict**: Not recommended. Outbox pattern is correct for reliability.

---

## Recommended Approach: Option B (Scheduled Publisher)

### Design Decisions

1. **Add a `/publish-outbox` endpoint to pr-checker** rather than a separate service
   - Reuses existing database connection and publishing code
   - Reduces operational complexity

2. **Create a dedicated Pub/Sub topic** for triggering the publisher
   - Decouples from pr-check-requests topic
   - Allows independent retry and dead-letter policies

3. **Fix the message format** to match what notion-sync expects
   - Look up `notion_page_id` from tickets table when publishing
   - Map action names: `UPDATE_NOTION_STATUS` → `update_status`
   - Include `idempotencyKey` in the message

4. **Run every 1 minute** via Cloud Scheduler
   - Acceptable latency for Notion sync
   - Keeps outbox table small

### Message Format Transformation

The outbox publisher will transform outbox rows into proper `SyncMessage` format:

```typescript
// Outbox row (what's stored):
{
  id: "uuid",
  ticket_id: "uuid",
  action: "UPDATE_NOTION_STATUS",
  payload: { state: "DONE", mergedAt: "..." },
  idempotency_key: "pr-check:uuid:DONE:123456"
}

// SyncMessage (what notion-sync expects):
{
  ticketId: "uuid",
  notionPageId: "abc123...",  // Looked up from tickets table
  action: "update_status",     // Mapped from UPDATE_NOTION_STATUS
  payload: { status: "Done" }, // Transformed payload
  idempotencyKey: "pr-check:uuid:DONE:123456"
}
```

### Action Mapping

| Outbox Action          | SyncMessage Action | Payload Transformation                    |
| ---------------------- | ------------------ | ----------------------------------------- |
| `UPDATE_NOTION_STATUS` | `update_status`    | `{ state } → { status: mapState(state) }` |
| `UPDATE_PR_URL`        | `update_pr_url`    | `{ prUrl } → { prUrl }`                   |
| `MARK_DONE`            | `mark_done`        | `{}`                                      |

### State to Notion Status Mapping

| Pipeline State   | Notion Status |
| ---------------- | ------------- |
| `TICKET_CREATED` | "To Do"       |
| `PLANNING`       | "In Progress" |
| `IMPLEMENTING`   | "In Progress" |
| `PR_CREATED`     | "In Review"   |
| `DONE`           | "Done"        |
| `ABANDONED`      | "Cancelled"   |

---

## Step-by-Step Implementation

### Phase 1: Fix Message Format (Priority: High)

#### Task 1.1: Update outbox-publisher to include notionPageId

**File**: `apps/pr-checker/src/outbox-publisher.ts`

```typescript
// Update the SELECT query to join with tickets
const result = await client.query<{
  id: string
  ticket_id: string
  action: string
  payload: Record<string, unknown>
  idempotency_key: string
  notion_page_id: string | null
}>(`
  SELECT 
    o.id, 
    o.ticket_id, 
    o.action, 
    o.payload, 
    o.idempotency_key,
    t.notion_page_id
  FROM sync_outbox o
  JOIN tickets t ON t.id = o.ticket_id
  WHERE o.published = FALSE
  ORDER BY o.created_at
  LIMIT 100
`)
```

#### Task 1.2: Add action mapping function

```typescript
function mapOutboxAction(action: string): 'update_status' | 'update_pr_url' | 'mark_done' {
  switch (action) {
    case 'UPDATE_NOTION_STATUS':
      return 'update_status'
    case 'UPDATE_PR_URL':
      return 'update_pr_url'
    case 'MARK_DONE':
      return 'mark_done'
    default:
      throw new Error(`Unknown outbox action: ${action}`)
  }
}
```

#### Task 1.3: Add state-to-status mapping function

```typescript
function mapStateToNotionStatus(state: string): string {
  const mapping: Record<string, string> = {
    TICKET_CREATED: 'To Do',
    PLANNING: 'In Progress',
    IMPLEMENTING: 'In Progress',
    PR_CREATED: 'In Review',
    DONE: 'Done',
    ABANDONED: 'Cancelled',
  }
  return mapping[state] ?? state
}
```

#### Task 1.4: Transform message before publishing

```typescript
for (const row of result.rows) {
  if (!row.notion_page_id) {
    logger.warn({ outboxId: row.id, ticketId: row.ticket_id }, 'Skipping outbox item: ticket has no notion_page_id')
    continue
  }

  try {
    const message: SyncMessage = {
      ticketId: row.ticket_id,
      notionPageId: row.notion_page_id,
      action: mapOutboxAction(row.action),
      payload: transformPayload(row.action, row.payload),
      idempotencyKey: row.idempotency_key,
    }

    await topic.publishMessage({ json: message })
    // ... mark as published
  } catch (err) {
    // ... error handling
  }
}

function transformPayload(action: string, payload: Record<string, unknown>): { status?: string; prUrl?: string } {
  if (action === 'UPDATE_NOTION_STATUS' && payload.state) {
    return { status: mapStateToNotionStatus(payload.state as string) }
  }
  if (action === 'UPDATE_PR_URL' && payload.prUrl) {
    return { prUrl: payload.prUrl as string }
  }
  return {}
}
```

#### Task 1.5: Add SyncMessage type import or define locally

```typescript
interface SyncMessage {
  ticketId: string
  notionPageId: string
  action: 'update_status' | 'update_pr_url' | 'mark_done'
  payload: {
    status?: string
    prUrl?: string
  }
  idempotencyKey: string
}
```

---

### Phase 2: Add Dedicated Publish Endpoint

#### Task 2.1: Add `/publish-outbox` endpoint to pr-checker

**File**: `apps/pr-checker/src/index.ts`

```typescript
app.post('/publish-outbox', async (c) => {
  try {
    const pool = getPool()
    const published = await publishPendingOutbox(pool)

    logger.info({ published }, 'Outbox publish completed')

    return c.json({
      success: true,
      published,
    })
  } catch (err) {
    logger.error({ err }, 'Error publishing outbox')
    return c.json({ error: 'Internal server error' }, 500)
  }
})
```

---

### Phase 3: Infrastructure (Terraform)

#### Task 3.1: Create outbox-publisher Pub/Sub topic

**File**: `terraform/pubsub.tf`

```hcl
resource "google_pubsub_topic" "outbox_publisher_trigger" {
  name   = "outbox-publisher-trigger-${local.env_suffix}"
  labels = local.labels
}

resource "google_pubsub_subscription" "outbox_publisher_trigger" {
  name  = "outbox-publisher-trigger-sub-${local.env_suffix}"
  topic = google_pubsub_topic.outbox_publisher_trigger.id

  ack_deadline_seconds = 30

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.pr_checker.uri}/publish-outbox"

    oidc_token {
      service_account_email = google_service_account.pr_checker.email
    }
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "60s"
  }

  labels = local.labels
}
```

#### Task 3.2: Create Cloud Scheduler job

**File**: `terraform/scheduler.tf`

```hcl
resource "google_cloud_scheduler_job" "outbox_publisher" {
  name        = "outbox-publisher-${local.env_suffix}"
  description = "Triggers outbox publishing every minute"
  schedule    = "* * * * *"  # Every minute
  time_zone   = "UTC"
  region      = var.region

  pubsub_target {
    topic_name = google_pubsub_topic.outbox_publisher_trigger.id
    data       = base64encode("{\"trigger\": \"scheduled\"}")
  }

  retry_config {
    retry_count = 1
  }
}
```

---

### Phase 4: Monitoring and Observability

#### Task 4.1: Add metrics to outbox publisher

```typescript
// Track publishing metrics
logger.info(
  {
    published,
    pending: result.rows.length - published,
    durationMs: Date.now() - startTime,
  },
  'Outbox publish cycle completed'
)
```

#### Task 4.2: Create alert for stuck outbox items

**File**: `terraform/monitoring.tf`

```hcl
resource "google_monitoring_alert_policy" "outbox_stuck" {
  display_name = "Outbox Items Stuck (${local.env_suffix})"
  combiner     = "OR"

  conditions {
    display_name = "Unpublished outbox items > 5 min old"

    condition_monitoring_query_language {
      query = <<-EOT
        fetch generic_task
        | metric 'custom.googleapis.com/outbox/pending_count'
        | filter resource.label.env == '${local.env_suffix}'
        | align mean(5m)
        | condition val() > 100
      EOT
      duration = "300s"
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]

  alert_strategy {
    auto_close = "1800s"
  }
}
```

#### Task 4.3: Add custom metric for pending outbox count

```typescript
// After publishing, log pending count for monitoring
const pendingResult = await client.query<{ count: string }>(`
  SELECT COUNT(*) as count 
  FROM sync_outbox 
  WHERE published = FALSE 
    AND created_at < NOW() - INTERVAL '5 minutes'
`)

const stuckCount = parseInt(pendingResult.rows[0]?.count ?? '0', 10)
if (stuckCount > 0) {
  logger.warn({ stuckCount }, 'Found stuck outbox items older than 5 minutes')
}
```

---

### Phase 5: Testing

#### Task 5.1: Unit tests for message transformation

**File**: `apps/pr-checker/src/outbox-publisher.test.ts`

```typescript
import { describe, it, expect } from 'vitest'
import { mapOutboxAction, mapStateToNotionStatus, transformPayload } from './outbox-publisher'

describe('mapOutboxAction', () => {
  it('maps UPDATE_NOTION_STATUS to update_status', () => {
    expect(mapOutboxAction('UPDATE_NOTION_STATUS')).toBe('update_status')
  })

  it('maps UPDATE_PR_URL to update_pr_url', () => {
    expect(mapOutboxAction('UPDATE_PR_URL')).toBe('update_pr_url')
  })

  it('throws on unknown action', () => {
    expect(() => mapOutboxAction('UNKNOWN')).toThrow()
  })
})

describe('mapStateToNotionStatus', () => {
  it('maps DONE to Done', () => {
    expect(mapStateToNotionStatus('DONE')).toBe('Done')
  })

  it('maps PR_CREATED to In Review', () => {
    expect(mapStateToNotionStatus('PR_CREATED')).toBe('In Review')
  })
})

describe('transformPayload', () => {
  it('transforms UPDATE_NOTION_STATUS payload', () => {
    const result = transformPayload('UPDATE_NOTION_STATUS', { state: 'DONE' })
    expect(result).toEqual({ status: 'Done' })
  })
})
```

#### Task 5.2: Integration test for publish endpoint

**File**: `apps/pr-checker/src/outbox-publisher.integration.test.ts`

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Pool } from 'pg'

describe('publishPendingOutbox integration', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
    // Insert test ticket and outbox item
  })

  afterAll(async () => {
    await pool.end()
  })

  it('publishes outbox items with correct message format', async () => {
    // Test implementation
  })

  it('skips tickets without notion_page_id', async () => {
    // Test GitHub-sourced tickets are skipped
  })
})
```

#### Task 5.3: End-to-end test

1. Create a ticket in the database
2. Insert an outbox item
3. Call `/publish-outbox` endpoint
4. Verify message format in Pub/Sub (using emulator or mock)
5. Verify outbox item marked as published

---

## Rollout Plan

### Stage 1: Development (Day 1-2)

1. Implement Phase 1 (message format fixes) in a feature branch
2. Write and run unit tests locally
3. Test with local Pub/Sub emulator

### Stage 2: Deploy to Dev (Day 2-3)

1. Deploy updated pr-checker to dev environment
2. Manually trigger outbox publishing via `/publish-outbox`
3. Verify messages arrive at notion-sync correctly
4. Monitor notion-sync logs for successful processing

### Stage 3: Add Scheduler (Day 3-4)

1. Apply Terraform changes to dev
2. Verify scheduler triggers every minute
3. Monitor for 24 hours

### Stage 4: Production (Day 5)

1. Apply Terraform to production
2. Monitor metrics and alerts
3. Verify Notion pages updating correctly

---

## Success Criteria

- [ ] Outbox items are published within 2 minutes of creation
- [ ] Messages contain correct `notionPageId` from tickets table
- [ ] Action names match notion-sync expectations
- [ ] Payload transformations work correctly
- [ ] Notion pages update with correct status values
- [ ] No stuck items older than 5 minutes under normal operation
- [ ] Alerts fire if publishing is delayed

---

## Future Enhancements

1. **Batch publishing**: Use Pub/Sub batch publish for efficiency when many items pending
2. **Parallel publishing**: Process multiple items concurrently with connection pooling
3. **Retry with backoff**: Add exponential backoff for failed publishes
4. **Metrics dashboard**: Create a dashboard showing publish latency, success rate
5. **Dead letter handling**: Process items that repeatedly fail
