---
name: ticket-intake
description: 'Parse ticket URL (Notion or GitHub), extract all data, initialize pipeline run. Use when starting work on a new ticket or when asked to pick up a ticket.'
---

# Ticket Intake

Parses a ticket URL from supported sources (Notion or GitHub), extracts all relevant information, and initializes a pipeline run directory for tracking work.

## Supported Sources

| Source | URL Pattern                                    | Provider File       |
| ------ | ---------------------------------------------- | ------------------- |
| Notion | `https://notion.so/...` `https://www.notion.so/...` | `providers/notion.md` |
| GitHub | `https://github.com/{owner}/{repo}/issues/{n}` | `providers/github.md` |

## Quick Start

When given a ticket URL:

1. **Detect source type** from URL pattern
2. **Load provider-specific logic** from `providers/` directory
3. Fetch ticket content via appropriate API
4. Extract and normalize properties to common schema
5. Create pipeline run directory with artifacts
6. Update source (Notion status / GitHub comment)
7. Output summary and next steps

## Configuration

The pipeline uses the `PIPELINE_DIR` environment variable to locate the runs directory:

```bash
# Default if not set
PIPELINE_DIR="${PIPELINE_DIR:-$HOME/repos/ticket-to-pr-pipeline}"
RUNS_DIR="$PIPELINE_DIR/runs"
```

Set this in your shell config (e.g., `.bashrc` or `.zshrc`) to customize the location.

## Workflow

### Step 1: Detect Source Type

Parse the URL to determine source:

```javascript
if (url.includes('notion.so')) {
  source = 'notion'
  // Load providers/notion.md
} else if (url.match(/github\.com\/[^\/]+\/[^\/]+\/issues\/\d+/)) {
  source = 'github'
  // Load providers/github.md
} else {
  // Error: Unsupported URL format
}
```

### Step 2: Load Provider

Read the appropriate provider file for source-specific instructions:

- **Notion**: `providers/notion.md` - Uses Notion MCP, handles Slack links
- **GitHub**: `providers/github.md` - Uses `gh` CLI, handles Dosu comments

Follow the provider's instructions for:
- Fetching content
- Extracting properties
- Updating the source

### Step 3: Normalize to Common Schema

All providers must output normalized `ticket.json` following `schema.md`:

```json
{
  "id": "abc12345",
  "url": "https://...",
  "source": "notion | github",
  "title": "Ticket title",
  "description": "Full description",
  "status": "Not Started",
  "assignee": "username",
  "priority": "High",
  "area": "UI",
  "labels": ["bug", "frontend"],
  "acceptanceCriteria": ["Criterion 1", "Criterion 2"],
  "fetchedAt": "2024-01-15T10:30:00Z",
  
  // Plus source-specific fields from provider
}
```

### Step 4: Create Pipeline Run Directory

Create directory structure at:

```
$PIPELINE_DIR/runs/{ticket-id}/
├── status.json          # Current pipeline status
├── ticket.json          # Extracted ticket data (normalized)
├── research-report.md   # (created later)
├── plan.md              # (created later)
├── tasks.md             # (created later)
└── review-comments.md   # (created later)
```

**Generate ticket-id**:
- Notion: First 8 characters of page ID (e.g., `abc12345`)
- GitHub: `gh-{owner}-{repo}-{issue}` sanitized (e.g., `gh-comfy-frontend-123`)

**Initialize status.json**:

```json
{
  "ticketId": "abc12345",
  "ticketUrl": "https://...",
  "source": "notion | github",
  "status": "research",
  "startedAt": "2024-01-15T10:30:00Z",
  "lastUpdated": "2024-01-15T10:30:00Z"
}
```

### Step 5: Update Source

Follow provider-specific update instructions:

- **Notion**: Update Status to "In Progress", assign to pipeline owner (REQUIRED)
- **GitHub**: Add comment indicating pipeline started, optionally self-assign

Log all writes to `status.json` under `notionWrites` or `githubWrites`.

### Step 6: Verify Completion

**Before outputting summary, confirm:**

- [ ] Source type detected correctly
- [ ] Run directory created at `runs/{ticket-id}/`
- [ ] `ticket.json` saved with normalized data + source-specific fields
- [ ] `status.json` initialized with correct `source` field
- [ ] Source updated (Notion status / GitHub comment)
- [ ] Write logs recorded in status.json

### Step 7: Output Summary

Print a clear summary:

```markdown
## Ticket Intake Complete

**Source:** Notion | GitHub
**Title:** [Ticket title]
**ID:** abc12345
**Status:** In Progress (updated)
**Priority:** High
**Area:** UI

### Description

[Brief description or first 200 chars]

### Acceptance Criteria

- [ ] Criterion 1
- [ ] Criterion 2

### Links

- **Ticket:** [Original URL]
- **Slack:** [Slack link] ← (Notion only) Copy thread content manually if needed

### Pipeline Run

- **Directory:** $PIPELINE_DIR/runs/abc12345/
- **Status:** Research phase initialized

---

**Next Step:** Load the `research-orchestrator` skill to begin research phase.
```

## Error Handling

### Unsupported URL

```
❌ Unsupported ticket URL format.

Supported formats:
- Notion: https://notion.so/... or https://www.notion.so/...
- GitHub: https://github.com/{owner}/{repo}/issues/{number}

Received: [provided URL]
```

### Provider-Specific Errors

See individual provider files for source-specific error handling:
- `providers/notion.md` - Authentication, page not found
- `providers/github.md` - Auth, rate limits, issue not found

### Missing Properties

Continue with available data and note what's missing:

```
⚠️ Some properties unavailable:
- Priority: not found (using default: Medium)
- Area: not found

Proceeding with available data...
```

## Notes

- This skill focuses ONLY on intake - it does not do research
- Always create the run directory even if some data is missing
- Pipeline status tracks progress through phases: research → planning → implementation → review → qa → done
- The `runs/` directory is gitignored - artifacts stay local
- The `source` field in ticket.json determines which research strategies to use

## API Mode

When `PIPELINE_API_URL` is set, the pipeline uses a distributed API instead of local file I/O.

### Environment Variables

```bash
export PIPELINE_API_URL="http://localhost:3000"  # or remote server
export AGENT_ID="agent-001"                      # identifies this agent instance
```

### Using the API Client

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'http://localhost:3000',
  agentId: process.env.AGENT_ID ?? 'unknown-agent',
});

// Create a new ticket
const ticket = await client.createTicket({
  notion_page_id: 'abc12345-...',  // Full Notion page UUID
  title: 'Ticket title',
  source: 'notion',
  metadata: {
    description: 'Full description',
    priority: 'High',
    labels: ['bug', 'frontend'],
  },
});

// Transition to research phase
await client.transitionState(ticket.id, 'RESEARCH', 'Intake complete, starting research');

// Queue a Notion status update via the sync queue
await client.queueSync(ticket.id, 'UPDATE_NOTION_STATUS', { status: 'In Progress' });
```

### Available Methods

| Method | Description |
|--------|-------------|
| `createTicket({ notion_page_id, title, source, metadata })` | Create a new ticket in the API |
| `getTicket(id)` | Retrieve a ticket by ID |
| `findByNotionId(notionPageId)` | Look up a ticket by its Notion page ID |
| `listTickets({ state, agent_id, limit, offset })` | List tickets with optional filters |
| `transitionState(id, state, reason)` | Move ticket to a new state (e.g., `'RESEARCH'`) |
| `setPRCreated(id, prUrl)` | Mark ticket as having a PR created |
| `queueSync(id, action, payload)` | Queue a sync action (e.g., Notion status update) |

### Error Handling

```typescript
try {
  await client.createTicket({ ... });
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`);
  }
  throw error;
}
```

### Backward Compatibility

Local file mode (`runs/` directory) is still supported for offline use. The skill auto-detects mode:

```typescript
const isApiMode = !!process.env.PIPELINE_API_URL;
if (isApiMode) {
  // Use PipelineClient to create ticket via API
} else {
  // Use local file I/O (PIPELINE_DIR/runs/)
}
```

When in local mode, the skill writes `ticket.json` and `status.json` directly to the `runs/{ticket-id}/` directory as described in Step 4.
