# @pipeline/client

TypeScript client library for the ticket-to-pr-pipeline API.

## Installation

```bash
pnpm add @pipeline/client
```

## Configuration

```typescript
import { PipelineClient } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: 'https://pipeline-api.example.com', // optional, defaults to PIPELINE_API_URL env var or localhost:3000
  apiKey: 'your-api-key', // optional, defaults to PIPELINE_API_KEY env var
  agentId: 'agent-123',
});
```

### Configuration Options

| Option    | Description                          | Default |
| --------- | ------------------------------------ | ------- |
| `apiUrl`  | Base URL of the pipeline API         | `PIPELINE_API_URL` env var or `http://localhost:3000` |
| `apiKey`  | API key for authentication           | `PIPELINE_API_KEY` env var |
| `agentId` | Unique identifier for the calling agent | Required |

### Environment Variables

| Variable | Description |
| -------- | ----------- |
| `PIPELINE_API_URL` | Base URL of the pipeline API |
| `PIPELINE_API_KEY` | API key for authentication |

## Authentication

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

Create a new ticket in the pipeline.

```typescript
const ticket = await client.createTicket({
  notion_page_id: 'abc123',
  title: 'Implement feature X',
  source: 'notion', // optional, defaults to 'notion'
  metadata: { priority: 'high' }, // optional
});
```

### getTicket

Retrieve a ticket by its ID.

```typescript
const ticket = await client.getTicket('ticket-uuid');
```

### findByNotionId

Find a ticket by its Notion page ID. Returns `null` if not found.

```typescript
const ticket = await client.findByNotionId('notion-page-id');
if (ticket) {
  console.log(`Found ticket: ${ticket.id}`);
}
```

### transitionState

Transition a ticket to a new state.

```typescript
await client.transitionState(
  'ticket-uuid',
  'RESEARCH',
  'research-agent-started'
);
```

### setPRCreated

Mark a ticket as having a PR created.

```typescript
await client.setPRCreated(
  'ticket-uuid',
  'https://github.com/org/repo/pull/123'
);
```

### queueSync

Queue a sync action for a ticket.

```typescript
await client.queueSync('ticket-uuid', 'update_notion', {
  status: 'In Progress',
  assignee: 'agent-123',
});
```

## Error Handling

The client throws `PipelineAPIError` for API errors:

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client';

try {
  await client.getTicket('invalid-id');
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`);
  }
  throw error;
}
```

### PipelineAPIError Properties

| Property  | Type     | Description              |
| --------- | -------- | ------------------------ |
| `status`  | `number` | HTTP status code         |
| `message` | `string` | Error message from API   |

## Types

For convenience, the package re-exports types from `@pipeline/shared`:

```typescript
import type { Ticket, TicketState } from '@pipeline/client';
import { TICKET_STATES, VALID_TRANSITIONS } from '@pipeline/client';
```
