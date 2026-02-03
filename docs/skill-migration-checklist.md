# Skill Migration Checklist

Tracks migration of skills from local JSON storage to Cloud API.

## Blockers

- [x] **@pipeline/client published** - Package available in monorepo via workspace dependencies
- [x] **listTickets() method** - Implemented in @pipeline/client
- [ ] **updateMetadata() method** - Optional, not yet implemented (can use ticket metadata field instead)

## Migration Status

| Skill | Needs Update | Changes Required | Blocked By | Status |
|-------|--------------|------------------|------------|--------|
| ticket-intake | Yes | Replace local JSON with `createTicket()`, `queueSync()` | - | ✅ Documented |
| research-orchestrator | Yes | Use `getTicket()`, `transitionState()` | - | ✅ Documented |
| plan-generator | Yes | Use `getTicket()`, `transitionState()` | - | ✅ Documented |
| pr-split-advisor | Minimal | Use `getTicket()` for context | - | ✅ Documented |
| tdd-assessor | Minimal | Optional `getTicket()` | - | ✅ Documented |
| quality-gates-runner | Minimal | Optional `transitionState()` | - | ✅ Documented |
| quality-checks | No | No pipeline state interaction | - | N/A |
| review-orchestrator | Yes | Use `getTicket()` | - | ✅ Documented |
| coderabbit-reviewer | Minimal | Optional `getTicket()` | - | ✅ Documented |
| final-qa-launcher | Yes | Use `getTicket()` | - | ✅ Documented |
| pr-creator | Yes | Use `setPRCreated()`, `queueSync()` | - | ✅ Documented |
| ci-checker | Yes | Use `getTicket()` for PR info | - | ✅ Documented |
| pr-merge-watcher | Yes | Use `transitionState()`, `listTickets()` | - | ✅ Documented |
| pipeline-tracker | Yes | Use `listTickets()`, `queueSync()` | - | ✅ Documented |
| metrics-dashboard | Yes | Use `listTickets()` for metrics | - | ✅ Documented |
| stacked-pr-manager | Minimal | Use `getTicket()`, metadata updates | - | ✅ Documented |
| coderabbit-intake | Yes | Use `createTicket()` with github source | - | ✅ Documented |
| slack-context-fetcher | No | Writes local files only | - | N/A |
| webapp-testing | No | No pipeline state interaction | - | N/A |

## Summary

| Category | Count |
|----------|-------|
| Updated (API Mode documented) | 14 |
| Minimal Changes (API Mode documented) | 5 |
| No Changes Needed | 3 |

## Client API Methods Available

The `@pipeline/client` package provides these methods:

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'http://localhost:3000',
  agentId: process.env.AGENT_ID ?? 'unknown-agent',
});

// Create a ticket
await client.createTicket({
  notion_page_id: 'page-id',
  title: 'Ticket title',
  source: 'notion', // or 'github'
  metadata: { priority: 'High', ... }
});

// Get ticket by ID
await client.getTicket(id);

// Find by Notion page ID
await client.findByNotionId(notionPageId);

// List tickets with filters
await client.listTickets({
  state: 'PR_CREATED',
  agent_id: 'agent-1',
  limit: 100,
  offset: 0
});

// Transition ticket state
await client.transitionState(id, 'RESEARCH', 'research-started');

// Record PR creation
await client.setPRCreated(id, 'https://github.com/org/repo/pull/123');

// Queue sync action
await client.queueSync(id, 'update_notion', { status: 'In Progress' });
```

## Completion Criteria

A skill is considered fully migrated when:

- [x] API Mode section documented in SKILL.md
- [ ] No longer reads from `$RUNS_DIR/*/status.json` (when using API mode)
- [ ] No longer reads from `$RUNS_DIR/*/ticket.json` (when using API mode)
- [ ] Uses `@pipeline/client` for ticket operations
- [ ] Uses `queueSync()` instead of direct Notion MCP writes
- [ ] Has unit tests with mocked client

## Architecture

- **All state via API** - Skills use `@pipeline/client` for ticket data and state transitions
- **Working artifacts local** - plan.md, research-report.md, review-comments.md saved to `$PIPELINE_DIR/runs/`
- **Notion sync via queue** - Skills call `queueSync()`, sync-worker handles actual Notion updates
- **Required env vars** - `PIPELINE_API_URL` and `AGENT_ID` must be set
