---
name: pr-merge-watcher
description: Checks for merged PRs and updates Notion to Done. Use daily or on-demand to close out completed tickets after PR merge.
---

# PR Merge Watcher

Scans open pipeline tickets for merged PRs and updates Notion status to Done. Handles the common case where the agent is closed before PR merge.

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

**Defaults (no setup required):**

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

**For write operations** (state transitions, sync), set:

```bash
export PIPELINE_API_KEY="..."  # Get from GCP Secret Manager or ask admin
```

## When to Use

- Daily maintenance check
- After you know PRs have merged
- Resume pipeline-tracker shows stale "In Review" tickets

## Workflow

### 1. Find Tickets with Open PRs

Query the API for tickets in PR_CREATED state:

```typescript
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app',
  agentId: process.env.AGENT_ID ?? 'pr-merge-watcher',
})

const { tickets } = await client.listTickets({ state: 'PR_CREATED', limit: 100 })
```

### 2. Check PR Merge Status

For each ticket with a PR:

```bash
PR_NUMBER=123
gh pr view $PR_NUMBER --json state,mergedAt --jq '{state, mergedAt}'
```

Possible states:

- `OPEN` - PR still open, skip
- `MERGED` - PR merged, update via API
- `CLOSED` - PR closed without merge, mark as abandoned

### 3. Update State for Merged PRs

For each merged PR, transition state and queue Notion update:

```typescript
if (prState === 'MERGED') {
  // Transition to DONE
  await client.transitionState(ticket.id, 'DONE', 'pr-merged')

  // Queue Notion update (may be automatic depending on server config)
  await client.queueSync(ticket.id, 'update_notion', { status: 'Done' })
}
```

**⚠️ Follow [Notion Write Safety](docs/notion-write-safety.md) rules.**

### 4. Handle Closed (Not Merged)

If PR was closed without merging:

```markdown
⚠️ PR #123 was closed without merging

Ticket: {ticket title}
PR: {pr url}

Options:

1. Mark ticket as abandoned (Status → Not Started)
2. Keep current status (investigate later)
3. Archive run locally only

Your choice:
```

### 5. Generate Report

```markdown
# PR Merge Watcher Report

**Scanned:** {timestamp}
**Runs checked:** {N}

## Merged PRs (Updated to Done)

| Ticket  | PR   | Merged At  |
| ------- | ---- | ---------- |
| ABC-123 | #456 | 2024-01-15 |
| DEF-456 | #789 | 2024-01-16 |

## Still Open

| Ticket  | PR   | Status          | Age    |
| ------- | ---- | --------------- | ------ |
| GHI-789 | #101 | Awaiting review | 3 days |

## Closed Without Merge

| Ticket  | PR   | Action Taken     |
| ------- | ---- | ---------------- |
| JKL-012 | #102 | Marked abandoned |

## Summary

- **Completed:** 2 tickets marked Done
- **Open:** 1 PR awaiting review
- **Abandoned:** 1 closed PR
```

## Batch Mode

Run without prompts for automation:

```bash
# Auto-update all merged PRs, skip closed ones
amp -c "/skill pr-merge-watcher --batch"
```

In batch mode:

- Merged PRs → Auto-update to Done
- Closed PRs → Log warning, don't modify
- Open PRs → Skip silently

## Scheduled Execution

Add to daily workflow:

```bash
# Morning check
0 9 * * * cd "${PIPELINE_DIR:-$HOME/repos/ticket-to-pr-pipeline}" && amp -c "/skill pr-merge-watcher --batch" >> logs/merge-watcher.log 2>&1
```

Or integrate with pipeline-tracker:

```markdown
When running `/skill pipeline-tracker`:

1. Show dashboard
2. Auto-run pr-merge-watcher check
3. Report any newly completed tickets
```

## GitHub Webhook Alternative

For real-time updates, set up a GitHub webhook:

1. Create webhook on repo for `pull_request` events
2. Filter for `action: closed` with `merged: true`
3. Trigger Notion update via API

This is more complex but provides instant updates.

## Edge Cases

### PR Merged to Different Branch

If PR merged to non-main branch (e.g., staging):

- Check if eventually merged to main
- Or mark as "partial" completion

### Multiple PRs per Ticket (Stacked)

Check stack.json for multi-PR tickets:

- All PRs merged → Done
- Some merged → Keep In Review
- Track individual PR states

### Notion Page Deleted

If ticket page no longer exists:

- Log error
- Archive run locally
- Don't retry

## Integration with Pipeline

**Trigger Points:**

- Manual: `/skill pr-merge-watcher`
- Via pipeline-tracker dashboard
- Scheduled cron job
- GitHub webhook (advanced)

**State Transitions:**

| Current State | PR Status | New State   | Reason    |
| ------------- | --------- | ----------- | --------- |
| PR_CREATED    | MERGED    | DONE        | pr-merged |
| PR_CREATED    | CLOSED    | ABANDONED   | pr-closed |
| PR_CREATED    | OPEN      | (no change) | -         |

## Notion Sync

Notion updates happen via the sync queue:

- `queueSync()` schedules the update
- Server processes queue asynchronously
- Handles rate limits and retries automatically

For immediate updates, check if your server auto-queues Notion syncs on state transitions.

## Error Handling

```typescript
import { PipelineAPIError } from '@pipeline/client'

try {
  const { tickets } = await client.listTickets({ state: 'PR_CREATED' })
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`)
  }
  throw error
}
```

### Missing Configuration

```
❌ Missing required environment variables.

PIPELINE_API_KEY must be set for write operations. Get it from GCP Secret Manager or ask admin.
```
