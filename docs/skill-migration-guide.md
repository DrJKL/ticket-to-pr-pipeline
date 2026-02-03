# Skill API Reference

This guide documents how pipeline skills use the `@pipeline/client` library to interact with the Cloud API.

## Overview

All pipeline skills use the distributed Cloud API for ticket and state management:

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL,
  agentId: process.env.AGENT_ID,
})
```

### Required Environment Variables

```bash
export PIPELINE_API_URL="https://api-gateway-xxxxx.run.app"  # Required
export AGENT_ID="agent-001"                                   # Required
```

### Benefits

- Centralized state management across multiple agents
- Persistent storage in Cloud SQL (PostgreSQL)
- Automatic Notion sync via sync queue
- Audit trail and metrics
- No local state files to manage

### Local Working Artifacts

While ticket state is managed via API, skills may still write local working artifacts:

- `plan.md` - Implementation plans
- `research-report.md` - Research findings
- `review-comments.md` - Code review notes
- `qa-checklist.md` - QA verification checklists

These are temporary working files, not authoritative state.

## Package Availability

The `@pipeline/client` package is available in `packages/pipeline-client/`:

1. **Monorepo workspace** - Import directly when running from the monorepo
2. **npm publish** - Package can be published for external use

## API Methods Reference

From `@pipeline/client`, skills will use these methods:

| Method              | Purpose                         | Replaces                                |
| ------------------- | ------------------------------- | --------------------------------------- |
| `createTicket()`    | Create new ticket in pipeline   | Writing `ticket.json` and `status.json` |
| `getTicket(id)`     | Retrieve ticket state           | Reading `status.json`                   |
| `findByNotionId()`  | Find ticket by Notion page ID   | Scanning `runs/*/ticket.json`           |
| `transitionState()` | Move to new pipeline phase      | Updating `status.json` status field     |
| `setPRCreated()`    | Mark PR created with URL        | Updating `status.json` with PR info     |
| `queueSync()`       | Queue Notion/GitHub sync action | Direct Notion MCP writes                |

## Ticket States

The API uses these states (from `@pipeline/shared`):

```typescript
type TicketState =
  | 'INTAKE'
  | 'RESEARCH'
  | 'PLANNING'
  | 'IMPLEMENTATION'
  | 'PR_CREATED'
  | 'DONE'
  | 'BLOCKED'
  | 'ABANDONED'
  | 'FAILED'
```

### State Mapping from Current Skills

| Current `status.json` value            | API State        |
| -------------------------------------- | ---------------- |
| `research`                             | `RESEARCH`       |
| `planning`                             | `PLANNING`       |
| `tasking`                              | `PLANNING`       |
| `implementation`, `implementing`       | `IMPLEMENTATION` |
| `review`, `qa`, `pr-ready`             | `IMPLEMENTATION` |
| `pr-created`, `in-review`, `ci-passed` | `PR_CREATED`     |
| `done`                                 | `DONE`           |
| `blocked`                              | `BLOCKED`        |
| `failed`                               | `FAILED`         |

---

## Skill-by-Skill Migration

### 1. ticket-intake

**Current behavior:**

- Creates `runs/{ticket-id}/` directory
- Writes `ticket.json` with normalized ticket data
- Writes `status.json` with initial state
- Updates Notion status via MCP

**Required changes:**

```typescript
// Before (shell/local files)
mkdir -p "$RUNS_DIR/{ticket-id}"
echo '{"status": "intake", ...}' > "$RUNS_DIR/{ticket-id}/status.json"
echo '{"title": "...", ...}' > "$RUNS_DIR/{ticket-id}/ticket.json"

// After (API)
const ticket = await client.createTicket({
  notion_page_id: pageId,
  title: ticketTitle,
  source: 'notion', // or 'github'
  metadata: { priority, area, labels, ... }
});
// Notion sync happens automatically via sync queue
```

**API calls needed:**

- `createTicket()` - Create ticket record
- `queueSync('update_notion', { status: 'In Progress' })` - Queue Notion update

---

### 2. research-orchestrator

**Current behavior:**

- Reads `$RUNS_DIR/{ticket-id}/ticket.json` to get ticket details
- Writes `research-report.md` to run directory
- May update `status.json` with research status

**Required changes:**

```typescript
// Before
const ticket = JSON.parse(fs.readFileSync(`${RUN_DIR}/ticket.json`))

// After
const ticket = await client.getTicket(ticketId)
// ticket.metadata contains additional fields

// Transition state
await client.transitionState(ticketId, 'RESEARCH', 'research-orchestrator-started')
```

**API calls needed:**

- `getTicket()` - Get ticket details
- `transitionState()` - Move to RESEARCH state

**Note:** Research report can still be saved locally as a working artifact.

---

### 3. plan-generator

**Current behavior:**

- Reads `ticket.json` and `research-report.md`
- Writes `plan.md` to run directory
- Updates `status.json` to `planning` then `tasking`

**Required changes:**

```typescript
// Get ticket for context
const ticket = await client.getTicket(ticketId)

// Transition to PLANNING
await client.transitionState(ticketId, 'PLANNING', 'plan-generator-started')

// After plan approved, stay in PLANNING (no separate "tasking" state in API)
```

**API calls needed:**

- `getTicket()` - Get ticket context
- `transitionState()` - Move to PLANNING state

---

### 4. pr-split-advisor

**Current behavior:**

- Reads `plan.md` from run directory
- Updates `status.json` with split strategy

**Required changes:**

```typescript
const ticket = await client.getTicket(ticketId)
// Split strategy can be stored in ticket.metadata or kept local
```

**API calls needed:**

- `getTicket()` - Get ticket context

**Note:** Split strategy is advisory; no direct API state change needed.

---

### 5. tdd-assessor

**Current behavior:**

- Reads `plan.md` from run directory
- Updates `status.json` with `tdd_approach` field

**Required changes:**

- Minimal; TDD approach is implementation guidance, not pipeline state
- Can store in local working files or ticket metadata

**API calls needed:**

- `getTicket()` - Get ticket context (optional)

---

### 6. quality-gates-runner

**Current behavior:**

- Runs quality checks
- Updates `status.json` to `review`

**Required changes:**

```typescript
// After quality gates pass
await client.transitionState(ticketId, 'IMPLEMENTATION', 'quality-gates-passed')
// Note: No separate "review" state; stays in IMPLEMENTATION
```

**API calls needed:**

- `transitionState()` - Update state if needed

---

### 7. quality-checks

**Current behavior:**

- Runs format, lint, typecheck scripts
- Writes results to `/tmp/quality-checks/`

**Required changes:**

- None - this skill doesn't interact with pipeline state
- Purely runs quality commands and outputs results

**API calls needed:** None

---

### 8. review-orchestrator

**Current behavior:**

- Reads `ticket.json` for context
- Updates `status.json` with review status

**Required changes:**

```typescript
const ticket = await client.getTicket(ticketId)
// Review results can be stored locally as working artifacts
```

**API calls needed:**

- `getTicket()` - Get ticket context

---

### 9. coderabbit-reviewer

**Current behavior:**

- Reads review from CodeRabbit on PR
- Updates `status.json` with review log

**Required changes:**

- Minimal; operates after PR creation
- Review details are working artifacts

**API calls needed:** None directly, but may use `getTicket()` for context

---

### 10. final-qa-launcher

**Current behavior:**

- Reads `ticket.json` and `plan.md` for QA checklist
- Updates `status.json` to `pr-ready`

**Required changes:**

```typescript
const ticket = await client.getTicket(ticketId)
// Generate QA checklist from ticket.metadata and local plan.md

// After QA approved - no direct API state change
// PR creation handles the next transition
```

**API calls needed:**

- `getTicket()` - Get ticket context

---

### 11. pr-creator

**Current behavior:**

- Creates GitHub PR
- Updates `status.json` with PR info
- Updates Notion via MCP with PR link

**Required changes:**

```typescript
// After PR created
await client.setPRCreated(ticketId, prUrl)

// Notion sync happens automatically
// Or explicitly queue:
await client.queueSync(ticketId, 'update_notion', {
  status: 'In Review',
  pr_url: prUrl,
})
```

**API calls needed:**

- `setPRCreated()` - Record PR URL, transitions to PR_CREATED
- `queueSync()` - Queue Notion update (optional, may be automatic)

---

### 12. ci-checker

**Current behavior:**

- Reads `status.json` for PR number
- Updates `status.json` with CI status

**Required changes:**

```typescript
const ticket = await client.getTicket(ticketId)
const prNumber = ticket.github_pr_number

// CI status can be stored locally or in metadata
// No direct API state change for CI status
```

**API calls needed:**

- `getTicket()` - Get PR info

---

### 13. pr-merge-watcher

**Current behavior:**

- Scans `runs/*/status.json` for PRs in review
- Updates `status.json` to `done` when merged
- Updates Notion to Done via MCP

**Required changes:**

```typescript
// Need new API method: listTicketsByState()
// For now, would need to track ticket IDs externally

// When PR merged:
await client.transitionState(ticketId, 'DONE', 'pr-merged')
// Notion sync happens automatically
```

**API calls needed:**

- `transitionState()` - Move to DONE
- **New method needed:** `listTicketsByState()` or similar to find PRs to check

---

### 14. pipeline-tracker

**Current behavior:**

- Scans all `runs/*/status.json` files
- Displays dashboard of pipeline runs
- Syncs status to Notion

**Required changes:**

```typescript
// Need new API method: listTickets()
// Would replace file scanning

// For sync:
await client.queueSync(ticketId, 'update_notion', { status: notionStatus })
```

**API calls needed:**

- **New method needed:** `listTickets()` with filters
- `queueSync()` - Queue Notion updates

---

### 15. metrics-dashboard

**Current behavior:**

- Scans all `runs/*/status.json` files
- Calculates cycle times, success rates
- Writes `metrics-summary.json`

**Required changes:**

```typescript
// Need new API endpoint for metrics
// OR new list method to get all tickets

// Metrics can be calculated from ticket records:
// - state_changed_at timestamps
// - created_at / completed_at for cycle time
```

**API calls needed:**

- **New method/endpoint needed:** `getMetrics()` or `listTickets()` with date filters

---

### 16. stacked-pr-manager

**Current behavior:**

- Uses Graphite CLI for stacked PRs
- Updates `status.json` with stack info

**Required changes:**

```typescript
// Stack info could be stored in ticket.metadata
// No direct API state changes; uses pr-creator for each PR
```

**API calls needed:**

- `getTicket()` - Get ticket context
- Stack tracking may need `metadata` updates

---

### 17. coderabbit-intake

**Current behavior:**

- Finds GitHub issues created by CodeRabbit
- Creates worktree and starts implementation
- May create run directory

**Required changes:**

```typescript
// For GitHub-sourced tickets:
const ticket = await client.createTicket({
  notion_page_id: '', // Or use github_issue_id field
  title: issueTitle,
  source: 'github',
  metadata: { github_issue_url, github_issue_number },
})
```

**API calls needed:**

- `createTicket()` - Create ticket record

**Note:** May need API changes to support GitHub as primary source (currently `notion_page_id` is required).

---

### Skills Without Migration Needs

These skills don't interact with pipeline state files:

| Skill                   | Reason                                         |
| ----------------------- | ---------------------------------------------- |
| `slack-context-fetcher` | Writes to `slack-context.md`, not status files |
| `webapp-testing`        | Takes screenshots, no pipeline state           |

---

## Common Patterns

### Initializing the Client

```typescript
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'https://pipeline-api.example.com',
  agentId: process.env.AGENT_ID ?? 'unknown-agent',
})
```

### Finding a Ticket

```typescript
// By internal ID (if known)
const ticket = await client.getTicket(ticketId)

// By Notion page ID
const ticket = await client.findByNotionId(notionPageId)
```

### Transitioning State

```typescript
await client.transitionState(
  ticketId,
  'RESEARCH', // target state
  'research-orchestrator-started' // trigger description
)
```

### Handling Errors

```typescript
import { PipelineAPIError } from '@pipeline/client'

try {
  await client.getTicket(id)
} catch (e) {
  if (e instanceof PipelineAPIError) {
    if (e.status === 404) {
      // Ticket not found
    }
  }
  throw e
}
```

---

## Testing Approach

### Unit Tests

Each skill should have unit tests that mock the `PipelineClient`:

```typescript
import { vi } from 'vitest'
import { PipelineClient } from '@pipeline/client'

vi.mock('@pipeline/client', () => ({
  PipelineClient: vi.fn().mockImplementation(() => ({
    getTicket: vi.fn().mockResolvedValue({ id: 'test', state: 'INTAKE' }),
    transitionState: vi.fn().mockResolvedValue(undefined),
  })),
}))
```

### Integration Tests

Test against a local API instance:

```bash
# Start local API
docker compose up -d api

# Run skill with local config
PIPELINE_API_URL=http://localhost:3000 node skill.js
```

---

## Migration Order

Recommended order based on dependencies:

1. **ticket-intake** - Entry point, creates tickets
2. **research-orchestrator** - First consumer of ticket data
3. **plan-generator** - Reads ticket, transitions state
4. **pr-creator** - Creates PRs, critical path
5. **pr-merge-watcher** - Closes loop
6. **pipeline-tracker** - Needs list endpoint
7. **metrics-dashboard** - Needs metrics endpoint
8. Remaining skills (low priority, mostly local operations)

---

## API Status

All required methods are now available in `@pipeline/client`:

| Method                 | Purpose                            | Used By                                               | Status       |
| ---------------------- | ---------------------------------- | ----------------------------------------------------- | ------------ |
| `listTickets(filters)` | List tickets by state, agent, etc. | pipeline-tracker, pr-merge-watcher, metrics-dashboard | ✅ Available |
| `createTicket()`       | Create new ticket                  | ticket-intake, coderabbit-intake                      | ✅ Available |
| `getTicket()`          | Get ticket by ID                   | All skills                                            | ✅ Available |
| `findByNotionId()`     | Find ticket by Notion page ID      | ticket-intake                                         | ✅ Available |
| `transitionState()`    | Change ticket state                | All skills                                            | ✅ Available |
| `setPRCreated()`       | Record PR URL                      | pr-creator                                            | ✅ Available |
| `queueSync()`          | Queue Notion/GitHub sync           | ticket-intake, pr-creator, pipeline-tracker           | ✅ Available |

**Optional future additions:**

| Method                         | Purpose                    | Notes                                                  |
| ------------------------------ | -------------------------- | ------------------------------------------------------ |
| `updateMetadata(id, metadata)` | Update ticket metadata     | Can use ticket metadata field via createTicket         |
| `getMetrics()`                 | Aggregate metrics endpoint | Metrics can be calculated client-side from listTickets |

---

## Skills Summary

All 17 pipeline skills use the Cloud API:

| Category                 | Skills                                                                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Full API integration** | ticket-intake, research-orchestrator, plan-generator, pr-creator, pr-merge-watcher, pipeline-tracker, metrics-dashboard, ci-checker, final-qa-launcher, review-orchestrator, coderabbit-intake |
| **API for context**      | pr-split-advisor, tdd-assessor, quality-gates-runner, stacked-pr-manager, coderabbit-reviewer                                                                                                  |
| **No API needed**        | quality-checks, slack-context-fetcher, webapp-testing                                                                                                                                          |

All skills require `PIPELINE_API_URL` and `AGENT_ID` environment variables to be set.
