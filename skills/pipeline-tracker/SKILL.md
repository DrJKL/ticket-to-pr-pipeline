---
name: pipeline-tracker
description: 'Syncs pipeline status to Notion and views dashboard. Use to check pipeline status, sync to Notion, resume runs, or archive completed work.'
---

# Pipeline Tracker

Tracks ticket-to-PR pipeline runs, syncs status to Notion, and provides a dashboard view.

## Commands

Parse the user's request to determine which command to run:

- `status` (default) - Show dashboard of all runs
- `sync` - Update Notion with current status
- `resume {ticket-id}` - Resume a paused run
- `archive` - Clean up completed runs
- `check-merged` - Check for merged PRs and update Notion to Done

## Configuration

```bash
# Uses PIPELINE_DIR env var with fallback
PIPELINE_DIR="${PIPELINE_DIR:-$HOME/repos/ticket-to-pr-pipeline}"
RUNS_DIR="$PIPELINE_DIR/runs"
NOTION_DATABASE="Comfy Tasks"
```

Set `PIPELINE_DIR` in your shell config to customize the location.

## Command: status (default)

1. **Scan runs directory:**

   ```bash
   ls "$RUNS_DIR"
   ```

2. **For each run directory**, read `status.json`:

   ```bash
   cat "$RUNS_DIR/{ticket-id}/status.json"
   ```

3. **Present dashboard:**

   ```markdown
   # Pipeline Dashboard

   ## Active Runs

   | Ticket  | Status     | Phase          | PR   | Last Updated |
   | ------- | ---------- | -------------- | ---- | ------------ |
   | {title} | 🟢 Active  | research       | -    | 2h ago       |
   | {title} | 🟡 Review  | pr-created     | #123 | 1d ago       |
   | {title} | 🔴 Blocked | implementation | -    | 3d ago       |

   ## Details

   ### {Ticket Title}

   - **Notion:** {ticketUrl}
   - **Status:** {status}
   - **Started:** {startedAt}
   - **Last Updated:** {lastUpdated}
   - **PR:** {prUrl or "not created"}
   - **Blockers:** {blockers array or "none"}
   ```

4. **Offer options:**
   ```
   Options:
   A) Sync all to Notion
   B) View details for specific run
   C) Resume a run
   D) Archive completed runs
   ```

### Status Icons

- 🟢 Active: research, planning, tasking, implementation
- 🟡 Review: review, qa, pr-ready, pr-created
- 🔴 Blocked: blocked
- ✅ Done: done

## Command: sync

Update Notion with current pipeline status.

**⚠️ Follow [Notion Write Safety](docs/notion-write-safety.md) rules for all writes.**

1. **For each active run:**
   - Read `ticket.json` for Notion page ID (required - skip if missing)
   - Read `status.json` for current phase and previous Notion status

2. **Map phase to Notion Status:**
   | Pipeline Phase | Notion Status |
   |---------------|---------------|
   | research, planning, tasking, implementation | In Progress |
   | review, qa, pr-ready, pr-created | In Review |
   | done | Done |
   | blocked | (keep current) |

3. **Validate before each write:**
   - Page ID exists in ticket.json
   - Status transition is valid (see safety doc)
   - PR URL matches `^https://github\.com/[^/]+/[^/]+/pull/\d+$`

4. **Update Notion using MCP:**
   - Update Status property (only if transition valid)
   - Update GitHub PR property if prUrl exists
   - Ensure Assignee is set (assign only, never unassign)

5. **Log each write** to `status.json`:

   ```json
   {
     "field": "Status",
     "value": "In Review",
     "previousValue": "In Progress",
     "at": "...",
     "skill": "pipeline-tracker",
     "success": true
   }
   ```

6. **Report results:**
   ```
   Synced {X} runs to Notion:
   - {Ticket 1}: Status → In Progress ✅
   - {Ticket 2}: Status → In Review, PR → #123 ✅
   - {Ticket 3}: Skipped (invalid transition Done → In Progress)
   ```

## Command: resume {ticket-id}

Resume a paused or stale pipeline run.

1. **Load status:**

   ```bash
   cat "$RUNS_DIR/{ticket-id}/status.json"
   ```

2. **Determine next skill based on phase:**
   | Phase | Next Skill |
   |-------|------------|
   | research | research-orchestrator |
   | planning | plan-generator |
   | tasking | task-breakdown |
   | implementation | implementation-runner |
   | review | code-review |
   | qa | qa-runner |
   | pr-ready | pr-creator |
   | pr-created | (wait for merge) |
   | blocked | (show blockers, ask user) |

3. **Prompt user:**

   ```
   Resuming: {ticketTitle}

   Current phase: {status}
   Last updated: {lastUpdated}
   Blockers: {blockers or "none"}

   Next step: Load {skill-name} skill

   Continue? (Y/n)
   ```

4. **If confirmed**, load the appropriate skill.

## Command: archive

Clean up completed runs.

1. **Find completed runs** (status = "done"):

   ```bash
   for dir in "$RUNS_DIR"/*/; do
     if [ -f "$dir/status.json" ]; then
       status=$(cat "$dir/status.json" | jq -r '.status')
       if [ "$status" = "done" ]; then
         echo "$dir"
       fi
     fi
   done
   ```

2. **List candidates and confirm:**

   ```
   Found {X} completed runs:
   - {ticket-id}: {title}

   Archive these? (Y/n)
   ```

3. **Archive (move to archive/):**

   ```bash
   mkdir -p "$RUNS_DIR/archive"
   mv "$RUNS_DIR/{ticket-id}" "$RUNS_DIR/archive/"
   ```

4. **Report:**
   ```
   Archived {X} completed runs.
   ```

## status.json Schema

```json
{
  "ticketId": "xxx",
  "ticketTitle": "Feature name",
  "ticketUrl": "https://notion.so/...",
  "status": "research|planning|tasking|implementation|review|qa|pr-ready|pr-created|done|blocked",
  "prNumber": 123,
  "prUrl": "https://github.com/...",
  "startedAt": "2024-01-15T10:00:00Z",
  "lastUpdated": "2024-01-15T14:30:00Z",
  "blockers": ["Waiting for design feedback"],
  "notes": ["Slack thread context included"]
}
```

## ticket.json Schema

```json
{
  "pageId": "notion-page-id",
  "title": "Ticket title",
  "url": "https://notion.so/...",
  "team": "frontend|backend|ml"
}
```

## Empty State

If no runs exist:

```
# Pipeline Dashboard

No active pipeline runs.

To start a new run, use the ticket-picker skill.
```

## Command: check-merged

Check for merged PRs and update Notion status to Done. This handles the common case where you close the agent before PR merge.

1. **Find runs in review state:**

   ```bash
   find "$RUNS_DIR" -name "status.json" -exec jq -c \
     'select(.status | test("pr-created|in-review|ci-passed")) |
      {id: .ticketId, prNumber: .prNumber}' {} \; 2>/dev/null
   ```

2. **Check each PR's merge status:**

   ```bash
   gh pr view $PR_NUMBER --json state,mergedAt
   ```

3. **For merged PRs, update Notion:**
   - Status: In Review → Done
   - Log write to status.json

4. **Update local status:**

   ```bash
   jq '.status = "done" | .completedAt = now' status.json
   ```

5. **Report:**
   ```
   Checked {X} open PRs:
   - ABC-123: PR #456 merged ✅ → Notion updated to Done
   - DEF-456: PR #789 still open
   ```

For detailed merge watching (including closed PR handling), use `/skill pr-merge-watcher`.

## Auto-Check on Status

When running `status` command, automatically check for merged PRs:

```markdown
# Pipeline Dashboard

⚡ Quick check: Found 1 merged PR not yet marked Done
→ ABC-123: PR #456 merged 2 days ago

Update Notion now? (Y/n)
```

## Notion Properties

Update these properties in "Comfy Tasks" database:

- **Status**: Select property (Not Started, In Progress, In Review, Done)
- **GitHub PR**: URL property
- **Assignee**: Person property

## API Mode

When `PIPELINE_API_URL` is set, query tickets via the distributed API instead of scanning local `runs/*/status.json` files.

### Environment Variables

```bash
export PIPELINE_API_URL="http://localhost:3000"
export AGENT_ID="pipeline-tracker"  # identifies this agent in logs
```

### Setup

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'http://localhost:3000',
  agentId: process.env.AGENT_ID ?? 'unknown-agent',
});
```

### Listing Tickets

```typescript
// List all tickets (replaces scanning runs/*/status.json)
const { tickets, total } = await client.listTickets({});

// Filter by state (single state per call)
const prCreated = await client.listTickets({ state: 'PR_CREATED' });
const research = await client.listTickets({ state: 'RESEARCH' });

// Filter by agent
const myTickets = await client.listTickets({ agent_id: 'my-agent' });

// Pagination
const page2 = await client.listTickets({ limit: 10, offset: 10 });

// Get a specific ticket by ID
const ticket = await client.getTicket('abc12345');
```

The `listTickets()` method returns:
```typescript
{
  tickets: Ticket[];  // array of ticket objects
  total: number;      // total count matching filter
  limit: number;      // page size
  offset: number;     // current offset
}
```

### Updating Ticket State

```typescript
// Transition a ticket to a new state
await client.transitionState('abc12345', 'DONE', 'PR merged');
await client.transitionState('abc12345', 'BLOCKED', 'Waiting for design review');
```

### Syncing to Notion

Notion updates are handled via the sync queue, not direct API calls. This allows the server to batch and retry syncs:

```typescript
// Queue a Notion status update
await client.queueSync('abc12345', 'update_notion', { status: 'Done' });

// Queue a PR URL update
await client.queueSync('abc12345', 'update_notion', { 
  status: 'In Review',
  prUrl: 'https://github.com/org/repo/pull/123'
});
```

This eliminates the need for each agent to have Notion credentials—the server handles all Notion writes.

### Error Handling

```typescript
try {
  const ticket = await client.getTicket('invalid-id');
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API error ${error.status}: ${error.message}`);
  }
}
```
