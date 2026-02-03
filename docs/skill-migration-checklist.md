# Skill Migration Checklist

Tracks migration of skills from local JSON storage to Cloud API.

> **Note:** These skills are SKILL.md instruction files for AI agents, not executable code. For instruction-based skills, documenting the API mode workflow IS the migration—there is no code to modify.

## Blockers

- [x] **@pipeline/client published** - Package available in monorepo via workspace dependencies
- [x] **listTickets() method** - Implemented in @pipeline/client
- [ ] **updateMetadata() method** - Optional, not yet implemented (can use ticket metadata field instead)

## Migration Status

| Skill                 | Needs Update | Changes Required                                        | Blocked By | Status  |
| --------------------- | ------------ | ------------------------------------------------------- | ---------- | ------- |
| ticket-intake         | Yes          | Replace local JSON with `createTicket()`, `queueSync()` | -          | ✅ Done |
| research-orchestrator | Yes          | Use `getTicket()`, `transitionState()`                  | -          | ✅ Done |
| plan-generator        | Yes          | Use `getTicket()`, `transitionState()`                  | -          | ✅ Done |
| pr-split-advisor      | Minimal      | Use `getTicket()` for context                           | -          | ✅ Done |
| tdd-assessor          | Minimal      | Optional `getTicket()`                                  | -          | ✅ Done |
| quality-gates-runner  | Minimal      | Optional `transitionState()`                            | -          | ✅ Done |
| quality-checks        | No           | No pipeline state interaction                           | -          | N/A     |
| review-orchestrator   | Yes          | Use `getTicket()`                                       | -          | ✅ Done |
| coderabbit-reviewer   | Minimal      | Optional `getTicket()`                                  | -          | ✅ Done |
| final-qa-launcher     | Yes          | Use `getTicket()`                                       | -          | ✅ Done |
| pr-creator            | Yes          | Use `setPRCreated()`, `queueSync()`                     | -          | ✅ Done |
| ci-checker            | Yes          | Use `getTicket()` for PR info                           | -          | ✅ Done |
| pr-merge-watcher      | Yes          | Use `transitionState()`, `listTickets()`                | -          | ✅ Done |
| pipeline-tracker      | Yes          | Use `listTickets()`, `queueSync()`                      | -          | ✅ Done |
| metrics-dashboard     | Yes          | Use `listTickets()` for metrics                         | -          | ✅ Done |
| stacked-pr-manager    | Minimal      | Use `getTicket()`, metadata updates                     | -          | ✅ Done |
| coderabbit-intake     | Yes          | Use `createTicket()` with github source                 | -          | ✅ Done |
| slack-context-fetcher | No           | Writes local files only                                 | -          | N/A     |
| webapp-testing        | No           | No pipeline state interaction                           | -          | N/A     |

## Summary

| Category                        | Count |
| ------------------------------- | ----- |
| ✅ Migrated (API Mode complete) | 17    |
| N/A (No pipeline interaction)   | 3     |

**Migration Status: COMPLETE** — All skills requiring API mode have been updated.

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

Since these are SKILL.md instruction files (not executable code), migration is complete when the skill documents how an AI agent should use the API. There is no code to modify—the instructions ARE the implementation.

A skill is considered fully migrated when:

- [x] API Mode section documented in SKILL.md with clear instructions
- [x] Documents which `@pipeline/client` methods to use
- [x] Includes code examples the agent can follow
- [x] Specifies `queueSync()` for Notion updates (where applicable)

## Architecture

- **All state via API** - Skills use `@pipeline/client` for ticket data and state transitions
- **Working artifacts local** - plan.md, research-report.md, review-comments.md saved to `$PIPELINE_DIR/runs/`
- **Notion sync via queue** - Skills call `queueSync()`, sync-worker handles actual Notion updates
- **Required env vars** - `PIPELINE_API_URL` and `AGENT_ID` must be set
