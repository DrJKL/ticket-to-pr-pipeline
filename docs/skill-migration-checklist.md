# Skill Migration Checklist

Tracks migration of skills from local JSON storage to Cloud API.

## Blockers

- [ ] **@pipeline/client published** - Package must be available for skills to import
- [ ] **listTickets() method** - Needed for pipeline-tracker, pr-merge-watcher, metrics-dashboard
- [ ] **updateMetadata() method** - Needed for skills storing extra data in ticket

## Migration Status

| Skill | Needs Update | Changes Required | Blocked By | PR | Status |
|-------|--------------|------------------|------------|-----|--------|
| ticket-intake | Yes | Replace local JSON with `createTicket()`, `queueSync()` | @pipeline/client | - | Pending |
| research-orchestrator | Yes | Use `getTicket()`, `transitionState()` | @pipeline/client | - | Pending |
| plan-generator | Yes | Use `getTicket()`, `transitionState()` | @pipeline/client | - | Pending |
| pr-split-advisor | Minimal | Use `getTicket()` for context | @pipeline/client | - | Pending |
| tdd-assessor | Minimal | Optional `getTicket()` | @pipeline/client | - | Pending |
| quality-gates-runner | Minimal | Optional `transitionState()` | @pipeline/client | - | Pending |
| quality-checks | No | No pipeline state interaction | - | - | N/A |
| review-orchestrator | Yes | Use `getTicket()` | @pipeline/client | - | Pending |
| coderabbit-reviewer | Minimal | Optional `getTicket()` | @pipeline/client | - | Pending |
| final-qa-launcher | Yes | Use `getTicket()` | @pipeline/client | - | Pending |
| pr-creator | Yes | Use `setPRCreated()`, `queueSync()` | @pipeline/client | - | Pending |
| ci-checker | Yes | Use `getTicket()` for PR info | @pipeline/client | - | Pending |
| pr-merge-watcher | Yes | Use `transitionState()`, needs `listTickets()` | @pipeline/client, listTickets() | - | Blocked |
| pipeline-tracker | Yes | Needs `listTickets()`, `queueSync()` | @pipeline/client, listTickets() | - | Blocked |
| metrics-dashboard | Yes | Needs `listTickets()` or metrics endpoint | @pipeline/client, listTickets() | - | Blocked |
| stacked-pr-manager | Minimal | Use `getTicket()`, metadata updates | @pipeline/client | - | Pending |
| coderabbit-intake | Yes | Use `createTicket()` with github source | @pipeline/client | - | Pending |
| slack-context-fetcher | No | Writes local files only | - | - | N/A |
| webapp-testing | No | No pipeline state interaction | - | - | N/A |

## Summary

| Category | Count |
|----------|-------|
| Needs Update | 14 |
| Minimal Changes | 4 |
| No Changes | 3 |
| Blocked | 3 |

## Priority Order

Migration should proceed in this order:

1. **ticket-intake** - Entry point for all tickets
2. **research-orchestrator** - Reads ticket, transitions to RESEARCH
3. **plan-generator** - Transitions to PLANNING
4. **pr-creator** - Critical path, records PR
5. **pr-merge-watcher** - Closes tickets (blocked by listTickets)
6. **pipeline-tracker** - Dashboard (blocked by listTickets)
7. **metrics-dashboard** - Reporting (blocked by listTickets)
8. Other skills (low priority)

## New API Methods Needed

Before migrating blocked skills, add these to `@pipeline/client`:

```typescript
// List tickets with filters
async listTickets(filters: {
  state?: TicketState | TicketState[];
  since?: Date;
  limit?: number;
}): Promise<Ticket[]>

// Update ticket metadata
async updateMetadata(
  id: string,
  metadata: Record<string, unknown>
): Promise<void>

// Get aggregate metrics (optional, for metrics-dashboard)
async getMetrics(options: {
  since?: Date;
  until?: Date;
}): Promise<PipelineMetrics>
```

## Completion Criteria

A skill is considered migrated when:

- [ ] No longer reads from `$RUNS_DIR/*/status.json`
- [ ] No longer reads from `$RUNS_DIR/*/ticket.json`
- [ ] Uses `@pipeline/client` for ticket operations
- [ ] Uses `queueSync()` instead of direct Notion MCP writes
- [ ] Has unit tests with mocked client
- [ ] Documented in updated SKILL.md
