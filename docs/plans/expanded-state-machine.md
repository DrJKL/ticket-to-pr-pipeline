# Expanded State Machine

## Status: Research Required

This is a design exploration, not an immediate implementation task. Before making changes, comprehensive research is needed to understand the full impact.

> **First step:** Use skill: research-orchestrator to analyze current state usage patterns, skill transition frequencies, and where tickets commonly stall.

## Overview

This document explores adding more granular states to the pipeline state machine. The goal is to better track where tickets are and identify bottlenecks.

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

| From | Valid Transitions |
|------|-------------------|
| INTAKE | RESEARCH, BLOCKED, ABANDONED, FAILED |
| RESEARCH | PLANNING, BLOCKED, ABANDONED, FAILED |
| PLANNING | IMPLEMENTATION, RESEARCH, BLOCKED, ABANDONED, FAILED |
| IMPLEMENTATION | PR_CREATED, PLANNING, BLOCKED, ABANDONED, FAILED |
| PR_CREATED | DONE, IMPLEMENTATION, BLOCKED, ABANDONED, FAILED |
| BLOCKED | (any active state), ABANDONED, FAILED |
| FAILED | INTAKE |
| DONE | (terminal) |
| ABANDONED | (terminal) |

---

## Research Questions

Before deciding on an approach, answer these:

1. **Where do tickets stall most?** Query `state_history` for time spent in each state
2. **Which skills are most frequently used?** Understand actual workflow patterns
3. **Do all tickets follow the same path?** Or are there common shortcuts/variations
4. **What metrics do we actually need?** Don't add states just for the sake of it
5. **How will expanded states affect existing skills?** Breaking change assessment

---

## Possible Options

### Option A: No Change

Keep the current state machine. It's simple and working.

**Pros:**
- No migration needed
- No skill updates
- Already understood by team

**Cons:**
- Limited visibility into IMPLEMENTATION phase
- Can't measure code review wait time separately

### Option B: Minimal Expansion

Add 2 states for the most common bottlenecks:

```
INTAKE → RESEARCH → PLANNING → IMPLEMENTATION → QUALITY_GATES → CODE_REVIEW → PR_CREATED → DONE
```

| New State | Description | Triggering Skill |
|-----------|-------------|------------------|
| QUALITY_GATES | Running lint, typecheck, tests | quality-gates-runner |
| CODE_REVIEW | Awaiting human/AI review | review-orchestrator |

**Pros:**
- Small change, manageable risk
- Addresses main blind spot (what happens during implementation)
- Backward compatible

**Cons:**
- Still doesn't capture CI status separately
- Partial solution

### Option C: Full Expansion

Add states for every significant phase:

```
INTAKE → RESEARCH → PLANNING → IMPLEMENTING → QUALITY_GATES → CODE_REVIEW → FINAL_QA → PR_CREATED → CI_RUNNING → CI_PASSED → AWAITING_MERGE → DONE
```

| New State | Description | Triggering Skill |
|-----------|-------------|------------------|
| IMPLEMENTING | Actively writing code | (during implementation) |
| QUALITY_GATES | Running automated checks | quality-gates-runner |
| CODE_REVIEW | Awaiting review feedback | review-orchestrator |
| FINAL_QA | Manual QA in progress | final-qa-launcher |
| CI_RUNNING | CI pipeline running | ci-checker |
| CI_PASSED | CI passed, awaiting review | ci-checker |
| AWAITING_MERGE | PR approved, waiting for merge | pr-merge-watcher |

**Pros:**
- Maximum visibility
- Every skill has a clear state
- Rich metrics possible

**Cons:**
- Large migration
- All skills need updates
- May be overkill for current needs

### Option D: Metadata Instead of States

Keep current states but add `substatus` or `phase` metadata field:

```typescript
{
  state: "IMPLEMENTATION",
  metadata: {
    phase: "quality-gates",
    phase_started_at: "2026-02-03T..."
  }
}
```

**Pros:**
- No state machine changes
- Flexible, can add phases without migrations
- Non-breaking

**Cons:**
- Less enforcement (phases not validated)
- Harder to query across tickets
- Two sources of truth

---

## Skill-to-State Mapping (Current)

| Skill | Enters State | Exits To |
|-------|--------------|----------|
| ticket-intake | INTAKE | RESEARCH |
| research-orchestrator | RESEARCH | PLANNING |
| plan-generator | PLANNING | IMPLEMENTATION |
| quality-gates-runner | IMPLEMENTATION | IMPLEMENTATION |
| review-orchestrator | IMPLEMENTATION | IMPLEMENTATION |
| final-qa-launcher | IMPLEMENTATION | IMPLEMENTATION |
| pr-creator | IMPLEMENTATION | PR_CREATED |
| ci-checker | PR_CREATED | PR_CREATED |
| pr-merge-watcher | PR_CREATED | DONE |

Note: Several skills don't change state (quality-gates, review, final-qa). These are candidates for new states if we expand.

---

## Next Steps

1. **Run research** — Use skill: research-orchestrator to gather data on:
   - State transition frequency from `state_history` table
   - Average time in each state
   - Where tickets get stuck
   
2. **Review findings** — Present data before making a decision

3. **Choose option** — Based on evidence, not assumptions

4. **If expanding** — Create detailed implementation plan with:
   - Database migration
   - API updates
   - Skill updates
   - Rollout phases

---

## Related Documents

- [State Machine Function](../../db/migrations/20260201000007_create_functions.sql)
- [Skill Migration Checklist](../skill-migration-checklist.md)
