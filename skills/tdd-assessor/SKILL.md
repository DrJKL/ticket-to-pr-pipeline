---
name: tdd-assessor
description: Evaluate if TDD is beneficial for current task and set up test-first approach. Use after plan and split strategy are decided.
---

# TDD Assessor

Evaluates Test-Driven Development fit for an implementation plan and sets up the TDD approach if appropriate.

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

**Defaults (no setup required):**

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

**For write operations** (state transitions), set:

```bash
export PIPELINE_API_KEY="..."  # Get from GCP Secret Manager or ask admin
```

## Prerequisites

- Ticket exists in pipeline with approved plan
- PR strategy decided

## Workflow

### 0. Verify Pipeline Ticket Exists

Before proceeding, confirm a ticket exists in the pipeline API. If not, run `ticket-intake` first.

```typescript
const ticket = await client.getTicket(ticketId)
if (!ticket) {
  throw new Error('❌ No pipeline ticket found. Run ticket-intake first to register this ticket in the pipeline API.')
}
```

If no `ticketId` is available, search by Notion page ID or list recent tickets:

```typescript
const ticket = await client.findByNotionId(notionPageId)
if (!ticket) {
  console.error('❌ No pipeline ticket found for this Notion page. Run ticket-intake first.')
  process.exit(1)
}
const ticketId = ticket.id
```

### 1. Load Context

Fetch ticket context via the Pipeline API:

```typescript
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app',
  agentId: process.env.AGENT_ID,
})

const ticket = await client.getTicket(ticketId)
// Use ticket.plan, ticket.acceptanceCriteria for TDD evaluation
```

From the ticket, identify:

- What's being built
- Complexity level
- Type of change (feature, bug fix, refactor, config)

### 2. Evaluate TDD Fit

Score these factors:

| Factor                             | Score |
| ---------------------------------- | ----- |
| Clear specifications?              | +1    |
| New feature or bug fix?            | +1    |
| Complex logic?                     | +1    |
| Has acceptance criteria?           | +1    |
| Pure functions involved?           | +1    |
| Exploratory/uncertain scope?       | -1    |
| Heavy UI without clear assertions? | -1    |
| Simple config/typo fix?            | -2    |

**TDD Score interpretation:**

- 3-5: Strongly recommend TDD
- 1-2: TDD optional, suggest hybrid
- 0 or below: Skip TDD, write tests after

### 3. Research Testing Patterns

If TDD recommended, research the codebase:

```bash
# Find similar tests
find src -name "*.test.ts" | xargs grep -l "{relevant-keyword}" | head -5

# Read testing docs (if available)
cat docs/testing/README.md 2>/dev/null || echo "No testing README found"
cat docs/testing/unit-testing.md 2>/dev/null || echo "No unit testing docs found"
```

Identify:

- Test file location patterns (colocated: `*.test.ts` next to source)
- Mocking approaches used
- Setup helpers and fixtures

### 4. Generate TDD Plan

If TDD recommended, produce this structure:

```markdown
# TDD Approach for {Ticket}

## Assessment

- TDD Score: {X}/5
- Recommendation: TDD / Hybrid / Write tests after

## Testing Strategy

### Unit Tests

- **Location:** `src/{path}/*.test.ts` (colocated)
- **Framework:** Vitest
- **Pattern:** {based on research}

### Test Cases to Write First

1. **Test: {description}**
   - File: `src/{path}/{feature}.test.ts`
   - Verifies: {what behavior}
   - Setup: {any mocking needed}

2. **Test: {description}**
   - File: `src/{path}/{feature}.test.ts`
   - Verifies: {what behavior}

### Mocking Strategy

- {What to mock and how}
- Reference: {path to similar test file}

### E2E Tests (if applicable)

- **Location:** `browser_tests/{feature}.spec.ts`
- **Scenarios:** {list}

## TDD Workflow

For each feature:

1. Write test in `{file}.test.ts`
2. Run: `pnpm test:unit -- {file}.test.ts`
3. Verify test fails (RED)
4. Implement minimum code
5. Verify test passes (GREEN)
6. Refactor if needed
7. Commit: tests + implementation together
```

### 5. Present Decision

```
TDD Assessment Score: {X}/5

Recommendation: {TDD / Hybrid / Write tests after}

Rationale: {why}

Options:
A) Accept - Use TDD approach
B) Skip TDD - Write tests after implementation
C) Hybrid - TDD for core logic, tests after for UI

Your choice:
```

### 6. Output

- Confirm chosen approach
- If TDD: Print the first test to write with full code skeleton
- Prompt to continue to implementation

## Testing Reference

Check the target repository's AGENTS.md or testing documentation for project-specific patterns.

### Common Test Structure

- **Unit tests:** Colocated `*.test.ts` files
- **Component tests:** `MyComponent.test.ts` next to component file
- **Store tests:** `src/stores/*.test.ts`
- **E2E tests:** `tests/**/*.spec.ts` or `e2e/**/*.spec.ts`

### Common Commands

```bash
pnpm test:unit                          # Run all unit tests
pnpm test:unit -- src/path/file.test.ts # Run specific test
pnpm test:unit -- --watch               # Watch mode
```

Check AGENTS.md or package.json for project-specific test commands.

### Testing Principles

- No change detector tests
- Behavioral coverage
- Don't mock what you don't own
- Don't just test mocks

## When TDD Doesn't Fit

For these cases, recommend writing tests after:

- Exploratory prototyping
- UI tweaks with unclear final state
- Simple config changes
- Highly integrated changes where test setup is complex

For bug fixes, always recommend writing a test that reproduces the bug first (this is TDD).

## What Stays Local

- TDD score calculation and recommendation
- Testing strategy and test case generation
- Test file creation and execution
