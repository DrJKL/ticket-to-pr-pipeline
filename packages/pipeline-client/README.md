# @pipeline/client

TypeScript client library for the ticket-to-pr-pipeline API.

## Installation

```bash
pnpm add @pipeline/client
```

## Configuration

```typescript
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: 'https://pipeline-api.example.com', // optional, defaults to PIPELINE_API_URL env var or localhost:3000
  apiKey: 'your-api-key', // optional, defaults to PIPELINE_API_KEY env var
  agentId: 'agent-123',
})
```

### Configuration Options

| Option    | Description                             | Default                                               |
| --------- | --------------------------------------- | ----------------------------------------------------- |
| `apiUrl`  | Base URL of the pipeline API            | `PIPELINE_API_URL` env var or `http://localhost:3000` |
| `apiKey`  | API key for authentication              | `PIPELINE_API_KEY` env var                            |
| `agentId` | Unique identifier for the calling agent | Required                                              |

### Environment Variables

| Variable           | Description                  |
| ------------------ | ---------------------------- |
| `PIPELINE_API_URL` | Base URL of the pipeline API |
| `PIPELINE_API_KEY` | API key for authentication   |

The client supports two authentication methods:

### Local Development (API Key)

Set the `PIPELINE_API_KEY` environment variable or pass `apiKey` to the constructor:

```bash
export PIPELINE_API_KEY="your-api-key"
export PIPELINE_API_URL="http://localhost:3000"
```

### Cloud Run (GCP Identity Token)

When running on GCP (Cloud Run, Compute Engine, etc.), the client automatically fetches an identity token from the metadata server using the service account's default credentials.

## Methods

### createTicket

```typescript
const ticket = await client.createTicket({
  notion_page_id: 'abc123',
  title: 'Implement feature X',
  source: 'notion',
  metadata: { priority: 'high' },
})
```

### getTicket

```typescript
const ticket = await client.getTicket('ticket-uuid')
```

### findByNotionId

```typescript
const ticket = await client.findByNotionId('notion-page-id')
```

### listTickets

```typescript
const result = await client.listTickets({
  state: 'RESEARCH',
  limit: 20,
  offset: 0,
})
```

### transitionState / updateTicketState

```typescript
const ticket = await client.transitionState('ticket-uuid', 'RESEARCH', 'Moving to research')
```

### setPRCreated

```typescript
await client.setPRCreated('ticket-uuid', 'https://github.com/org/repo/pull/123')
```

### queueSync

Queue a sync action to update the ticket's associated Notion page.

```typescript
// Update status
await client.queueSync('ticket-uuid', 'update_status', { status: 'In Progress' })

// Update PR URL
await client.queueSync('ticket-uuid', 'update_pr_url', { prUrl: 'https://github.com/org/repo/pull/123' })

// Mark as done
await client.queueSync('ticket-uuid', 'mark_done')

// With high priority
await client.queueSync('ticket-uuid', 'update_status', { status: 'Done' }, 'high')
```

## Error Handling

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client'

try {
  await client.getTicket('invalid-id')
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`)
  }
}
```

## Types

```typescript
import type { Ticket, TicketState } from '@pipeline/client'
import { TICKET_STATES, VALID_TRANSITIONS } from '@pipeline/client'
```
