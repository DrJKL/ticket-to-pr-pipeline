# Agent Context Tracking

Track which system created a ticket and from which path, plus track where tickets are last worked on.

## Overview

Add context tracking for multi-machine development:

- **Origin context**: Captured on ticket creation
- **Last context**: Updated on every state transition

Context includes:

- `hostname` - System hostname
- `vm_id` - Optional VM_ID env var (for friendly names like "gjp8", "desktop")
- `cwd` - Current working directory when skill invoked
- `repo_path` - Git repo root of target project

## Database Changes

### Migration: `20260205000001_add_agent_context.sql`

```sql
-- migrate:up

-- Add JSONB columns for context tracking
ALTER TABLE tickets ADD COLUMN origin_context JSONB;
ALTER TABLE tickets ADD COLUMN last_context JSONB;

-- Add to state_history for audit trail
ALTER TABLE state_history ADD COLUMN agent_context JSONB;

-- Backfill origin_context from existing agent_vm_id where available
UPDATE tickets
SET origin_context = jsonb_build_object('vm_id', agent_vm_id)
WHERE agent_vm_id IS NOT NULL AND origin_context IS NULL;

-- Create index for querying by hostname/vm_id
CREATE INDEX idx_tickets_origin_hostname ON tickets ((origin_context->>'hostname'));
CREATE INDEX idx_tickets_origin_vm_id ON tickets ((origin_context->>'vm_id'));
CREATE INDEX idx_tickets_last_hostname ON tickets ((last_context->>'hostname'));

COMMENT ON COLUMN tickets.origin_context IS 'Context from when ticket was created: {hostname, vm_id, cwd, repo_path}';
COMMENT ON COLUMN tickets.last_context IS 'Context from last state transition: {hostname, vm_id, cwd, repo_path}';
COMMENT ON COLUMN state_history.agent_context IS 'Context of agent performing this transition';

-- migrate:down
DROP INDEX IF EXISTS idx_tickets_origin_hostname;
DROP INDEX IF EXISTS idx_tickets_origin_vm_id;
DROP INDEX IF EXISTS idx_tickets_last_hostname;
ALTER TABLE tickets DROP COLUMN IF EXISTS origin_context;
ALTER TABLE tickets DROP COLUMN IF EXISTS last_context;
ALTER TABLE state_history DROP COLUMN IF EXISTS agent_context;
```

## TypeScript Types

### `packages/shared/src/types.ts`

```typescript
export interface AgentContext {
  hostname: string
  vm_id?: string
  cwd: string
  repo_path: string
  timestamp?: string // ISO timestamp when captured
}

export interface Ticket {
  // ... existing fields ...
  origin_context: AgentContext | null
  last_context: AgentContext | null
}
```

### `packages/pipeline-client/src/context.ts` (new file)

```typescript
import { execSync } from 'child_process'
import os from 'os'

export interface AgentContext {
  hostname: string
  vm_id?: string
  cwd: string
  repo_path: string
  timestamp: string
}

export function captureAgentContext(): AgentContext {
  const cwd = process.cwd()

  let repoPath = cwd
  try {
    repoPath = execSync('git rev-parse --show-toplevel', {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
  } catch {
    // Not in a git repo, use cwd
  }

  return {
    hostname: os.hostname(),
    vm_id: process.env.VM_ID || undefined,
    cwd,
    repo_path: repoPath,
    timestamp: new Date().toISOString(),
  }
}
```

## API Changes

### Request Types (`apps/api-gateway/src/types/index.ts`)

```typescript
export const AgentContextSchema = z.object({
  hostname: z.string(),
  vm_id: z.string().optional(),
  cwd: z.string(),
  repo_path: z.string(),
  timestamp: z.string().optional(),
})

export const CreateTicketBodySchema = z.object({
  notion_page_id: z.string().optional(),
  github_issue_url: z.string().optional(),
  title: z.string().optional(),
  source: z.enum(['notion', 'github']).optional(),
  metadata: z.record(z.unknown()).optional(),
  context: AgentContextSchema.optional(), // NEW
})

export const TransitionStateBodySchema = z.object({
  to_state: z.enum(TICKET_STATES as unknown as [string, ...string[]]),
  reason: z.string().optional(),
  context: AgentContextSchema.optional(), // NEW
})
```

### Service Updates (`apps/api-gateway/src/services/ticket-service.ts`)

**createTicket():**

```typescript
export async function createTicket(
  input: CreateTicketInput,
  agentId: string | null,
  context: AgentContext | null // NEW
): Promise<Ticket> {
  // ... existing code ...

  const result = await pool.query<Ticket>(
    `INSERT INTO tickets (notion_page_id, ..., origin_context, last_context)
     VALUES ($1, ..., $9, $9)
     ON CONFLICT (notion_page_id) WHERE notion_page_id IS NOT NULL DO UPDATE SET
       ...
       -- Don't overwrite origin_context on conflict
       last_context = COALESCE(EXCLUDED.last_context, tickets.last_context),
       updated_at = NOW()
     RETURNING *`,
    [...existingParams, context ? JSON.stringify(context) : null]
  )
}
```

**transitionState():**

```typescript
export async function transitionState(
  id: string,
  toState: TicketState,
  agentId: string | null,
  reason?: string,
  context?: AgentContext | null // NEW
): Promise<Ticket> {
  const pool = getPool()

  const result = await pool.query<Ticket>(`SELECT * FROM transition_state($1::uuid, $2::text, $3, $4, $5::jsonb)`, [
    id,
    toState,
    agentId,
    reason || null,
    context ? JSON.stringify(context) : null,
  ])
  // ...
}
```

### Update transition_state function

Migration to update the stored function:

```sql
-- In new migration file
CREATE OR REPLACE FUNCTION transition_state(
  p_ticket_id UUID,
  p_to_state TEXT,
  p_actor TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_context JSONB DEFAULT NULL  -- NEW
)
RETURNS SETOF tickets AS $$
DECLARE
  v_ticket tickets%ROWTYPE;
  v_from_state TEXT;
BEGIN
  -- Get current ticket with lock
  SELECT * INTO v_ticket FROM tickets WHERE id = p_ticket_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found: %', p_ticket_id;
  END IF;

  v_from_state := v_ticket.state;

  -- Validate transition
  IF NOT is_valid_transition(v_from_state, p_to_state) THEN
    RAISE EXCEPTION 'Invalid transition from % to %', v_from_state, p_to_state;
  END IF;

  -- Update ticket
  UPDATE tickets SET
    state = p_to_state,
    previous_state = v_from_state,
    state_changed_at = NOW(),
    last_context = COALESCE(p_context, last_context),  -- NEW
    updated_at = NOW()
  WHERE id = p_ticket_id
  RETURNING * INTO v_ticket;

  -- Record in history with context
  INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata, agent_context)
  VALUES (
    p_ticket_id,
    v_from_state,
    p_to_state,
    'api_call',
    COALESCE(p_actor, 'system'),
    jsonb_build_object('reason', p_reason),
    p_context  -- NEW
  );

  RETURN NEXT v_ticket;
END;
$$ LANGUAGE plpgsql;
```

## Pipeline Client Updates

### `packages/pipeline-client/src/client.ts`

```typescript
import { captureAgentContext, AgentContext } from './context.js'

export class PipelineClient {
  // ... existing ...

  private getContext(): AgentContext {
    return captureAgentContext()
  }

  async createTicket(data: CreateTicketRequest): Promise<Ticket> {
    return this.request('POST', '/v1/tickets', {
      ...data,
      context: this.getContext(), // Auto-attach context
    })
  }

  async transitionState(id: string, toState: TicketState, reason?: string): Promise<Ticket> {
    return this.request('POST', `/v1/tickets/${id}/transition`, {
      to_state: toState,
      reason,
      context: this.getContext(), // Auto-attach context
    })
  }
}
```

## Dashboard Updates

### `apps/dashboard/src/components/TicketDetail.vue`

Add context display:

```vue
<div v-if="ticket.origin_context" class="space-y-1">
  <p class="text-xs text-gray-500">Created From</p>
  <div class="font-mono text-xs space-y-0.5">
    <p>{{ ticket.origin_context.vm_id || ticket.origin_context.hostname }}</p>
    <p class="text-gray-400 truncate" :title="ticket.origin_context.repo_path">
      {{ ticket.origin_context.repo_path }}
    </p>
  </div>
</div>

<div v-if="ticket.last_context" class="space-y-1">
  <p class="text-xs text-gray-500">Last Worked From</p>
  <div class="font-mono text-xs space-y-0.5">
    <p>{{ ticket.last_context.vm_id || ticket.last_context.hostname }}</p>
    <p class="text-gray-400 truncate" :title="ticket.last_context.repo_path">
      {{ ticket.last_context.repo_path }}
    </p>
  </div>
</div>
```

## Skill Updates

Skills don't need manual updates - the `@pipeline/client` handles context capture automatically. However, skills should ensure `VM_ID` is documented.

Add to skill Configuration sections:

````markdown
**Optional environment variables:**

```bash
export VM_ID="desktop"  # Friendly name for this machine (defaults to hostname)
```
````

````

## Test Updates

### Unit Tests

Update test fixtures to include context:

```typescript
// packages/shared/src/test-utils.ts
export interface CreateTestTicketOptions {
  // ... existing ...
  origin_context?: AgentContext | null
  last_context?: AgentContext | null
}

export function createTestTicket(options: CreateTestTicketOptions = {}): Ticket {
  return {
    // ... existing ...
    origin_context: options.origin_context ?? null,
    last_context: options.last_context ?? null,
  }
}
````

### Integration Tests

Add tests for context tracking:

```typescript
it('captures origin_context on ticket creation', async () => {
  const context = { hostname: 'test-host', cwd: '/test', repo_path: '/test' }
  const ticket = await client.createTicket({
    notion_page_id: 'test-123',
    title: 'Test',
    source: 'notion',
    context,
  })
  expect(ticket.origin_context?.hostname).toBe('test-host')
})

it('updates last_context on state transition', async () => {
  const context = { hostname: 'new-host', cwd: '/new', repo_path: '/new' }
  await client.transitionState(ticketId, 'RESEARCH', 'test', context)
  const ticket = await client.getTicket(ticketId)
  expect(ticket.last_context?.hostname).toBe('new-host')
})
```

## Implementation Order

1. **Database migration** - Add columns and update function
2. **Shared types** - Add `AgentContext` interface
3. **Pipeline client** - Add context capture and auto-attach
4. **API types** - Add context to request schemas
5. **API services** - Pass context through to DB
6. **Tests** - Update fixtures and add new tests
7. **Dashboard** - Display context in ticket detail
8. **Skills** - Document VM_ID env var

## Files to Modify

| File                                                 | Change                          |
| ---------------------------------------------------- | ------------------------------- |
| `db/migrations/20260205000001_add_agent_context.sql` | New migration                   |
| `packages/shared/src/types.ts`                       | Add AgentContext, update Ticket |
| `packages/shared/src/test-utils.ts`                  | Add context to fixtures         |
| `packages/pipeline-client/src/context.ts`            | New file - context capture      |
| `packages/pipeline-client/src/client.ts`             | Auto-attach context             |
| `packages/pipeline-client/src/index.ts`              | Export context types            |
| `apps/api-gateway/src/types/index.ts`                | Add context to schemas          |
| `apps/api-gateway/src/services/ticket-service.ts`    | Pass context through            |
| `apps/api-gateway/src/routes/tickets.ts`             | Extract context from body       |
| `apps/dashboard/src/lib/api/types.ts`                | Add context types               |
| `apps/dashboard/src/components/TicketDetail.vue`     | Display context                 |
| Various test files                                   | Update fixtures                 |
