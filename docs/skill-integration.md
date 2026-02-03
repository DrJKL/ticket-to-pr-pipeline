# Skill Integration Guide

How pipeline skills interact with the distributed ticket-to-PR pipeline.

## Overview

The pipeline supports two modes:

| Mode      | Storage               | Use Case                 |
| --------- | --------------------- | ------------------------ |
| **Local** | `$PIPELINE_DIR/runs/` | Single-agent, offline    |
| **API**   | Central server        | Multi-agent, distributed |

Skills auto-detect mode based on `PIPELINE_API_URL` environment variable.

## Environment Variables

| Variable           | Required       | Description                                                               |
| ------------------ | -------------- | ------------------------------------------------------------------------- |
| `PIPELINE_API_URL` | For API mode   | Base URL of the pipeline API server                                       |
| `PIPELINE_API_KEY` | Optional       | Authentication key for API requests                                       |
| `VM_ID`            | Optional       | Identifier for this agent instance (for metrics)                          |
| `PIPELINE_DIR`     | For local mode | Path to pipeline directory (default: `$HOME/repos/ticket-to-pr-pipeline`) |

### Example Configuration

```bash
# API mode (distributed)
export PIPELINE_API_URL="https://pipeline.internal.example.com"
export PIPELINE_API_KEY="pk_live_..."
export VM_ID="agent-$(hostname)"

# Local mode (offline)
export PIPELINE_DIR="$HOME/repos/ticket-to-pr-pipeline"
```

## API Client

All skills use `@pipeline/client` for API operations:

```typescript
import { createClient } from '@pipeline/client'

const client = createClient({
  baseUrl: process.env.PIPELINE_API_URL,
  apiKey: process.env.PIPELINE_API_KEY,
  vmId: process.env.VM_ID,
})
```

## Common Operations

### Create a Ticket (ticket-intake)

```typescript
const ticket = await client.createTicket({
  url: 'https://notion.so/...',
  source: 'notion',
  title: 'Feature request',
  description: 'Full description...',
  priority: 'High',
  labels: ['feature'],
})
```

### Transition State

```typescript
// Valid states: INTAKE, RESEARCH, PLANNING, IMPLEMENTATION,
//               REVIEW, QA, PR_READY, PR_CREATED, DONE, BLOCKED

await client.transitionState(ticketId, 'RESEARCH')
await client.transitionState(ticketId, 'IMPLEMENTATION')
```

### Query Tickets (pipeline-tracker)

```typescript
// List by state
const tickets = await client.list({ state: 'RESEARCH' })

// List multiple states
const active = await client.list({
  state: ['RESEARCH', 'PLANNING', 'IMPLEMENTATION'],
})

// Get single ticket
const ticket = await client.getTicket('abc12345')
```

### Register PR (pr-creator)

```typescript
await client.setPRCreated(ticketId, 'https://github.com/org/repo/pull/123')
```

### Get Metrics (metrics-dashboard)

```typescript
const metrics = await client.getMetrics({
  from: '2024-01-01',
  to: '2024-01-31',
})
```

## Backward Compatibility

Skills maintain backward compatibility with local mode:

```typescript
const isApiMode = !!process.env.PIPELINE_API_URL

if (isApiMode) {
  // Use API client
  const ticket = await client.createTicket(data)
} else {
  // Use local file I/O
  const ticketPath = `${RUNS_DIR}/${ticketId}/ticket.json`
  await fs.writeFile(ticketPath, JSON.stringify(data))
}
```

### Local Mode File Structure

```
$PIPELINE_DIR/runs/{ticket-id}/
├── status.json          # Pipeline state
├── ticket.json          # Ticket data
├── research-report.md   # Research output
├── plan.md              # Implementation plan
└── tasks.md             # Task breakdown
```

## Skill-Specific Integration

| Skill                 | API Operations                                |
| --------------------- | --------------------------------------------- |
| ticket-intake         | `createTicket()`, `transitionState()`         |
| pipeline-tracker      | `list()`, `getTicket()`, `syncToNotion()`     |
| pr-creator            | `setPRCreated()`                              |
| metrics-dashboard     | `getMetrics()`                                |
| research-orchestrator | `transitionState()`, `updateTicket()`         |
| pr-merge-watcher      | `list({ state: 'PR_CREATED' })`, `markDone()` |

## Error Handling

```typescript
try {
  await client.createTicket(data)
} catch (error) {
  if (error.code === 'NETWORK_ERROR' && !isApiMode) {
    // Fallback to local mode
    console.log('API unavailable, using local storage')
    await saveLocally(data)
  } else {
    throw error
  }
}
```

## Authentication

When `PIPELINE_API_KEY` is set, the client includes it in all requests:

```
Authorization: Bearer {PIPELINE_API_KEY}
```

For local development without auth:

```bash
export PIPELINE_API_URL="http://localhost:3000"
# No PIPELINE_API_KEY needed for local dev server
```
