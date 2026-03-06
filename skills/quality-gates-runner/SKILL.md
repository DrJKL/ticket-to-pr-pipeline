---
name: quality-gates-runner
description: Run all quality gates (lint, format, typecheck, tests) via subagents. Use after implementation is complete.
---

# Quality Gates Runner

Run quality checks via subagents to keep main context clean.

## When to Use

- After implementation is complete
- Before creating a PR
- In target repository directory

## Prerequisites

1. In target repository directory (auto-checkout below if PR URL/number given)
2. Changes exist (unstaged or staged)
3. `gh` CLI authenticated (if using auto-checkout)

## Workflow

### 0. Checkout PR Branch (if given PR URL/number)

If not already in the target repo, check out the branch:

```bash
# Extract PR info
PR_NUMBER=<N>
REPO_NAME=$(gh pr view "$PR_NUMBER" --json repository --jq '.repository.name // empty' 2>/dev/null \
  || basename "$(gh repo view --json name -q .name)")
BRANCH=$(gh pr view "$PR_NUMBER" --json headRefName -q .headRefName)
```

**Try methods in order:**

```bash
# Method 1: Already on the branch
CURRENT=$(git branch --show-current 2>/dev/null)
if [ "$CURRENT" = "$BRANCH" ]; then
  echo "Already on $BRANCH"

# Method 2: Existing worktree
elif [ -d "${WORKTREE_BASE:-$HOME/worktrees}/$REPO_NAME/$BRANCH" ]; then
  cd "${WORKTREE_BASE:-$HOME/worktrees}/$REPO_NAME/$BRANCH"

# Method 3: Cross-repo task directory
elif ls -d "${CROSS_REPO_BASE:-$HOME/cross-repo-tasks}"/*/"$REPO_NAME" 2>/dev/null | head -1 | grep -q .; then
  cd "$(ls -d "${CROSS_REPO_BASE:-$HOME/cross-repo-tasks}"/*/"$REPO_NAME" 2>/dev/null | head -1)"

# Method 4: wt-continue (branch exists on remote)
else
  wt-continue "$REPO_NAME" "$BRANCH"
  cd "${WORKTREE_BASE:-$HOME/worktrees}/$REPO_NAME/$BRANCH"
fi
```

### 1. Verify Directory

Confirm in target repository and check for changes:

```bash
pwd  # Should be in target repository
git status --short  # Should show modified files
```

### 2. Dispatch Subagents in Parallel

Create tasks for each quality gate using the Task tool. Dispatch all in parallel:

**Task 1: Lint**

```
Run the lint command (e.g., `pnpm lint` or per AGENTS.md) in the target repository.
Report: PASS or FAIL with specific errors and file:line locations.
If FAIL, suggest specific fixes for each error.
```

**Task 2: Format**

```
Run the format check command (e.g., `pnpm format:check`) in the target repository.
Report: PASS or FAIL.
If FAIL, run the format fix command and report files changed.
```

**Task 3: Typecheck**

```
Run the typecheck command (e.g., `pnpm typecheck`) in the target repository.
Report: PASS or FAIL with specific type errors and locations.
For each error, suggest the fix.
```

**Task 4: Unused Code Check** (if available)

```
Run unused code detection (e.g., `pnpm knip`) if configured.
Report: PASS or FAIL with unused exports/dependencies found.
Suggest removals for each finding.
```

**Task 5: Unit Tests**

```
Run unit tests (e.g., `pnpm test:unit` or per AGENTS.md) in the target repository.
Report: PASS with test count, or FAIL with failing test names and errors.
For failures, include the assertion that failed.
```

**Task 6: Style Lint** (only if CSS changes exist)

```
Run style linting (e.g., `pnpm stylelint`) if configured.
Report: PASS or FAIL with issues found.
```

### 3. Collect and Report Results

Wait for all subagents, then compile report:

```markdown
# Quality Gates Report

## Summary

| Gate       | Status            | Issues  |
| ---------- | ----------------- | ------- |
| Lint       | ✅ PASS / ❌ FAIL | {count} |
| Format     | ✅ PASS / ❌ FAIL | {count} |
| Typecheck  | ✅ PASS / ❌ FAIL | {count} |
| Knip       | ✅ PASS / ❌ FAIL | {count} |
| Unit Tests | ✅ PASS / ❌ FAIL | {count} |
| Stylelint  | ✅ PASS / ❌ FAIL | {count} |

## Overall: {PASS / FAIL}

## Issues to Fix

### Lint Errors

{file:line - error message - suggested fix}

### Type Errors

{file:line - error message - suggested fix}

### Knip Findings

{unused export/dependency - removal suggestion}

### Test Failures

{test name - assertion that failed}
```

### 4. Handle Results

**All gates pass:**

- Prompt to continue to code review phase

**Any gates fail:**

- Present issues clearly
- Ask: "Fix these issues automatically?" (Y/N)
- If Y, proceed to auto-fix flow
- If N, user fixes manually

### 5. Auto-Fix Flow

For auto-fixable issues, run directly:

| Issue       | Auto-Fix Command |
| ----------- | ---------------- |
| Format      | `pnpm format`    |
| Lint (some) | `pnpm lint:fix`  |

For non-auto-fixable issues, dispatch fix subagents:

**Type Error Fix Subagent:**

```
Fix the following type error:
File: {file}
Line: {line}
Error: {error message}
Context: {surrounding code}
Apply the fix and verify with the typecheck command.
```

**Test Failure Investigation Subagent:**

```
Investigate failing test:
Test: {test name}
File: {test file}
Assertion: {failed assertion}
Determine root cause and fix. Re-run tests to verify.
```

### 6. Re-run Failing Gates

After fixes:

- Re-run only the gates that failed
- Loop until all pass or user stops

## Quality Gate Commands

| Command             | Purpose                     |
| ------------------- | --------------------------- |
| `pnpm lint`         | ESLint checks               |
| `pnpm lint:fix`     | Auto-fix ESLint issues      |
| `pnpm format:check` | oxfmt formatting check      |
| `pnpm format`       | Auto-fix formatting         |
| `pnpm typecheck`    | TypeScript type checking    |
| `pnpm knip`         | Unused exports/dependencies |
| `pnpm test:unit`    | Vitest unit tests           |
| `pnpm stylelint`    | CSS/style linting           |

## Key Principles

1. **Run in parallel**: All checks run simultaneously for speed
2. **Clean context**: Only summary returns to main agent
3. **Auto-fix safely**: Format issues fix automatically without asking
4. **Show before applying**: For complex fixes (type errors), show fix before applying
5. **Track passed gates**: Don't re-run gates that already passed

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

**Defaults (no setup required):**

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

**For write operations** (state transitions), set:

```bash
export PIPELINE_API_KEY="..."  # Get from GCP Secret Manager or ask admin
```

## API Integration

Fetch ticket context via the Pipeline API:

```typescript
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app',
  agentId: process.env.AGENT_ID,
})

// Verify ticket exists - fail loudly if ticket-intake wasn't run
const ticket = await client.getTicket(ticketId).catch(() => null)
if (!ticket) {
  console.error('❌ No pipeline ticket found. Run ticket-intake first to register this ticket.')
  // Stop here - ticket-intake must run before this skill
}

// Transition when gates pass
await client.transitionState(ticketId, 'REVIEW', 'All quality gates passed')
```

## What Stays Local

- Subagent dispatch and coordination
- Lint/format/typecheck/test execution
- Quality gates report generation
- Auto-fix flows and re-runs
