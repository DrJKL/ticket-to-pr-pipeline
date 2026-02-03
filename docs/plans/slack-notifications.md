# Outbound Slack Notifications Implementation Plan

## Overview

Add outbound Slack notifications to the ticket-to-pr-pipeline for proactive alerting on key pipeline events. This complements the existing Slack context-fetcher (inbound/reading) with notification capabilities (outbound/sending).

### Current State

- **Existing Slack infrastructure:**
  - `SLACK_WEBHOOK_URL` secret in GCP Secret Manager (`slack-webhook-url-{env}`)
  - Terraform IAM bindings for `pipeline-api` and `retry-worker`
  - `retry-worker` already has a working [`slack.ts`](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/retry-worker/src/slack.ts) module with Block Kit formatting
  - Cloud Monitoring alerts configured to send to Slack webhook
  - Alert templates defined in [`docs/alert-templates.md`](file:///home/cbyrne/repos/ticket-to-pr-pipeline/docs/alert-templates.md)

- **Reading Slack (context-fetcher):**
  - Uses `SLACK_BOT_TOKEN` (xoxb-...) for API access
  - Fetches thread content for ticket enrichment
  - Not related to outbound notifications

### Goals

1. Notify on PR merge (success path completion)
2. Alert on failures and max retries exceeded
3. Notify when tickets become blocked
4. Provide actionable links in messages (Notion, GitHub, logs)

---

## Use Cases

| Event                | Target Audience | Urgency | Example                                               |
| -------------------- | --------------- | ------- | ----------------------------------------------------- |
| PR Merged            | Team            | Info    | "✅ Ticket T-123 completed: 'Fix auth bug' merged"    |
| Max Retries Exceeded | Ops             | Warning | "⚠️ Ticket T-456 failed after 5 retries"              |
| Ticket Blocked       | Team            | Info    | "🚧 Ticket T-789 is now blocked: waiting on upstream" |
| Sync Failure         | Ops             | Error   | "❌ Notion sync failed for T-321"                     |

---

## Architecture Options

### Option A: Extend `retry-worker` Slack Module to Shared Package

**Approach:** Extract `slack.ts` from `retry-worker` into `@pipeline/shared` and reuse across workers.

**Pros:**

- Minimal new infrastructure
- Reuses existing webhook pattern
- Single Slack module to maintain

**Cons:**

- Each worker needs SLACK_WEBHOOK_URL env var
- Scatter notification logic across workers

### Option B: Dedicated `slack-notifier` Worker (Event-Driven)

**Approach:** Create a new worker that subscribes to a `slack-notifications` Pub/Sub topic. Other workers publish notification requests to this topic.

**Pros:**

- Centralized notification logic
- Clean separation of concerns
- Easy to add new notification types
- Single place for message formatting and templates
- Decoupled from business logic workers

**Cons:**

- Additional infrastructure (Cloud Run service, Pub/Sub topic)
- Slight latency for async notifications

### Option C: Extend `notion-sync` Worker with Notification Side-Effects

**Approach:** Add Slack notifications as a side-effect within `notion-sync` for state transitions.

**Pros:**

- Already handles state-related events
- No new service

**Cons:**

- Violates single responsibility
- Couples notification logic to Notion sync
- Not all events flow through notion-sync (e.g., blocked tickets)

---

## Recommended Approach: Option B (Dedicated Worker)

The dedicated `slack-notifier` worker is recommended because:

1. **Centralized templates:** All message formatting in one place
2. **Event-driven:** Uses existing Pub/Sub infrastructure pattern
3. **Testable:** Easy to unit test notification logic
4. **Extensible:** Future notifications (email, etc.) can be added
5. **Follows existing patterns:** Similar to `retry-worker` and `notion-sync`

---

## Notification Triggers and Message Formats

### 1. PR Merged (DONE Transition)

**Trigger:** `pr-checker` transitions ticket to `DONE` with `merged: true`

**Publisher:** `pr-checker` → inserts into notification outbox

**Message:**

```json
{
  "blocks": [
    {
      "type": "header",
      "text": { "type": "plain_text", "text": "✅ PR Merged", "emoji": true }
    },
    {
      "type": "section",
      "fields": [
        { "type": "mrkdwn", "text": "*Ticket:*\n<{{notionUrl}}|{{ticketTitle}}>" },
        { "type": "mrkdwn", "text": "*PR:*\n<{{prUrl}}|#{{prNumber}}>" }
      ]
    },
    {
      "type": "context",
      "elements": [{ "type": "mrkdwn", "text": "Merged at {{mergedAt}} | Cycle time: {{cycleTime}}" }]
    }
  ]
}
```

### 2. Max Retries Exceeded

**Trigger:** `retry-worker` reaches MAX_RETRIES

**Publisher:** `retry-worker` (already implemented, can be enhanced)

**Message:** Already implemented in [`apps/retry-worker/src/slack.ts`](file:///home/cbyrne/repos/ticket-to-pr-pipeline/apps/retry-worker/src/slack.ts)

### 3. Ticket Blocked

**Trigger:** State transition to `BLOCKED`

**Publisher:** `api-gateway` or worker performing the transition

**Message:**

```json
{
  "blocks": [
    {
      "type": "header",
      "text": { "type": "plain_text", "text": "🚧 Ticket Blocked", "emoji": true }
    },
    {
      "type": "section",
      "fields": [
        { "type": "mrkdwn", "text": "*Ticket:*\n<{{notionUrl}}|{{ticketTitle}}>" },
        { "type": "mrkdwn", "text": "*Blocked By:*\n{{blockReason}}" }
      ]
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": { "type": "plain_text", "text": "View in Notion" },
          "url": "{{notionUrl}}"
        }
      ]
    }
  ]
}
```

### 4. Sync/Processing Failure

**Trigger:** Critical sync errors in `notion-sync`

**Publisher:** `notion-sync` worker

**Message:**

````json
{
  "blocks": [
    {
      "type": "header",
      "text": { "type": "plain_text", "text": "❌ Sync Failed", "emoji": true }
    },
    {
      "type": "section",
      "fields": [
        { "type": "mrkdwn", "text": "*Ticket:*\n{{ticketId}}" },
        { "type": "mrkdwn", "text": "*Error:*\n```{{error}}```" }
      ]
    }
  ]
}
````

---

## Implementation Tasks

### Phase 1: Shared Slack Module (2-3 hours)

#### Task 1.1: Create `@pipeline/slack` Package

**File:** `packages/slack/package.json`

```json
{
  "name": "@pipeline/slack",
  "version": "1.0.0",
  "type": "module",
  "exports": {
    ".": "./dist/index.js"
  },
  "scripts": {
    "build": "tsc",
    "test": "vitest run"
  },
  "dependencies": {},
  "devDependencies": {
    "typescript": "^5.0.0",
    "vitest": "^1.0.0"
  }
}
```

**Verify:** `pnpm install` succeeds, package is linked

#### Task 1.2: Create Slack Client and Types

**File:** `packages/slack/src/types.ts`

```typescript
export type NotificationType = 'PR_MERGED' | 'MAX_RETRIES' | 'TICKET_BLOCKED' | 'SYNC_FAILURE'

export interface SlackNotification {
  type: NotificationType
  ticketId: string
  title?: string
  notionUrl?: string
  prUrl?: string
  prNumber?: number
  error?: string
  metadata?: Record<string, unknown>
}

export interface SlackBlock {
  type: string
  text?: { type: string; text: string; emoji?: boolean }
  fields?: Array<{ type: string; text: string }>
  elements?: Array<{ type: string; text?: { type: string; text: string }; url?: string; style?: string }>
}

export interface SlackMessage {
  text: string
  blocks: SlackBlock[]
}
```

**Verify:** TypeScript compiles without errors

#### Task 1.3: Create Message Formatters

**File:** `packages/slack/src/formatters.ts`

```typescript
import type { SlackNotification, SlackMessage } from './types.js'

export function formatPRMerged(notification: SlackNotification): SlackMessage {
  return {
    text: `✅ PR Merged: ${notification.title}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '✅ PR Merged', emoji: true },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Ticket:*\n<${notification.notionUrl}|${notification.title}>` },
          { type: 'mrkdwn', text: `*PR:*\n<${notification.prUrl}|#${notification.prNumber}>` },
        ],
      },
    ],
  }
}

export function formatMaxRetries(notification: SlackNotification): SlackMessage {
  return {
    text: `⚠️ Max Retries Exceeded: ${notification.ticketId}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '⚠️ Max Retries Exceeded', emoji: true },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Ticket ID:*\n${notification.ticketId}` },
          { type: 'mrkdwn', text: `*Error:*\n\`\`\`${notification.error}\`\`\`` },
        ],
      },
    ],
  }
}

export function formatTicketBlocked(notification: SlackNotification): SlackMessage {
  return {
    text: `🚧 Ticket Blocked: ${notification.title}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '🚧 Ticket Blocked', emoji: true },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Ticket:*\n<${notification.notionUrl}|${notification.title}>` },
          { type: 'mrkdwn', text: `*Reason:*\n${notification.metadata?.blockReason || 'Not specified'}` },
        ],
      },
    ],
  }
}

export function formatSyncFailure(notification: SlackNotification): SlackMessage {
  return {
    text: `❌ Sync Failed: ${notification.ticketId}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '❌ Sync Failed', emoji: true },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Ticket:*\n${notification.ticketId}` },
          { type: 'mrkdwn', text: `*Error:*\n\`\`\`${notification.error}\`\`\`` },
        ],
      },
    ],
  }
}
```

**Verify:** Unit tests pass

#### Task 1.4: Create Slack Client

**File:** `packages/slack/src/client.ts`

```typescript
import type { SlackNotification, SlackMessage } from './types.js'
import { formatPRMerged, formatMaxRetries, formatTicketBlocked, formatSyncFailure } from './formatters.js'

export interface SlackClientConfig {
  webhookUrl: string
  logger?: { info: (msg: string) => void; error: (msg: string) => void }
}

export class SlackClient {
  private webhookUrl: string
  private logger: { info: (msg: string) => void; error: (msg: string) => void }

  constructor(config: SlackClientConfig) {
    this.webhookUrl = config.webhookUrl
    this.logger = config.logger ?? console
  }

  async send(notification: SlackNotification): Promise<boolean> {
    const message = this.formatNotification(notification)

    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
      })

      if (!response.ok) {
        this.logger.error(`Slack webhook failed: ${response.status}`)
        return false
      }

      return true
    } catch (error) {
      this.logger.error(`Slack webhook error: ${error}`)
      return false
    }
  }

  private formatNotification(notification: SlackNotification): SlackMessage {
    switch (notification.type) {
      case 'PR_MERGED':
        return formatPRMerged(notification)
      case 'MAX_RETRIES':
        return formatMaxRetries(notification)
      case 'TICKET_BLOCKED':
        return formatTicketBlocked(notification)
      case 'SYNC_FAILURE':
        return formatSyncFailure(notification)
    }
  }
}
```

**Verify:** `pnpm build` succeeds in packages/slack

#### Task 1.5: Add Tests for Formatters

**File:** `packages/slack/src/formatters.test.ts`

```typescript
import { describe, it, expect } from 'vitest'
import { formatPRMerged, formatTicketBlocked, formatMaxRetries, formatSyncFailure } from './formatters.js'

describe('formatPRMerged', () => {
  it('formats PR merged notification', () => {
    const result = formatPRMerged({
      type: 'PR_MERGED',
      ticketId: 'T-123',
      title: 'Fix auth bug',
      notionUrl: 'https://notion.so/page',
      prUrl: 'https://github.com/org/repo/pull/42',
      prNumber: 42,
    })

    expect(result.text).toContain('PR Merged')
    expect(result.blocks[0].text?.text).toBe('✅ PR Merged')
    expect(result.blocks[1].fields?.[0].text).toContain('Fix auth bug')
  })
})

describe('formatTicketBlocked', () => {
  it('formats blocked notification with reason', () => {
    const result = formatTicketBlocked({
      type: 'TICKET_BLOCKED',
      ticketId: 'T-456',
      title: 'Implement feature X',
      notionUrl: 'https://notion.so/page',
      metadata: { blockReason: 'Waiting on design' },
    })

    expect(result.blocks[1].fields?.[1].text).toContain('Waiting on design')
  })
})
```

**Verify:** `pnpm test` passes

---

### Phase 2: Notification Outbox Table (1 hour)

#### Task 2.1: Create Migration for Notification Outbox

**File:** `db/migrations/20260203000001_create_notification_outbox.sql`

```sql
-- UP
CREATE TABLE notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id VARCHAR(255) NOT NULL,
  notification_type VARCHAR(50) NOT NULL,
  payload JSONB NOT NULL,
  published BOOLEAN DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  error TEXT,
  retry_count INTEGER DEFAULT 0
);

CREATE INDEX idx_notification_outbox_pending
  ON notification_outbox(created_at)
  WHERE published = FALSE;

CREATE INDEX idx_notification_outbox_ticket
  ON notification_outbox(ticket_id);

COMMENT ON TABLE notification_outbox IS 'Transactional outbox for Slack notifications';

-- DOWN
DROP TABLE notification_outbox;
```

**Verify:** `pnpm db:migrate` runs successfully

---

### Phase 3: Integrate with pr-checker (2 hours)

#### Task 3.1: Add Notification on PR Merge

**File:** `apps/pr-checker/src/handler.ts`

Add after the `transitionTicket` call for merged PRs:

```typescript
import { insertNotification } from './notification-outbox.js'

// In handlePRCheck, after transitionTicket for merged:
if (status.merged) {
  await transitionTicket(client, ticket.id, 'DONE', { mergedAt: status.mergedAt })

  // Queue notification
  await insertNotification(client, {
    ticketId: ticket.id,
    type: 'PR_MERGED',
    payload: {
      title: ticket.title,
      prUrl: ticket.github_pr_url,
      prNumber: ticket.github_pr_number,
      mergedAt: status.mergedAt,
    },
  })

  transitioned++
}
```

**Verify:** Notification row inserted when PR is merged

#### Task 3.2: Create Notification Outbox Helper

**File:** `apps/pr-checker/src/notification-outbox.ts`

```typescript
import type { PoolClient } from 'pg'

export interface NotificationRequest {
  ticketId: string
  type: string
  payload: Record<string, unknown>
}

export async function insertNotification(client: PoolClient, notification: NotificationRequest): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO notification_outbox (ticket_id, notification_type, payload)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [notification.ticketId, notification.type, JSON.stringify(notification.payload)]
  )
  return result.rows[0].id
}
```

**Verify:** Helper function works in integration test

---

### Phase 4: Create `slack-notifier` Worker (3-4 hours)

#### Task 4.1: Create Worker Scaffold

**Directory:** `apps/slack-notifier/`

**Files:**

- `package.json`
- `tsconfig.json`
- `Dockerfile`
- `vitest.config.ts`
- `src/index.ts`
- `src/handler.ts`

**File:** `apps/slack-notifier/src/index.ts`

```typescript
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { Pool } from 'pg'
import { createLogger } from '@pipeline/logger'
import { SlackClient } from '@pipeline/slack'
import { processNotifications } from './handler.js'

const logger = createLogger({ service: 'slack-notifier' })
const app = new Hono()

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
})

const slackClient = new SlackClient({
  webhookUrl: process.env.SLACK_WEBHOOK_URL!,
})

app.get('/health', async (c) => {
  try {
    await pool.query('SELECT 1')
    return c.json({ status: 'healthy' }, 200)
  } catch {
    return c.json({ status: 'unhealthy' }, 503)
  }
})

// Triggered by Cloud Scheduler
app.post('/process', async (c) => {
  const result = await processNotifications(pool, slackClient)
  logger.info({ processed: result.processed, failed: result.failed }, 'Processed notifications')
  return c.json(result)
})

const port = parseInt(process.env.PORT ?? '8080', 10)
serve({ fetch: app.fetch, port })
logger.info({ port }, 'Slack-notifier started')
```

**Verify:** Worker starts and health endpoint responds

#### Task 4.2: Create Handler

**File:** `apps/slack-notifier/src/handler.ts`

```typescript
import type { Pool } from 'pg'
import type { SlackClient } from '@pipeline/slack'
import type { SlackNotification, NotificationType } from '@pipeline/slack'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'slack-notifier' })

interface NotificationRow {
  id: string
  ticket_id: string
  notification_type: NotificationType
  payload: Record<string, unknown>
}

export async function processNotifications(
  pool: Pool,
  slackClient: SlackClient
): Promise<{ processed: number; failed: number }> {
  const client = await pool.connect()
  let processed = 0
  let failed = 0

  try {
    const result = await client.query<NotificationRow>(`
      SELECT id, ticket_id, notification_type, payload
      FROM notification_outbox
      WHERE published = FALSE
      ORDER BY created_at
      LIMIT 50
    `)

    for (const row of result.rows) {
      try {
        const notification: SlackNotification = {
          type: row.notification_type,
          ticketId: row.ticket_id,
          ...row.payload,
        }

        const success = await slackClient.send(notification)

        if (success) {
          await client.query(
            `UPDATE notification_outbox 
             SET published = TRUE, published_at = NOW()
             WHERE id = $1`,
            [row.id]
          )
          processed++
        } else {
          await client.query(
            `UPDATE notification_outbox 
             SET retry_count = retry_count + 1, error = 'Webhook failed'
             WHERE id = $1`,
            [row.id]
          )
          failed++
        }
      } catch (err) {
        logger.error({ err, notificationId: row.id }, 'Failed to send notification')
        failed++
      }
    }

    return { processed, failed }
  } finally {
    client.release()
  }
}
```

**Verify:** Integration test shows notifications are processed

---

### Phase 5: Terraform Infrastructure (1-2 hours)

#### Task 5.1: Add Cloud Run Service for slack-notifier

**File:** `terraform/cloud-run.tf` (add to existing)

```hcl
resource "google_cloud_run_v2_service" "slack_notifier" {
  name     = "slack-notifier-${var.environment}"
  location = var.region

  template {
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/pipeline/slack-notifier:${var.image_tag}"

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.database_url.secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "SLACK_WEBHOOK_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.slack_webhook.secret_id
            version = "latest"
          }
        }
      }
    }

    service_account = google_service_account.slack_notifier.email
  }
}

resource "google_service_account" "slack_notifier" {
  account_id   = "slack-notifier-${var.environment}"
  display_name = "Slack Notifier Service Account"
}
```

**Verify:** `terraform plan` shows new resources

#### Task 5.2: Add Cloud Scheduler Job

**File:** `terraform/scheduler.tf` (add to existing or create)

```hcl
resource "google_cloud_scheduler_job" "slack_notifier" {
  name        = "slack-notifier-${var.environment}"
  description = "Process pending Slack notifications"
  schedule    = "*/5 * * * *"  # Every 5 minutes
  time_zone   = "UTC"

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.slack_notifier.uri}/process"

    oidc_token {
      service_account_email = google_service_account.scheduler.email
    }
  }
}
```

**Verify:** Scheduler job appears in GCP console

---

### Phase 6: Add Notifications to Other Workers (2 hours)

#### Task 6.1: Add Blocked Notification in api-gateway

When a ticket transitions to BLOCKED, insert notification:

```typescript
// In state transition logic
if (newState === 'BLOCKED') {
  await insertNotification(client, {
    ticketId,
    type: 'TICKET_BLOCKED',
    payload: {
      title: ticket.title,
      notionUrl: ticket.notionUrl,
      blockReason: metadata.reason,
    },
  })
}
```

#### Task 6.2: Migrate retry-worker to Use Shared Package

Replace existing `slack.ts` with `@pipeline/slack` import:

```typescript
import { SlackClient } from '@pipeline/slack'

const slackClient = new SlackClient({
  webhookUrl: process.env.SLACK_WEBHOOK_URL!,
})

// In handler:
await slackClient.send({
  type: 'MAX_RETRIES',
  ticketId: ticket_id,
  error: error,
  metadata: { retryCount: retryCount },
})
```

---

## Configuration Requirements

### Environment Variables

| Variable            | Service                      | Description                               |
| ------------------- | ---------------------------- | ----------------------------------------- |
| `SLACK_WEBHOOK_URL` | slack-notifier, retry-worker | Incoming webhook URL from Slack           |
| `DATABASE_URL`      | slack-notifier               | Connection string for notification_outbox |

### Slack App Setup

1. Go to [Slack API Apps](https://api.slack.com/apps)
2. Create app or use existing "Pipeline Alerts" app
3. Enable Incoming Webhooks
4. Add webhook to desired channel (`#pipeline-alerts`)
5. Store webhook URL in Secret Manager:

```bash
echo -n "https://hooks.slack.com/services/YOUR/WEBHOOK/URL" | \
  gcloud secrets versions add slack-webhook-url-dev --data-file=-
```

### GCP Secret Manager

Secret already exists: `slack-webhook-url-{env}`

IAM bindings needed for new service account:

- `roles/secretmanager.secretAccessor` on `slack_webhook`
- `roles/secretmanager.secretAccessor` on `database_url`

---

## Testing Strategy

### Unit Tests

1. **Formatter tests:** Each notification type produces correct Block Kit structure
2. **Client tests:** Mock fetch, verify payloads and error handling
3. **Handler tests:** Mock DB and Slack client, verify outbox processing

### Integration Tests

1. **Outbox insertion:** Verify notifications inserted during state transitions
2. **End-to-end:** Insert notification, run processor, verify marked as published
3. **Error handling:** Webhook failures increment retry_count

### Manual Testing

1. Create test notification in outbox:

   ```sql
   INSERT INTO notification_outbox (ticket_id, notification_type, payload)
   VALUES ('test-123', 'PR_MERGED', '{"title": "Test", "prUrl": "https://github.com", "prNumber": 1}');
   ```

2. Hit `/process` endpoint:

   ```bash
   curl -X POST http://localhost:8080/process
   ```

3. Verify message appears in Slack channel

### Load Testing

- Process 100 pending notifications
- Verify rate limiting doesn't cause webhook failures
- Monitor memory/CPU usage

---

## Rollout Plan

1. **Phase 1:** Deploy `@pipeline/slack` package (no user-facing changes)
2. **Phase 2:** Deploy migration (adds empty table)
3. **Phase 3:** Deploy `slack-notifier` worker (processes empty table)
4. **Phase 4:** Deploy updated `pr-checker` (starts inserting notifications)
5. **Phase 5:** Deploy updated `retry-worker` (uses shared package)
6. **Phase 6:** Enable scheduler job (starts regular processing)

---

## Verification Checklist

- [ ] `@pipeline/slack` package builds and tests pass
- [ ] Migration creates `notification_outbox` table
- [ ] `slack-notifier` worker deploys and health check passes
- [ ] Cloud Scheduler job triggers processor
- [ ] PR merge creates notification in outbox
- [ ] Notifications appear in Slack within 5 minutes
- [ ] Retry logic works for webhook failures
- [ ] Monitoring alerts configured for notification failures
