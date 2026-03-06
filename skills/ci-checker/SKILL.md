---
name: ci-checker
description: 'Checks GitHub CI status and guides fixing failures. Use when asked to check CI, verify PR checks, or diagnose CI failures after PR creation.'
---

# CI Checker

Checks GitHub CI status for PRs and guides fixing any failures.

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

- PR must exist (URL or number)
- `gh` CLI authenticated
- On the PR branch (auto-checkout below if not)

## Workflow

### 0. Checkout PR Branch (MANDATORY)

**IMPORTANT: Do NOT use `gh api repos/.../contents` or any other remote API to read file contents. Always work from a local checkout. It is faster for multiple file reads, enables grep and broad context checks, and produces more reliable verification.**

You MUST have a local working copy of the PR branch before proceeding to any later step. Check it out:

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

**Safety checks before syncing:**

```bash
# Abort if uncommitted changes
if [ -n "$(git status --porcelain)" ]; then
  echo "❌ ABORT: Uncommitted changes detected. Stash or commit first."
  git status --short
  exit 1
fi

# Sync with remote
git fetch origin
```

### 1. Get Ticket and PR Info

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app',
  agentId: process.env.AGENT_ID!,
})

const ticket = await client.getTicket(ticketId).catch(() => null)
if (!ticket) {
  console.error('❌ No pipeline ticket found. Run ticket-intake first to register this ticket.')
  // Stop here - ticket-intake must run before this skill
}
const prNumber = ticket.prNumber
const prUrl = ticket.prUrl
```

If no PR number on ticket, ask: "PR number? (or paste URL)"

### 2. Check CI Status

```bash
gh pr checks {pr-number}
```

Parse each check for status:

- ✅ pass
- ❌ fail
- 🔄 pending

### 3. Report Status

Present as table:

```markdown
# CI Status for PR #{number}

| Check     | Status     | Duration |
| --------- | ---------- | -------- |
| lint      | ✅ pass    | 2m       |
| typecheck | ✅ pass    | 3m       |
| test-unit | ❌ fail    | 5m       |
| test-e2e  | 🔄 pending | -        |
| build     | ✅ pass    | 4m       |

## Overall: {Passing / Failing / Pending}
```

### 4. Handle Pending

If checks still running:

```
CI checks still running. Estimated time: {X} minutes.

Options:
A) Wait and check again in 5 minutes
B) Check specific workflow status
C) Continue anyway (not recommended)
```

### 5. Handle Failures

For each failing check, get details:

```bash
# Get JSON with run IDs
gh pr checks {pr-number} --json name,status,conclusion,detailsUrl

# Get logs for failing run
gh run view {run-id} --log-failed
```

Present failure summary:

```markdown
## Failed: {check-name}

### Error Summary

{extracted error message}

### Failed Tests

- `src/components/Foo.test.ts` - "expected true, got false"

### Suggested Fix

{analysis based on error type}
```

### 6. Guide Fixes

```
Found {X} failing checks.

Options:
A) Investigate and fix locally
B) Re-run failed checks (if flaky)
C) View full logs for {check}
D) Ignore and proceed (not recommended)

Choice:
```

**Option A - Fix locally:**

- Provide commands to reproduce locally
- Dispatch subagent to investigate
- After fix, commit and push
- Re-check CI

**Option B - Re-run:**

```bash
gh run rerun {run-id} --failed
```

Wait and check again.

**Option C - View logs:**

```bash
gh run view {run-id} --log
```

Present relevant sections.

### 7. Handle All Passing

```
✅ All CI checks passing!

PR is ready for review.

Options:
A) Transition ticket to Done via API
B) Request specific reviewers
C) Done for now
```

**If transitioning to Done (Option A):**

```typescript
await client.transitionState(ticketId, 'DONE', 'ci-passed-and-merged')
```

### 8. Update State via API

After CI passes and PR is merged, transition state:

```typescript
await client.transitionState(ticketId, 'DONE', 'ci-passed-and-merged')
```

## Common Issues & Solutions

### E2E Test Flakes

- **Cause:** Timing issues, async operations
- **Solution:** Re-run with `gh run rerun --failed`
- **If persists:** Fix the flaky test

### Lint Differences

- **Cause:** Different eslint/prettier versions
- **Solution:** Run `pnpm install` and `pnpm lint:fix` locally

### Type Errors in CI Only

- **Cause:** Stricter tsconfig or different TS version
- **Solution:** Run exact same typecheck command as CI

### Build Failures

- **Cause:** Missing files, import errors
- **Solution:** Run `pnpm build` locally to reproduce

## Key Commands

```bash
# List all checks
gh pr checks {pr-number}

# Get check details as JSON
gh pr checks {pr-number} --json name,status,conclusion,detailsUrl

# View run details
gh run view {run-id}

# View failed logs only
gh run view {run-id} --log-failed

# View full logs
gh run view {run-id} --log

# Re-run failed jobs
gh run rerun {run-id} --failed

# Re-run entire workflow
gh run rerun {run-id}
```

## Notes

- E2E tests can take 10-20 minutes - don't poll too frequently
- One re-run for flaky tests is acceptable
- If same test fails twice, it's a real issue
- Some checks are required for merge, some optional
- Never force merge with failing required checks
- CI status is checked via `gh` CLI—the API is used for ticket metadata and state transitions
