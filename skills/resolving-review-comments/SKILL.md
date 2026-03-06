---
name: resolving-review-comments
description: 'Resolves GitHub PR review threads after commits address feedback. Fetches recent commits, checks code against unresolved threads, resolves via GraphQL, replies when needed. Use when asked to resolve comments, check review threads, or address PR feedback.'
---

# Resolving Review Comments

After the PR author pushes commits addressing review feedback, this skill fetches recent changes, compares them against unresolved review threads, and programmatically resolves threads whose feedback has been implemented in code. For threads with author replies, it evaluates the argument and responds appropriately.

## When to Use

- User says "resolve comments", "resolve review threads", "check and resolve"
- User says "check recent commits and resolve what's been fixed"
- After pushing fixes for review feedback
- When asked to re-review and resolve addressed comments

## Prerequisites

- GitHub CLI authenticated: `gh auth status`
- In a repo with an open PR on the current branch (auto-checkout below if not)
- You are the reviewer (reviewers resolve their own comments per team guidelines)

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

# Abort if unpushed commits
if [ -n "$(git log origin/$BRANCH..$BRANCH --oneline 2>/dev/null)" ]; then
  echo "❌ ABORT: Unpushed local commits. Push first: git push origin $BRANCH"
  exit 1
fi

# Sync with remote
git fetch origin
git reset --hard "origin/$BRANCH"
```

### 1. Identify the PR

```bash
# Get PR number for current branch
PR_NUMBER=$(gh pr view --json number -q .number)
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner)
OWNER=$(echo "$REPO" | cut -d'/' -f1)
REPO_NAME=$(echo "$REPO" | cut -d'/' -f2)
```

### 2. Fetch and Check Recent Commits

```bash
git fetch origin

# Show recent commits on the PR branch
gh pr view "$PR_NUMBER" --json commits --jq '.commits[-5:].[] | "\(.oid[:7]) \(.messageHeadline)"'

# Get the diff of recent changes to understand what was fixed
git diff HEAD~3..HEAD  # adjust range based on context
```

### 3. Fetch All Unresolved Review Threads

Use the GitHub GraphQL API to get all review threads with their comments:

```bash
gh api graphql -f query='
query($owner: String!, $repo: String!, $pr: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100) {
        nodes {
          id
          isResolved
          isOutdated
          path
          line
          startLine
          comments(first: 20) {
            nodes {
              id
              body
              author {
                login
              }
              createdAt
            }
          }
        }
      }
    }
  }
}' -f owner="$OWNER" -f repo="$REPO_NAME" -F pr="$PR_NUMBER"
```

Filter to only unresolved threads from the JSON output.

### 4. Evaluate Each Unresolved Thread

For each unresolved thread, do the following:

1. **Read the original review comment** to understand what was requested
2. **Check the file and line** in the current code to see if the feedback was addressed
3. **Check if the author replied** to the thread
4. **Categorize** the thread into one of these buckets:

| Situation                                           | Action                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Fix is implemented in code, no reply from author    | Resolve silently (no comment needed)                                                    |
| Fix is implemented in code, author replied          | Reply briefly acknowledging + Resolve                                                   |
| Author replied with valid pushback                  | Reply agreeing with concise friendly message + Resolve                                  |
| Author replied with invalid pushback                | Reply gently explaining why the original feedback stands. Do NOT resolve.               |
| Feedback is a nit/non-blocking, author acknowledged | Tag @coderabbitai for followup issue + Resolve (nits can be resolved once acknowledged) |
| Not yet addressed, no reply                         | Leave unresolved - report to user                                                       |
| Should be a followup issue                          | Tag @coderabbitai + Resolve (see below)                                                 |

### 5. Resolve a Thread

Use the `resolveReviewThread` GraphQL mutation. The input requires the thread's node ID (the `id` field from step 3):

```bash
gh api graphql -f query='
mutation($threadId: ID!) {
  resolveReviewThread(input: {threadId: $threadId}) {
    thread {
      isResolved
    }
  }
}' -f threadId="THREAD_NODE_ID"
```

### 6. Reply to a Thread Before Resolving (When Needed)

If you need to reply before resolving, use `addPullRequestReviewThreadReply`:

```bash
gh api graphql -f query='
mutation($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: $threadId, body: $body}) {
    comment {
      id
    }
  }
}' -f threadId="THREAD_NODE_ID" -f body="Your reply message"
```

Then resolve with the mutation from step 5.

### 7. Tag CodeRabbit for Followup Issues

For non-blocking items that should be tracked as followup work, reply with:

```
@coderabbitai Make an Issue to do this in a followup PR on a future date
```

Then resolve the thread. This creates a tracking issue so the feedback isn't lost.

### 8. Report Results

After processing all threads, present a summary:

```
## Resolved Threads

✅ src/components/Foo.vue:42 - Fixed null check as requested
✅ src/utils/parser.ts:128 - Agreed with author's pushback on delimiter handling
✅ src/stores/userStore.ts:55 - Tagged @coderabbitai for followup issue

## Still Unresolved

❌ src/api/client.ts:92 - Error handling not yet addressed
❌ src/hooks/useAuth.ts:31 - Author disagreed, needs your decision

## Mergeability Assessment

[State whether the PR is mergeable based on remaining unresolved threads.
If all remaining items are nits or non-blocking, say so. If there are
blocking issues, list them.]
```

## Reply Style Guide

When replying to threads, use conventional comments format and write like a helpful colleague - concise and human.

**Good replies:**

- "fixed in abc1234"
- "good point, updated to handle that edge case"
- "fair enough, the delimiter is controlled so this is safe as-is"
- "yeah makes sense, though I think the current approach is fine since X - happy to revisit if it becomes an issue"
- "note: left this as-is since the format is controlled, but worth keeping in mind if that changes"
- "suggestion (non-blocking): moved this to a helper, but the naming could still be better\n\n@coderabbitai Make an Issue to do this in a followup PR on a future date"

**Bad replies:**

- "Thank you for your thorough review. I have carefully considered your feedback and..." (too formal)
- "I have addressed this issue in the latest commit." (robotic)
- "LGTM, resolving." (reviewer shouldn't say LGTM on their own comment)
- "**Fixed** -- updated the implementation." (bold formatting, emdashes)

## Conventional Comments Reference

When replying to threads, use these labels where appropriate. This keeps communication consistent with the reviewing-external-prs skill and team conventions.

**Format:** `<label> [decorations]: <subject>`

| Label         | When to Use                           | Blocking? |
| ------------- | ------------------------------------- | --------- |
| `nit:`        | Trivial preference, author chooses    | Never     |
| `suggestion:` | Proposes improvement, explain why     | Varies    |
| `issue:`      | Specific problem found                | Usually   |
| `question:`   | Potential concern, need clarification | No        |
| `todo:`       | Small necessary change                | Yes       |
| `note:`       | Informational, highlight for reader   | Never     |

Decorations (in parentheses after label):

- `(non-blocking)` - should not prevent merge
- `(blocking)` - must be resolved before merge
- `(if-minor)` - resolve only if the fix is trivial
- `(security)` - security-related concern
- `(test)` - test coverage concern

No prefix on a comment means it is a required change.

## Team PR Review Guidelines

1. Reviewers resolve their own comments. Authors should not resolve reviewer comments (except bot comments and acknowledged nits).
2. Assignee signals whose turn it is. After resolving, reassign to author if waiting on them.
3. Follow-up work gets a tracking issue via `@coderabbitai`.
4. No prefix = required change. A comment without a conventional label is treated as blocking.
5. Never use bold, italics, or markdown formatting in labels - write plaintext conventional comments.
6. Never use emdashes - use regular dashes or commas.
7. Never sound robotic - write like a helpful colleague.

## Who Can Resolve What

You may resolve threads authored by:

- **Your own comments** (current `gh api user -q .login`, or `christian-byrne` if not set)
- **Bot and AI reviewers**: coderabbitai, github-actions, comfy-pr-bot, dependabot, and any account where `is_bot` is true

You must NOT resolve threads authored by other human reviewers. Those are their responsibility to resolve per team guidelines.

When filtering threads, check the `author.login` of the first comment in each thread against this list.

## Rules

1. Only resolve your own and bot/AI review threads - never resolve another human reviewer's threads
2. Verify before resolving - actually check the code, don't trust commit messages alone
3. Never resolve unaddressed blocking feedback - if the fix isn't in the code, don't resolve
4. Be concise in replies - one line is usually enough
5. Be gentle when disagreeing - "I think X might still be worth considering because Y" not "You're wrong"
6. Resolve acknowledged nits - once the author acknowledges a nit, resolve it even if they chose not to change it
7. Use @coderabbitai for followups - don't leave non-blocking items hanging, create tracking issues
8. Report what you can't resolve - always tell the user what threads remain open and why

## Batch Processing Script

For efficiency, you can process multiple threads in a single script. Fetch all threads, evaluate them, then execute all mutations:

```bash
# Example: resolve multiple threads at once
for THREAD_ID in $RESOLVED_THREAD_IDS; do
  gh api graphql -f query='
  mutation($threadId: ID!) {
    resolveReviewThread(input: {threadId: $threadId}) {
      thread { isResolved }
    }
  }' -f threadId="$THREAD_ID"
done
```

## Common Gotchas

- Thread IDs are GraphQL node IDs (base64 encoded), not numeric IDs
- The `line` field on a thread may be `null` if the file was deleted or the diff is outdated
- `isOutdated` threads have had their code changed since the comment - still check if the feedback was addressed
- You need write access to the repo to resolve threads
- Resolving a thread is idempotent - resolving an already-resolved thread is a no-op
