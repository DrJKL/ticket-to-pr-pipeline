# Distributed Pipeline Architecture

A scalable, distributed system for tracking ticket-to-PR pipelines across a fleet of agent VMs with reliable Notion synchronization.

## Table of Contents

- [State Machine](#state-machine)
- [Architecture Overview](#architecture-overview)
- [Data Layer](#data-layer)
- [Message Layer](#message-layer)
- [Compute Layer](#compute-layer)
- [Agent Integration](#agent-integration)
- [Deployment](#deployment)
- [Cost Estimates](#cost-estimates)

---

## State Machine

### Ticket States

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           TICKET STATE MACHINE                              │
└─────────────────────────────────────────────────────────────────────────────┘

    ┌──────────┐
    │  INTAKE  │ ◀── ticket-intake skill creates ticket
    └────┬─────┘
         │ research_started
         ▼
    ┌──────────┐
    │ RESEARCH │ ◀── research-orchestrator running
    └────┬─────┘
         │ research_complete
         ▼
    ┌──────────┐
    │ PLANNING │ ◀── plan-generator, pr-split-advisor, tdd-assessor
    └────┬─────┘
         │ plan_approved
         ▼
    ┌──────────────┐
    │IMPLEMENTATION│ ◀── code changes, quality gates
    └────┬─────────┘
         │ pr_created
         ▼
    ┌──────────┐
    │PR_CREATED│ ◀── pr-creator submitted PR
    └────┬─────┘
         │ pr_merged (detected by pr-checker worker)
         ▼
    ┌──────────┐
    │   DONE   │ ◀── notion-sync worker updated Notion
    └──────────┘

    ─────────────────────────────────────────────────────────────────
    TERMINAL STATES (can transition from any state):

         │ abandoned / blocked / failed
         ▼
    ┌──────────┐
    │ TERMINAL │ ◀── ABANDONED | BLOCKED | FAILED
    └──────────┘
```

### State Definitions

| State | Description | Notion Status | Entry Trigger |
|-------|-------------|---------------|---------------|
| `INTAKE` | Ticket parsed, run initialized | In Progress | `ticket-intake` skill |
| `RESEARCH` | Gathering context via subagents | In Progress | Research started |
| `PLANNING` | Creating implementation plan | In Progress | Research approved |
| `IMPLEMENTATION` | Writing code, running tests | In Progress | Plan approved |
| `PR_CREATED` | PR submitted, awaiting merge | In Review | PR URL captured |
| `DONE` | PR merged, ticket complete | Done | PR merge detected |
| `BLOCKED` | Waiting on external dependency | In Progress | Manual transition |
| `ABANDONED` | Ticket cancelled or superseded | Not Started | Manual transition |
| `FAILED` | Unrecoverable error | In Progress | Error threshold |

### Valid Transitions

```typescript
const VALID_TRANSITIONS: Record<State, State[]> = {
  INTAKE:         ['RESEARCH', 'BLOCKED', 'ABANDONED'],
  RESEARCH:       ['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PLANNING:       ['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED'],
  IMPLEMENTATION: ['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PR_CREATED:     ['DONE', 'IMPLEMENTATION', 'ABANDONED', 'FAILED'],
  DONE:           [],  // Terminal
  BLOCKED:        ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'ABANDONED'],
  ABANDONED:      [],  // Terminal
  FAILED:         ['INTAKE'],  // Can retry from beginning
};
```

### Notion Status Mapping

| Pipeline State(s) | Notion Status | Sync Direction |
|-------------------|---------------|----------------|
| INTAKE, RESEARCH, PLANNING, IMPLEMENTATION, BLOCKED | In Progress | Pipeline → Notion |
| PR_CREATED | In Review | Pipeline → Notion |
| DONE | Done | Pipeline → Notion |
| ABANDONED | Not Started | Pipeline → Notion |

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              AGENT VM FLEET                                 │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐           │
│  │   VM 1      │ │   VM 2      │ │   VM 3      │ │   VM N      │           │
│  │  Amp Agent  │ │  Amp Agent  │ │  Amp Agent  │ │  Amp Agent  │           │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘ └──────┬──────┘           │
│         │               │               │               │                   │
│         └───────────────┴───────────────┴───────────────┘                   │
│                                   │                                          │
│                    Write ticket state via API                                │
└───────────────────────────────────┼──────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                          GOOGLE CLOUD PLATFORM                              │
│                                                                             │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │                         DATA LAYER                                   │   │
│  │  ┌─────────────────────┐       ┌─────────────────────┐              │   │
│  │  │    Cloud SQL        │       │   Redis             │              │   │
│  │  │    (Postgres)       │       │   (Memorystore/     │              │   │
│  │  │                     │       │    Upstash)         │              │   │
│  │  │  • tickets          │       │                     │              │   │
│  │  │  • sync_queue       │       │  • distributed locks│              │   │
│  │  │  • sync_log         │       │  • rate limiting    │              │   │
│  │  │  • state_history    │       │  • caching          │              │   │
│  │  └─────────────────────┘       └─────────────────────┘              │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                                                             │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │                        MESSAGE LAYER                                 │   │
│  │                       (Cloud Pub/Sub)                                │   │
│  │                                                                      │   │
│  │  ┌───────────────────┐  ┌───────────────────┐  ┌─────────────────┐  │   │
│  │  │ pr-check-requests │  │ notion-sync-reqs  │  │ dead-letter-q   │  │   │
│  │  │                   │  │                   │  │                 │  │   │
│  │  │ Trigger: 4h cron  │  │ Trigger: on-demand│  │ Trigger: failure│  │   │
│  │  └─────────┬─────────┘  └─────────┬─────────┘  └────────┬────────┘  │   │
│  │            │                      │                     │           │   │
│  └────────────┼──────────────────────┼─────────────────────┼───────────┘   │
│               │                      │                     │               │
│  ┌────────────┼──────────────────────┼─────────────────────┼───────────┐   │
│  │            ▼                      ▼                     ▼           │   │
│  │                        COMPUTE LAYER                                │   │
│  │                       (Cloud Run)                                   │   │
│  │                                                                     │   │
│  │  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐     │   │
│  │  │   pr-checker    │  │   notion-sync   │  │  retry-worker   │     │   │
│  │  │                 │  │                 │  │                 │     │   │
│  │  │ • Batch check   │  │ • Update Notion │  │ • Exp backoff   │     │   │
│  │  │   PR status     │  │ • Validate state│  │ • DLQ consumer  │     │   │
│  │  │ • Queue syncs   │  │ • Log results   │  │ • Alert on max  │     │   │
│  │  └────────┬────────┘  └────────┬────────┘  └────────┬────────┘     │   │
│  │           │                    │                    │              │   │
│  └───────────┼────────────────────┼────────────────────┼──────────────┘   │
│              │                    │                    │                   │
└──────────────┼────────────────────┼────────────────────┼───────────────────┘
               │                    │                    │
               ▼                    ▼                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           EXTERNAL APIS                                     │
│                                                                             │
│  ┌─────────────────────────┐       ┌─────────────────────────┐             │
│  │      GitHub API         │       │      Notion API         │             │
│  │                         │       │                         │             │
│  │  • GET /repos/:pr       │       │  • PATCH /pages/:id     │             │
│  │  • Check merge status   │       │  • Update properties    │             │
│  └─────────────────────────┘       └─────────────────────────┘             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Data Layer

### Database Schema

```sql
-- ============================================================================
-- TICKETS: Core ticket tracking
-- ============================================================================
CREATE TABLE tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    
    -- Identifiers
    notion_page_id TEXT NOT NULL UNIQUE,
    github_pr_url TEXT,
    github_pr_number INT,
    github_repo TEXT,  -- 'owner/repo' format
    
    -- State machine
    state TEXT NOT NULL DEFAULT 'INTAKE'
        CHECK (state IN ('INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 
                         'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED')),
    previous_state TEXT,
    state_changed_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Notion sync state
    notion_status TEXT,  -- Last known Notion status
    notion_synced_at TIMESTAMPTZ,
    notion_sync_error TEXT,
    
    -- Metadata
    title TEXT,
    source TEXT DEFAULT 'notion' CHECK (source IN ('notion', 'github')),
    agent_vm_id TEXT,  -- Which VM is working on this
    
    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    
    -- Flexible metadata (slack links, labels, etc.)
    metadata JSONB DEFAULT '{}'
);

-- ============================================================================
-- STATE_HISTORY: Audit trail of all state transitions
-- ============================================================================
CREATE TABLE state_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    
    from_state TEXT,
    to_state TEXT NOT NULL,
    
    trigger TEXT,  -- What caused the transition
    actor TEXT,    -- 'agent:vm-1', 'worker:pr-checker', 'manual:user@email'
    
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- SYNC_QUEUE: Reliable delivery queue for Notion updates
-- ============================================================================
CREATE TABLE sync_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    
    -- Action details
    action TEXT NOT NULL,  -- 'update_status', 'update_pr_url', 'mark_done'
    payload JSONB NOT NULL,
    
    -- Processing state
    status TEXT DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD')),
    
    -- Retry logic
    retry_count INT DEFAULT 0,
    max_retries INT DEFAULT 5,
    next_retry_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Results
    error_message TEXT,
    processed_by TEXT,  -- Worker instance ID
    
    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    
    -- Idempotency
    idempotency_key TEXT UNIQUE
);

-- ============================================================================
-- SYNC_LOG: Permanent log of all sync attempts
-- ============================================================================
CREATE TABLE sync_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    queue_item_id UUID REFERENCES sync_queue(id) ON DELETE SET NULL,
    
    action TEXT NOT NULL,
    source TEXT NOT NULL,  -- 'agent', 'pr-checker', 'notion-sync', 'retry-worker'
    
    request_payload JSONB,
    response_payload JSONB,
    
    result TEXT NOT NULL CHECK (result IN ('success', 'error', 'skipped')),
    error_details TEXT,
    duration_ms INT,
    
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- INDEXES
-- ============================================================================
CREATE INDEX idx_tickets_state ON tickets(state);
CREATE INDEX idx_tickets_notion_page_id ON tickets(notion_page_id);
CREATE INDEX idx_tickets_github_pr ON tickets(github_repo, github_pr_number);
CREATE INDEX idx_tickets_updated ON tickets(updated_at DESC);

CREATE INDEX idx_state_history_ticket ON state_history(ticket_id, created_at DESC);

CREATE INDEX idx_sync_queue_pending ON sync_queue(status, next_retry_at) 
    WHERE status IN ('PENDING', 'FAILED');
CREATE INDEX idx_sync_queue_processing ON sync_queue(status, started_at) 
    WHERE status = 'PROCESSING';

CREATE INDEX idx_sync_log_ticket ON sync_log(ticket_id, created_at DESC);

-- ============================================================================
-- FUNCTIONS
-- ============================================================================

-- Transition state with validation
CREATE OR REPLACE FUNCTION transition_state(
    p_ticket_id UUID,
    p_new_state TEXT,
    p_trigger TEXT,
    p_actor TEXT
) RETURNS BOOLEAN AS $$
DECLARE
    v_current_state TEXT;
    v_valid_transitions TEXT[];
BEGIN
    SELECT state INTO v_current_state FROM tickets WHERE id = p_ticket_id FOR UPDATE;
    
    -- Define valid transitions
    v_valid_transitions := CASE v_current_state
        WHEN 'INTAKE' THEN ARRAY['RESEARCH', 'BLOCKED', 'ABANDONED']
        WHEN 'RESEARCH' THEN ARRAY['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PLANNING' THEN ARRAY['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED']
        WHEN 'IMPLEMENTATION' THEN ARRAY['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PR_CREATED' THEN ARRAY['DONE', 'IMPLEMENTATION', 'ABANDONED', 'FAILED']
        WHEN 'BLOCKED' THEN ARRAY['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'ABANDONED']
        WHEN 'FAILED' THEN ARRAY['INTAKE']
        ELSE ARRAY[]::TEXT[]
    END;
    
    IF NOT p_new_state = ANY(v_valid_transitions) THEN
        RAISE EXCEPTION 'Invalid transition: % -> %', v_current_state, p_new_state;
    END IF;
    
    -- Update ticket
    UPDATE tickets SET
        previous_state = state,
        state = p_new_state,
        state_changed_at = NOW(),
        updated_at = NOW(),
        completed_at = CASE WHEN p_new_state = 'DONE' THEN NOW() ELSE completed_at END
    WHERE id = p_ticket_id;
    
    -- Log transition
    INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor)
    VALUES (p_ticket_id, v_current_state, p_new_state, p_trigger, p_actor);
    
    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

-- Claim a queue item for processing (with locking)
CREATE OR REPLACE FUNCTION claim_sync_item(p_worker_id TEXT)
RETURNS UUID AS $$
DECLARE
    v_item_id UUID;
BEGIN
    SELECT id INTO v_item_id
    FROM sync_queue
    WHERE status IN ('PENDING', 'FAILED')
      AND next_retry_at <= NOW()
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
    
    IF v_item_id IS NOT NULL THEN
        UPDATE sync_queue SET
            status = 'PROCESSING',
            started_at = NOW(),
            processed_by = p_worker_id
        WHERE id = v_item_id;
    END IF;
    
    RETURN v_item_id;
END;
$$ LANGUAGE plpgsql;
```

### Redis Usage (Optional)

```typescript
// Redis keys and their purposes
const REDIS_KEYS = {
  // Distributed lock for PR checking (prevent duplicate work)
  PR_CHECK_LOCK: 'lock:pr-check:{repo}:{pr_number}',
  
  // Rate limiting for Notion API (3 req/sec)
  NOTION_RATE_LIMIT: 'ratelimit:notion:{minute}',
  
  // Cache GitHub PR status (TTL: 5 min)
  PR_STATUS_CACHE: 'cache:pr:{repo}:{pr_number}',
  
  // Worker heartbeat
  WORKER_HEARTBEAT: 'worker:heartbeat:{worker_id}',
};
```

---

## Message Layer

### Pub/Sub Topics

| Topic | Purpose | Publisher | Subscriber |
|-------|---------|-----------|------------|
| `pr-check-requests` | Trigger PR status checks | Cloud Scheduler | pr-checker worker |
| `notion-sync-requests` | Queue Notion updates | Agents, pr-checker | notion-sync worker |
| `dead-letter-queue` | Failed sync attempts | notion-sync | retry-worker |

### Message Schemas

```typescript
// pr-check-requests
interface PRCheckRequest {
  type: 'batch' | 'single';
  ticket_id?: string;  // For single checks
  triggered_by: 'scheduler' | 'manual' | 'webhook';
  timestamp: string;
}

// notion-sync-requests
interface NotionSyncRequest {
  ticket_id: string;
  action: 'update_status' | 'update_pr_url' | 'mark_done';
  payload: {
    notion_page_id: string;
    status?: string;
    pr_url?: string;
  };
  idempotency_key: string;
  retry_count: number;
}

// dead-letter-queue
interface DeadLetterMessage {
  original_topic: string;
  original_message: NotionSyncRequest;
  error: string;
  failed_at: string;
  retry_count: number;
}
```

---

## Compute Layer

### Worker: pr-checker

Runs on schedule (every 4 hours) to detect merged PRs.

```typescript
// workers/pr-checker/index.ts
import { PubSub } from '@google-cloud/pubsub';
import { Octokit } from '@octokit/rest';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const pubsub = new PubSub();
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

export async function handlePRCheck(message: PRCheckRequest) {
  // Get all tickets in PR_CREATED state
  const { rows: tickets } = await pool.query(`
    SELECT id, notion_page_id, github_repo, github_pr_number
    FROM tickets
    WHERE state = 'PR_CREATED'
      AND github_pr_number IS NOT NULL
  `);

  for (const ticket of tickets) {
    const [owner, repo] = ticket.github_repo.split('/');
    
    try {
      const { data: pr } = await octokit.pulls.get({
        owner,
        repo,
        pull_number: ticket.github_pr_number,
      });

      if (pr.merged) {
        // Transition state
        await pool.query(`SELECT transition_state($1, 'DONE', 'pr_merged', 'worker:pr-checker')`, 
          [ticket.id]);

        // Queue Notion sync
        await pubsub.topic('notion-sync-requests').publish(Buffer.from(JSON.stringify({
          ticket_id: ticket.id,
          action: 'mark_done',
          payload: {
            notion_page_id: ticket.notion_page_id,
            status: 'Done',
          },
          idempotency_key: `done:${ticket.id}:${Date.now()}`,
          retry_count: 0,
        })));

        console.log(`Ticket ${ticket.id}: PR merged, queued Notion update`);
      } else if (pr.state === 'closed') {
        // PR closed without merge
        await pool.query(`SELECT transition_state($1, 'ABANDONED', 'pr_closed', 'worker:pr-checker')`,
          [ticket.id]);
      }
    } catch (error) {
      console.error(`Error checking PR for ticket ${ticket.id}:`, error);
    }
  }
}
```

### Worker: notion-sync

Processes Notion API updates with rate limiting.

```typescript
// workers/notion-sync/index.ts
import { Client } from '@notionhq/client';
import { Pool } from 'pg';
import { Redis } from 'ioredis';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const notion = new Client({ auth: process.env.NOTION_API_KEY });
const redis = new Redis(process.env.REDIS_URL);

const RATE_LIMIT = 3; // requests per second

export async function handleNotionSync(message: NotionSyncRequest) {
  const workerId = process.env.WORKER_ID || 'notion-sync-1';
  
  // Rate limiting
  const rateLimitKey = `ratelimit:notion:${Math.floor(Date.now() / 1000)}`;
  const count = await redis.incr(rateLimitKey);
  await redis.expire(rateLimitKey, 2);
  
  if (count > RATE_LIMIT) {
    // Re-queue with delay
    throw new Error('RATE_LIMITED');
  }

  const startTime = Date.now();

  try {
    // Map action to Notion update
    const properties: Record<string, any> = {};
    
    if (message.action === 'update_status' || message.action === 'mark_done') {
      properties['Status'] = { select: { name: message.payload.status } };
    }
    
    if (message.action === 'update_pr_url' && message.payload.pr_url) {
      properties['GitHub PR'] = { url: message.payload.pr_url };
    }

    await notion.pages.update({
      page_id: message.payload.notion_page_id,
      properties,
    });

    // Update ticket sync state
    await pool.query(`
      UPDATE tickets SET
        notion_status = $2,
        notion_synced_at = NOW(),
        notion_sync_error = NULL
      WHERE id = $1
    `, [message.ticket_id, message.payload.status]);

    // Log success
    await pool.query(`
      INSERT INTO sync_log (ticket_id, action, source, request_payload, result, duration_ms)
      VALUES ($1, $2, $3, $4, 'success', $5)
    `, [message.ticket_id, message.action, workerId, message.payload, Date.now() - startTime]);

  } catch (error) {
    // Log failure
    await pool.query(`
      INSERT INTO sync_log (ticket_id, action, source, request_payload, result, error_details, duration_ms)
      VALUES ($1, $2, $3, $4, 'error', $5, $6)
    `, [message.ticket_id, message.action, workerId, message.payload, error.message, Date.now() - startTime]);

    // Update ticket error state
    await pool.query(`
      UPDATE tickets SET notion_sync_error = $2 WHERE id = $1
    `, [message.ticket_id, error.message]);

    throw error; // Trigger retry/DLQ
  }
}
```

### Worker: retry-worker

Handles failed messages from DLQ with exponential backoff.

```typescript
// workers/retry-worker/index.ts
import { PubSub } from '@google-cloud/pubsub';

const pubsub = new PubSub();

const BACKOFF_BASE = 60; // 1 minute
const MAX_RETRIES = 5;

export async function handleDeadLetter(message: DeadLetterMessage) {
  if (message.retry_count >= MAX_RETRIES) {
    // Alert and mark as dead
    console.error(`Message exceeded max retries: ${JSON.stringify(message)}`);
    // TODO: Send alert to Slack/PagerDuty
    return;
  }

  const backoffSeconds = BACKOFF_BASE * Math.pow(2, message.retry_count);
  
  // Re-publish to original topic with delay
  const retryMessage = {
    ...message.original_message,
    retry_count: message.retry_count + 1,
  };

  // Use Cloud Tasks for delayed delivery, or just re-queue
  await pubsub.topic(message.original_topic).publish(
    Buffer.from(JSON.stringify(retryMessage)),
    { 
      'retry-after': backoffSeconds.toString(),
    }
  );

  console.log(`Retrying message in ${backoffSeconds}s (attempt ${message.retry_count + 1})`);
}
```

---

## Agent Integration

### TypeScript Client Library

```typescript
// lib/pipeline-db.ts
import { Pool } from 'pg';
import { PubSub } from '@google-cloud/pubsub';

export class PipelineDB {
  private pool: Pool;
  private pubsub: PubSub;
  private agentId: string;

  constructor(config: { databaseUrl: string; agentId: string }) {
    this.pool = new Pool({ connectionString: config.databaseUrl });
    this.pubsub = new PubSub();
    this.agentId = config.agentId;
  }

  // Create a new ticket from intake
  async createTicket(data: {
    notionPageId: string;
    title: string;
    source?: 'notion' | 'github';
    metadata?: Record<string, any>;
  }): Promise<string> {
    const { rows } = await this.pool.query(`
      INSERT INTO tickets (notion_page_id, title, source, agent_vm_id, metadata)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (notion_page_id) DO UPDATE SET
        title = EXCLUDED.title,
        agent_vm_id = EXCLUDED.agent_vm_id,
        updated_at = NOW()
      RETURNING id
    `, [data.notionPageId, data.title, data.source || 'notion', this.agentId, data.metadata || {}]);

    return rows[0].id;
  }

  // Transition ticket state
  async transitionState(ticketId: string, newState: string, trigger: string): Promise<void> {
    await this.pool.query(
      `SELECT transition_state($1, $2, $3, $4)`,
      [ticketId, newState, trigger, `agent:${this.agentId}`]
    );
  }

  // Update PR info and queue Notion sync
  async setPRCreated(ticketId: string, prUrl: string): Promise<void> {
    const match = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
    if (!match) throw new Error(`Invalid PR URL: ${prUrl}`);

    const [, repo, prNumber] = match;

    await this.pool.query(`
      UPDATE tickets SET
        github_pr_url = $2,
        github_pr_number = $3,
        github_repo = $4,
        updated_at = NOW()
      WHERE id = $1
    `, [ticketId, prUrl, parseInt(prNumber), repo]);

    await this.transitionState(ticketId, 'PR_CREATED', 'pr_submitted');

    // Queue Notion sync
    await this.queueNotionSync(ticketId, 'update_pr_url', { pr_url: prUrl });
    await this.queueNotionSync(ticketId, 'update_status', { status: 'In Review' });
  }

  // Queue a Notion sync action
  async queueNotionSync(ticketId: string, action: string, payload: Record<string, any>): Promise<void> {
    const { rows } = await this.pool.query(
      `SELECT notion_page_id FROM tickets WHERE id = $1`,
      [ticketId]
    );

    const message = {
      ticket_id: ticketId,
      action,
      payload: { notion_page_id: rows[0].notion_page_id, ...payload },
      idempotency_key: `${action}:${ticketId}:${Date.now()}`,
      retry_count: 0,
    };

    await this.pubsub.topic('notion-sync-requests').publish(
      Buffer.from(JSON.stringify(message))
    );
  }

  // Get current ticket state
  async getTicket(ticketId: string): Promise<Ticket | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM tickets WHERE id = $1`,
      [ticketId]
    );
    return rows[0] || null;
  }

  // Find ticket by Notion page ID
  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM tickets WHERE notion_page_id = $1`,
      [notionPageId]
    );
    return rows[0] || null;
  }
}
```

### Skill Integration Example

```typescript
// In ticket-intake skill, replace local file writes with DB calls

import { PipelineDB } from './lib/pipeline-db';

const db = new PipelineDB({
  databaseUrl: process.env.DATABASE_URL!,
  agentId: process.env.VM_ID || 'local',
});

// Instead of:
// fs.writeFileSync(`${RUNS_DIR}/${ticketId}/status.json`, ...)

// Use:
const ticketId = await db.createTicket({
  notionPageId: pageId,
  title: ticketData.title,
  source: 'notion',
  metadata: ticketData,
});

await db.transitionState(ticketId, 'RESEARCH', 'intake_complete');
```

---

## Deployment

### Infrastructure as Code (Terraform)

```hcl
# terraform/main.tf

# Cloud SQL
resource "google_sql_database_instance" "pipeline" {
  name             = "pipeline-db"
  database_version = "POSTGRES_15"
  region           = var.region

  settings {
    tier = "db-f1-micro"  # $10/mo
    
    backup_configuration {
      enabled = true
    }
  }
}

resource "google_sql_database" "pipeline" {
  name     = "pipeline"
  instance = google_sql_database_instance.pipeline.name
}

# Pub/Sub Topics
resource "google_pubsub_topic" "pr_check" {
  name = "pr-check-requests"
}

resource "google_pubsub_topic" "notion_sync" {
  name = "notion-sync-requests"
}

resource "google_pubsub_topic" "dead_letter" {
  name = "dead-letter-queue"
}

# Cloud Scheduler
resource "google_cloud_scheduler_job" "pr_check" {
  name     = "pr-check-scheduler"
  schedule = "0 */4 * * *"  # Every 4 hours

  pubsub_target {
    topic_name = google_pubsub_topic.pr_check.id
    data       = base64encode(jsonencode({
      type         = "batch"
      triggered_by = "scheduler"
    }))
  }
}

# Cloud Run Services
resource "google_cloud_run_service" "pr_checker" {
  name     = "pr-checker"
  location = var.region

  template {
    spec {
      containers {
        image = "gcr.io/${var.project}/pr-checker:latest"
        
        env {
          name  = "DATABASE_URL"
          value = "postgres://..."
        }
      }
    }
  }
}

# Pub/Sub Push Subscription to Cloud Run
resource "google_pubsub_subscription" "pr_check_push" {
  name  = "pr-check-push"
  topic = google_pubsub_topic.pr_check.name

  push_config {
    push_endpoint = google_cloud_run_service.pr_checker.status[0].url
  }
}
```

---

## Cost Estimates

| Component | Service | Tier | Monthly Cost |
|-----------|---------|------|--------------|
| Database | Cloud SQL Postgres | db-f1-micro | ~$10 |
| Cache (optional) | Memorystore Redis | 1GB Basic | ~$35 |
| Cache (alternative) | Upstash Redis | Free tier | $0 |
| Message Queue | Cloud Pub/Sub | First 10GB free | ~$0-5 |
| Workers | Cloud Run | First 2M requests free | ~$0-10 |
| Scheduler | Cloud Scheduler | 3 jobs free | $0 |
| **Total** | | | **$10-60/mo** |

---

## Architecture Decisions

### Decision 1: Redis for Queue Coordination

**Choice**: GCP Memorystore Redis (1GB Basic, ~$35/mo)

**Rationale**:
- Distributed locks for preventing duplicate PR checks
- Rate limiting for Notion API (3 req/sec)
- Fast caching of PR status (avoid GitHub API rate limits)
- Worker heartbeats for health monitoring

### Decision 2: API Gateway (not Direct DB)

**Choice**: Cloud Run API Gateway in front of database

**Rationale**:

| Factor | Direct DB | API Gateway |
|--------|-----------|-------------|
| Connection limits | ❌ Cloud SQL db-f1-micro = 100 max connections | ✅ Gateway pools connections |
| Security | ❌ DB creds on every VM | ✅ Creds only in gateway |
| Schema evolution | ❌ Breaking changes affect all VMs | ✅ Gateway absorbs changes |
| Audit logging | ❌ Scattered across VMs | ✅ Centralized |
| Rate limiting | ❌ Per-VM implementation | ✅ Central enforcement |

**API Gateway Design**:

```
┌──────────────┐     ┌──────────────────┐     ┌──────────────┐
│  Agent VMs   │────▶│  Cloud Run API   │────▶│  Cloud SQL   │
│              │     │  (pipeline-api)  │     │  (Postgres)  │
└──────────────┘     └──────────────────┘     └──────────────┘
                              │
                              ▼
                     ┌──────────────┐
                     │    Redis     │
                     │  (caching)   │
                     └──────────────┘
```

### Decision 3: Full Database Migration

**Choice**: All ticket state in Postgres, no local `runs/` files

**Rationale**:
- Single source of truth across all VMs
- No sync issues between local files and DB
- Enables cross-VM ticket handoff
- Full audit trail in database

**Migration path**:
1. New tickets go to DB only
2. Existing `runs/` data migrated via one-time script
3. Skills updated to use API client instead of file I/O

---

## API Gateway Specification

### Endpoints

```yaml
# Pipeline API v1
openapi: 3.0.0
info:
  title: Pipeline API
  version: 1.0.0

paths:
  /v1/tickets:
    post:
      summary: Create a new ticket
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateTicket'
      responses:
        201:
          description: Ticket created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Ticket'

    get:
      summary: List tickets
      parameters:
        - name: state
          in: query
          schema:
            type: string
            enum: [INTAKE, RESEARCH, PLANNING, IMPLEMENTATION, PR_CREATED, DONE]
        - name: agent_id
          in: query
          schema:
            type: string
      responses:
        200:
          description: List of tickets

  /v1/tickets/{id}:
    get:
      summary: Get ticket by ID
    patch:
      summary: Update ticket fields

  /v1/tickets/{id}/transition:
    post:
      summary: Transition ticket state
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                to_state:
                  type: string
                trigger:
                  type: string
      responses:
        200:
          description: State transitioned

  /v1/tickets/{id}/pr:
    post:
      summary: Set PR created
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                pr_url:
                  type: string

  /v1/tickets/by-notion/{notion_page_id}:
    get:
      summary: Find ticket by Notion page ID

  /v1/sync/queue:
    post:
      summary: Queue a Notion sync action

  /v1/health:
    get:
      summary: Health check

components:
  schemas:
    CreateTicket:
      type: object
      required:
        - notion_page_id
        - title
      properties:
        notion_page_id:
          type: string
        title:
          type: string
        source:
          type: string
          enum: [notion, github]
        metadata:
          type: object

    Ticket:
      type: object
      properties:
        id:
          type: string
          format: uuid
        notion_page_id:
          type: string
        state:
          type: string
        github_pr_url:
          type: string
        created_at:
          type: string
          format: date-time
```

### Authentication

```typescript
// API uses service account JWT for VM authentication
// Each VM gets a unique service account

interface AuthConfig {
  // GCP Workload Identity - VMs get tokens automatically
  audience: 'https://pipeline-api.run.app';
  
  // Or: API key per VM (simpler but less secure)
  apiKey: process.env.PIPELINE_API_KEY;
}

// Middleware
async function authenticate(req: Request): Promise<AgentIdentity> {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  // Verify with GCP
  const ticket = await verifyIdToken(token, { audience: config.audience });
  
  return {
    agentId: ticket.sub,
    email: ticket.email,
  };
}
```

### Rate Limiting

```typescript
// Per-agent rate limits
const RATE_LIMITS = {
  'POST /v1/tickets': { window: '1m', max: 60 },
  'POST /v1/tickets/:id/transition': { window: '1m', max: 120 },
  'POST /v1/sync/queue': { window: '1m', max: 30 },
};
```

---

## Updated Client Library

```typescript
// lib/pipeline-client.ts
// Uses API Gateway instead of direct DB access

export class PipelineClient {
  private baseUrl: string;
  private agentId: string;
  private token: string;

  constructor(config: { apiUrl: string; agentId: string }) {
    this.baseUrl = config.apiUrl;
    this.agentId = config.agentId;
  }

  private async getToken(): Promise<string> {
    // GCP Workload Identity - get token from metadata server
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=' + this.baseUrl,
      { headers: { 'Metadata-Flavor': 'Google' } }
    );
    return res.text();
  }

  private async request<T>(method: string, path: string, body?: any): Promise<T> {
    const token = await this.getToken();
    
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Agent-ID': this.agentId,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const error = await res.json();
      throw new PipelineAPIError(res.status, error.message);
    }

    return res.json();
  }

  // Create a new ticket
  async createTicket(data: CreateTicketRequest): Promise<Ticket> {
    return this.request('POST', '/v1/tickets', data);
  }

  // Get ticket by ID
  async getTicket(id: string): Promise<Ticket> {
    return this.request('GET', `/v1/tickets/${id}`);
  }

  // Find by Notion page ID
  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-notion/${notionPageId}`);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  // Transition state
  async transitionState(id: string, toState: string, trigger: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/transition`, { to_state: toState, trigger });
  }

  // Set PR created
  async setPRCreated(id: string, prUrl: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/pr`, { pr_url: prUrl });
  }

  // Queue Notion sync
  async queueSync(id: string, action: string, payload: any): Promise<void> {
    await this.request('POST', '/v1/sync/queue', { ticket_id: id, action, payload });
  }
}

// Usage in skills:
const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://pipeline-api.run.app',
  agentId: process.env.VM_ID || 'local-dev',
});

// Create ticket
const ticket = await client.createTicket({
  notion_page_id: pageId,
  title: 'Fix bug in auth flow',
  source: 'notion',
  metadata: { priority: 'high' },
});

// Transition to research
await client.transitionState(ticket.id, 'RESEARCH', 'intake_complete');
```

---

## Additional Decisions

### Decision 4: Alerting via Slack Webhook

**Choice**: Personal Slack workspace with Incoming Webhooks

**Setup**:
1. Create free Slack workspace (e.g., `cbyrne-alerts.slack.com`)
2. Add "Incoming Webhooks" app
3. Create webhook URL for `#pipeline-alerts` channel
4. Store webhook URL in Secret Manager

**Alert types**:

| Event | Severity | Action |
|-------|----------|--------|
| Sync failed after max retries | 🔴 Critical | Immediate notification |
| PR merged but Notion update failed | 🟡 Warning | Batch notification (hourly) |
| Worker unhealthy | 🔴 Critical | Immediate notification |
| Rate limit approaching | 🟡 Warning | Daily digest |

**Implementation**:

```typescript
// lib/alerting.ts
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

interface Alert {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  ticket_id?: string;
  error?: string;
}

export async function sendAlert(alert: Alert) {
  const emoji = {
    critical: '🔴',
    warning: '🟡',
    info: 'ℹ️',
  }[alert.severity];

  await fetch(SLACK_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: `${emoji} *${alert.title}*`,
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `${emoji} *${alert.title}*\n${alert.message}`,
          },
        },
        ...(alert.ticket_id ? [{
          type: 'context',
          elements: [{ type: 'mrkdwn', text: `Ticket: \`${alert.ticket_id}\`` }],
        }] : []),
        ...(alert.error ? [{
          type: 'section',
          text: { type: 'mrkdwn', text: `\`\`\`${alert.error}\`\`\`` },
        }] : []),
      ],
    }),
  });
}
```

### Decision 5: Observability with Grafana Cloud

**Choice**: Grafana Cloud free tier

**Components**:
- **Metrics**: Prometheus-compatible (10k series free)
- **Logs**: Loki (50GB free)
- **Traces**: Tempo (optional, for debugging)

**Key metrics to track**:

```typescript
// Metrics to expose from workers
const METRICS = {
  // Counters
  'pipeline_tickets_created_total': 'Total tickets created',
  'pipeline_state_transitions_total': 'State transitions by from/to state',
  'pipeline_notion_syncs_total': 'Notion sync attempts by result',
  'pipeline_pr_checks_total': 'PR status checks',
  
  // Gauges
  'pipeline_tickets_by_state': 'Current tickets per state',
  'pipeline_sync_queue_depth': 'Pending sync queue items',
  
  // Histograms
  'pipeline_notion_sync_duration_seconds': 'Notion API call duration',
  'pipeline_ticket_cycle_time_hours': 'Time from intake to done',
};
```

**Grafana dashboard panels**:
1. Ticket funnel (by state)
2. Cycle time trends
3. Sync success/failure rate
4. Queue depth over time
5. Alert history

**Setup**:
1. Create Grafana Cloud account (free)
2. Get Prometheus remote write URL + API key
3. Configure Cloud Run workers to push metrics
4. Import dashboard JSON

---

## Next Steps

1. [ ] Create GCP project and enable APIs
2. [ ] Deploy Cloud SQL and run migrations
3. [ ] Deploy Memorystore Redis
4. [ ] Build and deploy API Gateway to Cloud Run
5. [ ] Build and deploy workers to Cloud Run
6. [ ] Create client library npm package
7. [ ] Update skills to use API client
8. [ ] Migrate existing `runs/` data
9. [ ] Set up monitoring and alerting
