# Expanded State Machine

## Overview

This plan explores adding more granular states to the pipeline state machine to better track where tickets are and identify bottlenecks.

## Motivation

- **Better observability**: Know exactly where tickets are stalled
- **More accurate metrics**: Cycle time per phase, not just total
- **Skill alignment**: Each skill maps to a state transition
- **Debugging**: Easier to diagnose stuck tickets

## Current State Machine

```
States: INTAKE, RESEARCH, PLANNING, IMPLEMENTATION, PR_CREATED, DONE, BLOCKED, ABANDONED, FAILED

                    ┌─────────────────────────────────────────────────────────┐
                    ▼                                                         │
INTAKE ──► RESEARCH ──► PLANNING ──► IMPLEMENTATION ──► PR_CREATED ──► DONE  │
   │          │            │               │                │                 │
   └──────────┴────────────┴───────────────┴────────────────┴─────► BLOCKED ─┘
                                                                       │
                                                            ABANDONED / FAILED
```

### Current Transitions

| From           | Valid Transitions                                    |
| -------------- | ---------------------------------------------------- |
| INTAKE         | RESEARCH, BLOCKED, ABANDONED, FAILED                 |
| RESEARCH       | PLANNING, BLOCKED, ABANDONED, FAILED                 |
| PLANNING       | IMPLEMENTATION, RESEARCH, BLOCKED, ABANDONED, FAILED |
| IMPLEMENTATION | PR_CREATED, PLANNING, BLOCKED, ABANDONED, FAILED     |
| PR_CREATED     | DONE, IMPLEMENTATION, BLOCKED, ABANDONED, FAILED     |
| BLOCKED        | (any active state), ABANDONED, FAILED                |
| FAILED         | INTAKE                                               |
| DONE           | (terminal)                                           |
| ABANDONED      | (terminal)                                           |

## Proposed Expanded States

### Option A: Minimal Expansion (Recommended)

Add states for the most common bottlenecks:

```
INTAKE ──► RESEARCH ──► PLANNING ──► IMPLEMENTATION ──► QUALITY_GATES ──► CODE_REVIEW ──► PR_CREATED ──► DONE
```

| New State     | Description                    | Triggering Skill     |
| ------------- | ------------------------------ | -------------------- |
| QUALITY_GATES | Running lint, typecheck, tests | quality-gates-runner |
| CODE_REVIEW   | Awaiting human/AI review       | review-orchestrator  |

### Option B: Full Expansion

Add states for every significant phase:

```
INTAKE ──► RESEARCH ──► PLANNING ──► IMPLEMENTING ──► QUALITY_GATES ──► CODE_REVIEW ──► FINAL_QA ──► PR_CREATING ──► CI_RUNNING ──► CI_PASSED ──► AWAITING_MERGE ──► DONE
```

| New State      | Description                    | Triggering Skill        |
| -------------- | ------------------------------ | ----------------------- |
| IMPLEMENTING   | Actively writing code          | (during implementation) |
| QUALITY_GATES  | Running automated checks       | quality-gates-runner    |
| CODE_REVIEW    | Awaiting review feedback       | review-orchestrator     |
| FINAL_QA       | Manual QA in progress          | final-qa-launcher       |
| PR_CREATING    | Creating the PR                | pr-creator              |
| CI_RUNNING     | CI pipeline running            | ci-checker              |
| CI_PASSED      | CI passed, awaiting review     | ci-checker              |
| AWAITING_MERGE | PR approved, waiting for merge | pr-merge-watcher        |

## Skill-to-State Mapping

### Current Mapping

| Skill                 | Enters State   | Exits To       |
| --------------------- | -------------- | -------------- |
| ticket-intake         | INTAKE         | RESEARCH       |
| research-orchestrator | RESEARCH       | PLANNING       |
| plan-generator        | PLANNING       | IMPLEMENTATION |
| quality-gates-runner  | IMPLEMENTATION | IMPLEMENTATION |
| review-orchestrator   | IMPLEMENTATION | IMPLEMENTATION |
| final-qa-launcher     | IMPLEMENTATION | IMPLEMENTATION |
| pr-creator            | IMPLEMENTATION | PR_CREATED     |
| ci-checker            | PR_CREATED     | PR_CREATED     |
| pr-merge-watcher      | PR_CREATED     | DONE           |

### Proposed Mapping (Option A)

| Skill                 | Enters State   | Exits To                       |
| --------------------- | -------------- | ------------------------------ |
| ticket-intake         | INTAKE         | RESEARCH                       |
| research-orchestrator | RESEARCH       | PLANNING                       |
| plan-generator        | PLANNING       | IMPLEMENTATION                 |
| quality-gates-runner  | IMPLEMENTATION | QUALITY_GATES                  |
| review-orchestrator   | QUALITY_GATES  | CODE_REVIEW                    |
| final-qa-launcher     | CODE_REVIEW    | IMPLEMENTATION (or PR_CREATED) |
| pr-creator            | CODE_REVIEW    | PR_CREATED                     |
| ci-checker            | PR_CREATED     | PR_CREATED                     |
| pr-merge-watcher      | PR_CREATED     | DONE                           |

## Implementation Tasks

### Phase 1: Database Migration

**File:** `db/migrations/20260204000001_expand_state_machine.sql`

```sql
-- migrate:up

-- Update the transition function with new states
CREATE OR REPLACE FUNCTION transition_state(...)
-- Add QUALITY_GATES and CODE_REVIEW to valid transitions
-- IMPLEMENTATION → QUALITY_GATES, BLOCKED, ...
-- QUALITY_GATES → CODE_REVIEW, IMPLEMENTATION, BLOCKED, ...
-- CODE_REVIEW → PR_CREATED, QUALITY_GATES, BLOCKED, ...

-- migrate:down
-- Revert to original transition function
-- Migrate existing QUALITY_GATES/CODE_REVIEW → IMPLEMENTATION
```

**Tasks:**

1. [ ] Create migration file with new state transitions
2. [ ] Add down migration to collapse new states back
3. [ ] Test migration locally
4. [ ] Apply to production

### Phase 2: API Gateway Updates

**File:** `apps/api-gateway/openapi.yaml`

```yaml
components:
  schemas:
    TicketState:
      enum:
        - INTAKE
        - RESEARCH
        - PLANNING
        - IMPLEMENTATION
        - QUALITY_GATES # New
        - CODE_REVIEW # New
        - PR_CREATED
        - DONE
        - BLOCKED
        - ABANDONED
        - FAILED
```

**Tasks:**

1. [ ] Update OpenAPI spec with new states
2. [ ] Regenerate TypeScript types
3. [ ] Update any state validation

### Phase 3: Client Library Updates

**File:** `packages/pipeline-client/src/types.ts`

```typescript
export type TicketState =
  | 'INTAKE'
  | 'RESEARCH'
  | 'PLANNING'
  | 'IMPLEMENTATION'
  | 'QUALITY_GATES' // New
  | 'CODE_REVIEW' // New
  | 'PR_CREATED'
  | 'DONE'
  | 'BLOCKED'
  | 'ABANDONED'
  | 'FAILED'
```

**Tasks:**

1. [ ] Update type definitions
2. [ ] Bump package version
3. [ ] Update any state-related utilities

### Phase 4: Skill Updates

Update skills to use new state transitions:

| Skill                | Change Required                                                  |
| -------------------- | ---------------------------------------------------------------- |
| quality-gates-runner | Transition to `QUALITY_GATES` on start, `CODE_REVIEW` on success |
| review-orchestrator  | Transition to `CODE_REVIEW` on start                             |
| final-qa-launcher    | Transition from `CODE_REVIEW`                                    |
| pr-creator           | Transition from `CODE_REVIEW` to `PR_CREATED`                    |

**Tasks:**

1. [ ] Update quality-gates-runner SKILL.md
2. [ ] Update review-orchestrator SKILL.md
3. [ ] Update final-qa-launcher SKILL.md
4. [ ] Update pr-creator SKILL.md

### Phase 5: Dashboard & Metrics

**Tasks:**

1. [ ] Update pipeline-tracker skill with new state icons
2. [ ] Update metrics-dashboard skill with new state groupings
3. [ ] Add new states to any visualization

## Migration Strategy

### Backward Compatibility

1. **New code handles old states** — Skills can transition from IMPLEMENTATION directly to PR_CREATED
2. **Old code unaffected** — Existing tickets in IMPLEMENTATION stay there
3. **Gradual adoption** — Skills can opt-in to new states one at a time

### Data Migration

Existing tickets don't need migration:

- IMPLEMENTATION stays as IMPLEMENTATION
- New states only used for new transitions

## Metrics Improvements

With expanded states, we can track:

| Metric                    | Before     | After               |
| ------------------------- | ---------- | ------------------- |
| Time in implementation    | One number | Split by phase      |
| Bottleneck identification | Manual     | Automatic per state |
| Code review wait time     | Unknown    | Explicit            |
| QA duration               | Unknown    | Explicit            |

## Rollout Plan

| Phase | Duration | Activities                       |
| ----- | -------- | -------------------------------- |
| 1     | Week 1   | Database migration, API updates  |
| 2     | Week 2   | Client library, 2 skills updated |
| 3     | Week 3   | Remaining skills, dashboard      |
| 4     | Week 4   | Monitoring, documentation        |

## Decision Required

**Recommend Option A (Minimal)** because:

- Smaller change, less risk
- Addresses main pain point (implementation is too broad)
- Can expand further later if needed

Proceed with Option A? Or prefer Option B (full expansion)?

## Related Documents

- [State Machine Function](../db/migrations/20260201000007_create_functions.sql)
- [Skill Migration Checklist](./skill-migration-checklist.md)
