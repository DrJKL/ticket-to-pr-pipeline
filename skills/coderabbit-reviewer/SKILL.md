---
name: coderabbit-reviewer
description: Integrates CodeRabbit for automated PR code review. Use after PR creation to get AI-powered review feedback before human review.
---

# CodeRabbit Reviewer

Processes CodeRabbit automated review feedback and helps address issues. Assumes CodeRabbit is already installed on the repository.

## Prerequisites

- PR created and pushed to GitHub
- CodeRabbit installed on the target repository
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

### 1. Verify PR Exists

```bash
PR_NUMBER=$(gh pr view --json number -q '.number')
echo "PR #$PR_NUMBER"
```

### 2. Wait for CodeRabbit Review

CodeRabbit reviews automatically on PR creation. Check for review comment:

```bash
# Check for CodeRabbit review comment
gh pr view $PR_NUMBER --json comments --jq '.comments[] | select(.author.login == "coderabbitai")'
```

Typical wait time: 2-5 minutes for small PRs.

To manually trigger a re-review:

```bash
gh pr comment $PR_NUMBER --body "@coderabbitai review"
```

### 3. Parse Review Feedback

Extract actionable items from CodeRabbit's review:

```markdown
## CodeRabbit Review Summary

### Critical Issues

- [ ] {file:line} - {issue description}

### Suggestions

- [ ] {file:line} - {suggestion}

### Nitpicks

- [ ] {file:line} - {minor improvement}
```

### 4. Categorize by Severity

| Category   | Action Required       | Auto-fixable |
| ---------- | --------------------- | ------------ |
| Critical   | Must fix before merge | Sometimes    |
| Suggestion | Should consider       | Often        |
| Nitpick    | Nice to have          | Usually      |

### 5. Present to User

```
CodeRabbit Review Complete

## Summary
- Critical: 2 issues
- Suggestions: 5 items
- Nitpicks: 3 items

## Critical Issues (must fix)
1. src/components/Feature.vue:45 - Potential null reference
2. src/stores/data.ts:23 - Missing error handling

Options:
1. Auto-fix critical issues
2. Show all feedback details
3. Dismiss and proceed to human review

Your choice:
```

### 6. Fix Issues

For fixable issues, apply changes directly or dispatch subagents:

```
Fix CodeRabbit critical issue:

File: {file}
Line: {line}
Issue: {description}
Suggestion: {CodeRabbit's suggestion}

Apply fix and verify with `pnpm typecheck`.
```

### 7. Request Re-Review

After fixes:

```bash
git add -A
git commit -m "fix: address CodeRabbit review feedback"
git push

# Request re-review
gh pr comment $PR_NUMBER --body "@coderabbitai review"
```

## CodeRabbit Commands

Trigger via PR comments:

| Command                 | Purpose               |
| ----------------------- | --------------------- |
| `@coderabbitai review`  | Full review           |
| `@coderabbitai summary` | Generate PR summary   |
| `@coderabbitai resolve` | Mark threads resolved |

## Integration with Pipeline

**Before:** pr-creator (PR exists)
**After:** review-orchestrator (human review)

Recommended flow:

1. PR created → CodeRabbit auto-reviews
2. Fix critical issues
3. Human review with CodeRabbit context
4. Merge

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
// Use ticket.prNumber if available
```

### What Stays Local

- CodeRabbit review parsing and categorization
- Fix dispatching and application
- PR comment interactions via `gh` CLI
