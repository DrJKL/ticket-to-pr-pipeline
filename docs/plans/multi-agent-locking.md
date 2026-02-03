# Multi-Agent Locking Implementation Plan

## Overview

This document outlines the implementation strategy for preventing multiple agents from working on the same ticket concurrently in the ticket-to-pr-pipeline system.

## Problem Statement

### Current State

The pipeline currently has:

- An `agent_vm_id` column on the `tickets` table (informational only, not enforced)
- A `claim_sync_item` function using `FOR UPDATE SKIP LOCKED` for the sync queue
- State transitions protected by row-level locks during the transaction
- No mechanism to prevent two agents from claiming the same ticket for work

### Failure Scenario

```
Agent A                          Agent B                         Database
   │                                │                                │
   ├─── GET /tickets?state=INTAKE ──┼────────────────────────────────►│
   │◄── ticket-123 (INTAKE) ────────┤                                 │
   │                                ├─── GET /tickets?state=INTAKE ───►│
   │                                │◄── ticket-123 (INTAKE) ─────────│
   │                                │                                 │
   ├─── POST /transition RESEARCH ──┼────────────────────────────────►│
   │◄── Success ────────────────────┤                                 │
   │                                ├─── POST /transition RESEARCH ───►│
   │                                │◄── CONFLICT (invalid transition)│
   │                                │                                 │
   │   (Agent A continues work)     │   (Agent B wasted context)      │
```

**Impact:**

- Wasted compute time on Agent B (spun up, loaded context, failed)
- Potential race conditions if both agents reach state transition simultaneously
- No visibility into which agents are working on what

---

## Locking Strategy Comparison

### Option 1: PostgreSQL Advisory Locks

Advisory locks are user-defined locks using 64-bit integer identifiers.

```sql
-- Try to acquire lock (non-blocking)
SELECT pg_try_advisory_lock(hashtext(ticket_id::text));

-- Release lock
SELECT pg_advisory_unlock(hashtext(ticket_id::text));
```

| Pros                           | Cons                                            |
| ------------------------------ | ----------------------------------------------- |
| Lightweight, no schema changes | Session-scoped (breaks with connection pooling) |
| Auto-released on disconnect    | Requires careful connection management          |
| No storage overhead            | Not visible in ticket data                      |
| Works across tables            | Harder to debug/monitor                         |

**Verdict:** ❌ Not recommended. Cloud SQL with pgBouncer or Cloud Run's ephemeral connections make session-scoped locks unreliable.

### Option 2: Row-Level Locks with `SELECT FOR UPDATE SKIP LOCKED`

Use PostgreSQL's native row locking during the claim transaction.

```sql
-- Atomic claim in a single transaction
WITH claim AS (
  SELECT id FROM tickets
  WHERE state = 'INTAKE' AND agent_vm_id IS NULL
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE tickets
SET agent_vm_id = $1, state = 'RESEARCH', state_changed_at = NOW()
FROM claim
WHERE tickets.id = claim.id
RETURNING *;
```

| Pros                              | Cons                                           |
| --------------------------------- | ---------------------------------------------- |
| Native PostgreSQL, battle-tested  | Lock only held during transaction              |
| Works with connection pooling     | No protection after transaction commits        |
| Already used in `claim_sync_item` | Relies on `agent_vm_id` + state for protection |
| Zero additional infrastructure    | Agent crash leaves ticket orphaned             |

**Verdict:** ⚠️ Good for initial claim, but needs lease mechanism for ongoing protection.

### Option 3: Lease-Based Locking (Recommended ✅)

Combine row-level locking for atomic claim with a time-based lease for ongoing work.

```sql
-- Schema additions
ALTER TABLE tickets ADD COLUMN locked_by TEXT;
ALTER TABLE tickets ADD COLUMN locked_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN lock_expires_at TIMESTAMPTZ;

-- Atomic claim with lease
WITH claim AS (
  SELECT id FROM tickets
  WHERE state = 'INTAKE'
    AND (lock_expires_at IS NULL OR lock_expires_at < NOW())
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE tickets
SET locked_by = $1,
    locked_at = NOW(),
    lock_expires_at = NOW() + INTERVAL '30 minutes'
FROM claim
WHERE tickets.id = claim.id
RETURNING *;
```

| Pros                                   | Cons                                     |
| -------------------------------------- | ---------------------------------------- |
| Works with connection pooling          | Slightly more complex schema             |
| Self-healing (expired locks reclaimed) | Requires periodic heartbeat from agent   |
| Visible in database (debuggable)       | Lease duration needs tuning              |
| Supports agent crash recovery          | Clock skew risk (minimal with Cloud SQL) |

**Verdict:** ✅ Recommended. Combines atomic claiming with crash recovery.

---

## Recommended Architecture

### Lease-Based Locking with Heartbeat

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              AGENT LOCKING FLOW                             │
└─────────────────────────────────────────────────────────────────────────────┘

    Agent                           API Gateway                    Database
      │                                  │                             │
      │  POST /tickets/claim             │                             │
      │  {prefer_state: "INTAKE"}        │                             │
      ├─────────────────────────────────►│                             │
      │                                  │  BEGIN                      │
      │                                  │  SELECT ... FOR UPDATE      │
      │                                  │  SKIP LOCKED                │
      │                                  ├────────────────────────────►│
      │                                  │◄────────────────────────────│
      │                                  │  UPDATE locked_by,          │
      │                                  │  lock_expires_at            │
      │                                  ├────────────────────────────►│
      │                                  │  COMMIT                     │
      │◄─────────────────────────────────│                             │
      │  {ticket, lease_expires_at}      │                             │
      │                                  │                             │
      │                                  │                             │
      │   ┌───────────────────────────────────────────────────────┐    │
      │   │              WORK LOOP (every 5 minutes)              │    │
      │   └───────────────────────────────────────────────────────┘    │
      │                                  │                             │
      │  POST /tickets/{id}/heartbeat    │                             │
      ├─────────────────────────────────►│                             │
      │                                  │  UPDATE lock_expires_at     │
      │                                  │  WHERE locked_by = $agent   │
      │                                  ├────────────────────────────►│
      │◄─────────────────────────────────│                             │
      │  {renewed: true, expires_at}     │                             │
      │                                  │                             │
      │                                  │                             │
      │   ┌───────────────────────────────────────────────────────┐    │
      │   │                    WORK COMPLETE                       │    │
      │   └───────────────────────────────────────────────────────┘    │
      │                                  │                             │
      │  POST /tickets/{id}/release      │                             │
      │  {state: "PR_CREATED", ...}      │                             │
      ├─────────────────────────────────►│                             │
      │                                  │  UPDATE state,              │
      │                                  │  locked_by = NULL           │
      │                                  ├────────────────────────────►│
      │◄─────────────────────────────────│                             │
```

### Lock States

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              LOCK STATE MACHINE                             │
└─────────────────────────────────────────────────────────────────────────────┘

    ┌─────────────┐                              ┌─────────────┐
    │  UNLOCKED   │ ◀───── release/expire ────── │   LOCKED    │
    │             │                              │             │
    │ locked_by   │                              │ locked_by   │
    │   = NULL    │ ─────── claim ──────────────►│   = agent   │
    │             │                              │             │
    └─────────────┘                              └──────┬──────┘
                                                        │
                                                        │ heartbeat
                                                        ▼
                                                 ┌─────────────┐
                                                 │   LOCKED    │
                                                 │  (renewed)  │
                                                 │             │
                                                 │ expires_at  │
                                                 │  extended   │
                                                 └─────────────┘
```

---

## Database Schema Changes

### Migration: `20260203000001_add_ticket_locking.sql`

```sql
-- migrate:up

-- Add locking columns to tickets table
ALTER TABLE tickets
  ADD COLUMN locked_by TEXT,
  ADD COLUMN locked_at TIMESTAMPTZ,
  ADD COLUMN lock_expires_at TIMESTAMPTZ;

-- Index for finding unlocked tickets efficiently
CREATE INDEX idx_tickets_lock_expires_at ON tickets (lock_expires_at)
  WHERE lock_expires_at IS NOT NULL;

-- Index for finding tickets by locking agent
CREATE INDEX idx_tickets_locked_by ON tickets (locked_by)
  WHERE locked_by IS NOT NULL;

COMMENT ON COLUMN tickets.locked_by IS 'Agent ID that currently holds the lock';
COMMENT ON COLUMN tickets.locked_at IS 'When the lock was initially acquired';
COMMENT ON COLUMN tickets.lock_expires_at IS 'When the lock expires if not renewed';

-- migrate:down
DROP INDEX IF EXISTS idx_tickets_locked_by;
DROP INDEX IF EXISTS idx_tickets_lock_expires_at;
ALTER TABLE tickets
  DROP COLUMN IF EXISTS lock_expires_at,
  DROP COLUMN IF EXISTS locked_at,
  DROP COLUMN IF EXISTS locked_by;
```

### Migration: `20260203000002_add_claim_ticket_function.sql`

```sql
-- migrate:up

-- Atomic ticket claim with lease
CREATE OR REPLACE FUNCTION claim_ticket(
  p_agent_id TEXT,
  p_preferred_states TEXT[] DEFAULT ARRAY['INTAKE'],
  p_lease_duration INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE(
  id UUID,
  notion_page_id TEXT,
  title TEXT,
  state TEXT,
  metadata JSONB,
  lock_expires_at TIMESTAMPTZ
) AS $$
DECLARE
  v_ticket_id UUID;
BEGIN
  -- Find and lock next available ticket
  SELECT t.id INTO v_ticket_id
  FROM tickets t
  WHERE t.state = ANY(p_preferred_states)
    AND (t.locked_by IS NULL OR t.lock_expires_at < NOW())
    AND t.state NOT IN ('DONE', 'ABANDONED', 'FAILED')
  ORDER BY t.created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_ticket_id IS NULL THEN
    RETURN; -- No tickets available
  END IF;

  -- Acquire the lock
  UPDATE tickets t
  SET locked_by = p_agent_id,
      locked_at = NOW(),
      lock_expires_at = NOW() + p_lease_duration,
      agent_vm_id = p_agent_id
  WHERE t.id = v_ticket_id;

  -- Return the claimed ticket
  RETURN QUERY
  SELECT t.id, t.notion_page_id, t.title, t.state, t.metadata, t.lock_expires_at
  FROM tickets t
  WHERE t.id = v_ticket_id;
END;
$$ LANGUAGE plpgsql;

-- Heartbeat to extend lock
CREATE OR REPLACE FUNCTION heartbeat_ticket_lock(
  p_ticket_id UUID,
  p_agent_id TEXT,
  p_extension INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE(
  success BOOLEAN,
  lock_expires_at TIMESTAMPTZ,
  error_message TEXT
) AS $$
DECLARE
  v_new_expires TIMESTAMPTZ;
BEGIN
  -- Only extend if we own the lock and it hasn't expired
  UPDATE tickets
  SET lock_expires_at = NOW() + p_extension
  WHERE id = p_ticket_id
    AND locked_by = p_agent_id
    AND lock_expires_at > NOW()
  RETURNING tickets.lock_expires_at INTO v_new_expires;

  IF v_new_expires IS NOT NULL THEN
    RETURN QUERY SELECT TRUE, v_new_expires, NULL::TEXT;
  ELSE
    RETURN QUERY SELECT FALSE, NULL::TIMESTAMPTZ,
      'Lock not held or expired - ticket may have been reclaimed'::TEXT;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- Release lock (explicit or on state transition)
CREATE OR REPLACE FUNCTION release_ticket_lock(
  p_ticket_id UUID,
  p_agent_id TEXT
)
RETURNS BOOLEAN AS $$
DECLARE
  v_released BOOLEAN;
BEGIN
  UPDATE tickets
  SET locked_by = NULL,
      locked_at = NULL,
      lock_expires_at = NULL
  WHERE id = p_ticket_id
    AND locked_by = p_agent_id
  RETURNING TRUE INTO v_released;

  RETURN COALESCE(v_released, FALSE);
END;
$$ LANGUAGE plpgsql;

-- migrate:down
DROP FUNCTION IF EXISTS release_ticket_lock(UUID, TEXT);
DROP FUNCTION IF EXISTS heartbeat_ticket_lock(UUID, TEXT, INTERVAL);
DROP FUNCTION IF EXISTS claim_ticket(TEXT, TEXT[], INTERVAL);
```

---

## API Endpoint Changes

### New Endpoints

| Method | Path                        | Description                            |
| ------ | --------------------------- | -------------------------------------- |
| `POST` | `/v1/tickets/claim`         | Atomically claim next available ticket |
| `POST` | `/v1/tickets/:id/heartbeat` | Extend lock lease                      |
| `POST` | `/v1/tickets/:id/release`   | Explicitly release lock                |

### `POST /v1/tickets/claim`

**Request:**

```json
{
  "preferred_states": ["INTAKE", "RESEARCH"],
  "lease_duration_minutes": 30
}
```

**Response (200):**

```json
{
  "ticket": {
    "id": "abc123",
    "notion_page_id": "xxx-yyy-zzz",
    "title": "Fix button alignment",
    "state": "INTAKE",
    "metadata": {}
  },
  "lock": {
    "acquired_at": "2026-02-03T10:00:00Z",
    "expires_at": "2026-02-03T10:30:00Z",
    "agent_id": "agent-vm-1"
  }
}
```

**Response (204 No Content):** No tickets available to claim.

### `POST /v1/tickets/:id/heartbeat`

**Request:**

```json
{
  "extension_minutes": 30
}
```

**Response (200):**

```json
{
  "renewed": true,
  "expires_at": "2026-02-03T11:00:00Z"
}
```

**Response (409 Conflict):**

```json
{
  "error": "lock_lost",
  "message": "Lock expired or held by another agent",
  "current_holder": "agent-vm-2"
}
```

### `POST /v1/tickets/:id/release`

**Request:**

```json
{
  "reason": "work_complete"
}
```

**Response (200):**

```json
{
  "released": true
}
```

### Modified: State Transitions with Lock Awareness

Update `transition_state` function to verify lock ownership:

```sql
-- In transition_state function, add lock verification
IF EXISTS (
  SELECT 1 FROM tickets
  WHERE id = p_ticket_id
    AND locked_by IS NOT NULL
    AND locked_by != p_actor
    AND lock_expires_at > NOW()
) THEN
  RETURN QUERY SELECT FALSE, 'Ticket locked by another agent'::TEXT;
  RETURN;
END IF;
```

---

## Client Library Updates

### `packages/pipeline-client/src/client.ts`

```typescript
export interface ClaimTicketRequest {
  preferred_states?: TicketState[]
  lease_duration_minutes?: number
}

export interface ClaimTicketResponse {
  ticket: Ticket
  lock: {
    acquired_at: string
    expires_at: string
    agent_id: string
  }
}

export interface HeartbeatResponse {
  renewed: boolean
  expires_at: string
}

export class PipelineClient {
  private heartbeatInterval: NodeJS.Timeout | null = null
  private currentLock: { ticketId: string; expiresAt: Date } | null = null

  /**
   * Claim the next available ticket with an exclusive lock.
   * Returns null if no tickets are available.
   */
  async claimTicket(options: ClaimTicketRequest = {}): Promise<ClaimTicketResponse | null> {
    try {
      const response = await this.request<ClaimTicketResponse>('POST', '/v1/tickets/claim', {
        preferred_states: options.preferred_states ?? ['INTAKE'],
        lease_duration_minutes: options.lease_duration_minutes ?? 30,
      })

      this.currentLock = {
        ticketId: response.ticket.id,
        expiresAt: new Date(response.lock.expires_at),
      }

      return response
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 204) {
        return null
      }
      throw e
    }
  }

  /**
   * Extend the lock lease on a ticket.
   * Should be called periodically (e.g., every 5 minutes) during work.
   */
  async heartbeat(ticketId: string, extensionMinutes = 30): Promise<HeartbeatResponse> {
    const response = await this.request<HeartbeatResponse>('POST', `/v1/tickets/${ticketId}/heartbeat`, {
      extension_minutes: extensionMinutes,
    })

    if (response.renewed && this.currentLock?.ticketId === ticketId) {
      this.currentLock.expiresAt = new Date(response.expires_at)
    }

    return response
  }

  /**
   * Start automatic heartbeat for a ticket.
   * Heartbeats every 5 minutes until stopped.
   */
  startAutoHeartbeat(ticketId: string, intervalMs = 5 * 60 * 1000): void {
    this.stopAutoHeartbeat()

    this.heartbeatInterval = setInterval(async () => {
      try {
        await this.heartbeat(ticketId)
      } catch (e) {
        console.error(`Heartbeat failed for ticket ${ticketId}:`, e)
        this.stopAutoHeartbeat()
      }
    }, intervalMs)
  }

  /**
   * Stop automatic heartbeat.
   */
  stopAutoHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval)
      this.heartbeatInterval = null
    }
  }

  /**
   * Release a lock explicitly.
   */
  async releaseLock(ticketId: string, reason = 'work_complete'): Promise<void> {
    this.stopAutoHeartbeat()
    await this.request('POST', `/v1/tickets/${ticketId}/release`, { reason })
    this.currentLock = null
  }
}
```

### Usage Example

```typescript
const client = new PipelineClient({ agentId: process.env.AGENT_ID })

// Claim a ticket
const claim = await client.claimTicket({ preferred_states: ['INTAKE'] })
if (!claim) {
  console.log('No tickets available')
  process.exit(0)
}

// Start automatic heartbeat
client.startAutoHeartbeat(claim.ticket.id)

try {
  // Do work...
  await doResearch(claim.ticket)

  // Transition state (lock auto-released on terminal states)
  await client.transitionState(claim.ticket.id, 'RESEARCH', 'Research complete')
} finally {
  // Always clean up
  client.stopAutoHeartbeat()
}
```

---

## Conflict Resolution Strategy

### Scenario 1: Agent Crash Mid-Work

**Problem:** Agent crashes after claiming ticket, doesn't release lock.

**Resolution:** Lock expires after `lease_duration` (default 30 minutes). Next agent claim picks up the ticket.

**Mitigation:**

- Set lease duration based on typical work duration
- Monitor for tickets stuck in locked state via `locked_at` age

### Scenario 2: Network Partition

**Problem:** Agent loses connectivity, can't heartbeat.

**Resolution:** Lock expires, ticket becomes available. When agent reconnects:

1. Heartbeat fails with 409
2. Agent should abort work and log the conflict

### Scenario 3: Two Agents Race to Claim

**Problem:** Two agents call `/claim` simultaneously.

**Resolution:** `FOR UPDATE SKIP LOCKED` ensures only one wins. Loser gets next ticket or 204.

### Scenario 4: Agent Tries to Transition Without Lock

**Problem:** Agent has stale ticket reference, tries state transition.

**Resolution:** State transition checks lock ownership. Returns error:

```json
{
  "error": "not_lock_holder",
  "message": "Ticket locked by agent-vm-2"
}
```

---

## Testing Scenarios

### Unit Tests

```typescript
describe('claim_ticket function', () => {
  it('returns ticket when available', async () => {
    await createTicket({ state: 'INTAKE' })
    const result = await claimTicket('agent-1')
    expect(result.locked_by).toBe('agent-1')
    expect(result.lock_expires_at).toBeGreaterThan(new Date())
  })

  it('returns null when no tickets available', async () => {
    const result = await claimTicket('agent-1')
    expect(result).toBeNull()
  })

  it('skips already-locked tickets', async () => {
    const t1 = await createTicket({ state: 'INTAKE' })
    await claimTicket('agent-1')

    const t2 = await createTicket({ state: 'INTAKE' })
    const result = await claimTicket('agent-2')

    expect(result.id).toBe(t2.id)
  })

  it('reclaims expired locks', async () => {
    const ticket = await createTicket({ state: 'INTAKE' })
    await claimTicket('agent-1', { lease_duration: '-1 minute' })

    const result = await claimTicket('agent-2')
    expect(result.id).toBe(ticket.id)
    expect(result.locked_by).toBe('agent-2')
  })
})

describe('heartbeat_ticket_lock function', () => {
  it('extends lock for owner', async () => {
    const ticket = await createTicket({ state: 'INTAKE' })
    await claimTicket('agent-1')

    const before = await getTicket(ticket.id)
    await sleep(100)
    await heartbeat(ticket.id, 'agent-1')
    const after = await getTicket(ticket.id)

    expect(after.lock_expires_at).toBeGreaterThan(before.lock_expires_at)
  })

  it('fails for non-owner', async () => {
    const ticket = await createTicket({ state: 'INTAKE' })
    await claimTicket('agent-1')

    const result = await heartbeat(ticket.id, 'agent-2')
    expect(result.success).toBe(false)
  })

  it('fails for expired lock', async () => {
    const ticket = await createTicket({ state: 'INTAKE' })
    await claimTicket('agent-1', { lease_duration: '-1 minute' })

    const result = await heartbeat(ticket.id, 'agent-1')
    expect(result.success).toBe(false)
  })
})
```

### Integration Tests

```typescript
describe('concurrent claiming', () => {
  it('handles 10 agents racing for 5 tickets', async () => {
    // Create 5 tickets
    for (let i = 0; i < 5; i++) {
      await createTicket({ state: 'INTAKE', title: `Ticket ${i}` })
    }

    // 10 agents try to claim simultaneously
    const claims = await Promise.all(
      Array.from({ length: 10 }, (_, i) => client.claimTicket({ agentId: `agent-${i}` }))
    )

    const successful = claims.filter((c) => c !== null)
    const ticketIds = new Set(successful.map((c) => c.ticket.id))

    // Exactly 5 claims succeeded
    expect(successful.length).toBe(5)
    // All 5 are unique tickets
    expect(ticketIds.size).toBe(5)
  })
})
```

### Load Tests

```bash
# Simulate 50 agents claiming from pool of 10 tickets
k6 run --vus 50 --duration 30s ./tests/load/claim-test.js
```

---

## Monitoring & Observability

### Metrics to Track

| Metric                       | Description                        | Alert Threshold |
| ---------------------------- | ---------------------------------- | --------------- |
| `tickets_locked_total`       | Tickets currently locked           | > 20 for 10min  |
| `tickets_lock_expired_total` | Locks that expired (agent crash)   | > 5 in 1hr      |
| `claim_success_rate`         | Successful claims / total attempts | < 50%           |
| `heartbeat_failure_rate`     | Failed heartbeats                  | > 10%           |
| `lock_hold_duration_seconds` | How long locks are held            | P95 > 60min     |

### Dashboard Queries

```sql
-- Currently locked tickets
SELECT id, title, locked_by, locked_at, lock_expires_at,
       NOW() - locked_at as lock_duration
FROM tickets
WHERE locked_by IS NOT NULL AND lock_expires_at > NOW()
ORDER BY locked_at;

-- Expired locks (potential crashes)
SELECT id, title, locked_by, locked_at, lock_expires_at
FROM tickets
WHERE lock_expires_at < NOW() AND lock_expires_at > NOW() - INTERVAL '1 hour'
ORDER BY lock_expires_at DESC;

-- Lock churn by agent
SELECT locked_by, COUNT(*) as locks_held
FROM tickets
WHERE locked_by IS NOT NULL
GROUP BY locked_by
ORDER BY locks_held DESC;
```

---

## Implementation Tasks

### Phase 1: Database Schema (Day 1)

- [ ] Create migration `20260203000001_add_ticket_locking.sql`
- [ ] Create migration `20260203000002_add_claim_ticket_function.sql`
- [ ] Test migrations locally with `dbmate up`
- [ ] Verify rollback with `dbmate down`

### Phase 2: API Gateway (Day 1-2)

- [ ] Add claim service: `apps/api-gateway/src/services/claim-service.ts`
- [ ] Add routes: `POST /claim`, `POST /:id/heartbeat`, `POST /:id/release`
- [ ] Update transition_state to check lock ownership
- [ ] Add integration tests for new endpoints

### Phase 3: Client Library (Day 2)

- [ ] Add `claimTicket()`, `heartbeat()`, `releaseLock()` methods
- [ ] Add auto-heartbeat with `startAutoHeartbeat()` / `stopAutoHeartbeat()`
- [ ] Update existing skills to use claim flow
- [ ] Publish new version of `@pipeline/client`

### Phase 4: Skill Migration (Day 3)

- [ ] Update `ticket-intake` skill to use `claimTicket()`
- [ ] Add heartbeat to long-running skills (`research-orchestrator`, `plan-generator`)
- [ ] Test full pipeline with locking enabled

### Phase 5: Observability (Day 3-4)

- [ ] Add Prometheus metrics for lock operations
- [ ] Create Grafana dashboard for lock monitoring
- [ ] Add alerts for stuck locks and high expiration rates

---

## Rollback Plan

If issues arise after deployment:

1. **Disable claim endpoint:** Return 503 to force agents to use old flow
2. **Clear all locks:** `UPDATE tickets SET locked_by = NULL, lock_expires_at = NULL`
3. **Rollback migrations:** `dbmate rollback --target=20260203000000`

The old code paths (direct state transitions) continue to work—locking is additive.

---

## Future Considerations

### Multi-Ticket Locking

For skills that need to work on related tickets (e.g., parent + subtasks), consider:

- Transaction-level locking of multiple tickets
- Ordered locking to prevent deadlocks

### Priority-Based Claiming

Add priority support for urgent tickets:

```sql
WHERE t.state = ANY(p_preferred_states)
ORDER BY
  CASE WHEN t.metadata->>'priority' = 'urgent' THEN 0 ELSE 1 END,
  t.created_at
```

### Agent Affinity

For caching benefits, prefer re-assigning to same agent:

```sql
ORDER BY
  CASE WHEN t.agent_vm_id = p_agent_id THEN 0 ELSE 1 END,
  t.created_at
```
