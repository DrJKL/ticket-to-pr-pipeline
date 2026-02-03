---
name: coderabbit-intake
description: "Fast-track CodeRabbit issues to PRs. Finds newest unclaimed coderabbit issue, assesses complexity, claims it, and outputs implementation context. Use when asked to do coderabbit issues, pick up a coderabbit ticket, or work on coderabbit-created issues."
---

# CodeRabbit Intake

Minimal pipeline for CodeRabbit-created GitHub issues. These issues are already well-structured with clear context, file locations, and actionable tasks — no heavy research needed.

**Note:** This skill can be invoked from any directory. Once an issue is identified, it creates a git worktree for the target repo and changes to that directory for implementation.

## When to Use

- User says "do coderabbit issues", "pick up a coderabbit ticket", "work on coderabbit issues"
- During issue-triage when `author.login === "app/coderabbitai"`
- Direct invocation with a coderabbit issue URL

## Prerequisites

- `gh` CLI installed and authenticated
- `git-worktree-utils` installed and sourced (provides `wt-new`, `wt-cd` commands)
- Target repository already cloned via `wt-clone` in `$WORKTREE_BASE`

## Configuration

```bash
# Target repository (checked in order):
# 1. $CR_TARGET_REPO env var (e.g., "Comfy-Org/ComfyUI_frontend")
# 2. Git remote origin if in a repo
# 3. Prompt user

# Worktree base directory (from git-worktree-utils):
# $WORKTREE_BASE (defaults to ~/worktrees)
```

## Workflow

### Step 1: Determine Target Repository

```bash
# Check env var first
if [ -n "$CR_TARGET_REPO" ]; then
  REPO="$CR_TARGET_REPO"
# Try git remote (only if we're in a git repo)
elif git remote get-url origin 2>/dev/null; then
  REPO=$(git remote get-url origin | sed 's/.*github.com[:/]\(.*\)\.git/\1/' | sed 's/.*github.com[:/]\(.*\)/\1/')
else
  # Prompt user for repo in format "owner/repo"
fi

# Extract repo name (last part after /)
REPO_NAME=$(echo "$REPO" | cut -d'/' -f2)
```

### Step 2: Find Newest Unclaimed Issue

```bash
# Find newest open coderabbit issue without "in progress" label
# Note: --author flag doesn't work reliably for bot accounts, so filter with jq
gh issue list --repo "$REPO" \
  --state open \
  --json number,title,url,labels,createdAt,author \
  --limit 30 | jq '[.[] | select(.author.login == "app/coderabbitai") | select(.labels | map(.name) | index("in progress") | not)] | sort_by(.createdAt) | reverse | .[0]'
```

If no issues found:
```
✅ No unclaimed CodeRabbit issues in $REPO.
```

### Step 3: Fetch Issue Details

```bash
gh issue view $NUMBER --repo "$REPO" --json title,body,labels,url,createdAt
```

### Step 4: Assess Complexity

Parse the issue body and determine complexity:

**Complex indicators** (suggest full pipeline):
- 5+ files mentioned across different directories
- Keywords: "centralize", "audit", "throughout codebase", "refactor all", "create new system", "implement store", "add rollback"
- Vague scope without specific file references
- Multiple acceptance criteria
- New architecture/patterns required

**Simple indicators** (terminal branch OK):
- 1-3 specific files listed
- Keywords: "fix type", "rename", "update", "align with", "follow pattern", "localize", "replace"
- Clear single transformation (e.g., "replace X with Y")
- Single PR/comment reference with clear instruction

Score: Count complex vs simple signals.

### Step 5: Present Choice

```markdown
## CodeRabbit Issue Found

**Issue:** #$NUMBER - $TITLE
**Created:** $DATE
**URL:** $URL

### Complexity Assessment

$ASSESSMENT_REASONING

---

**Choose approach:**

**(a) Full Pipeline** — Use `ticket-intake` for research, planning, and structured implementation
    → Load: `ticket-intake` with issue URL

**(b) Terminal Branch** — Implement directly, quality-checks, PR
    → Continue below
```

Wait for user input.

### Step 6: Claim Issue (Terminal Branch)

If user chooses (b):

```bash
# Get current GitHub username
USERNAME=$(gh api user --jq '.login')

# Add "in progress" label
gh issue edit $NUMBER --repo "$REPO" --add-label "in progress"

# Assign to self
gh issue edit $NUMBER --repo "$REPO" --add-assignee "$USERNAME"
```

### Step 6.5: Create Worktree and Change Directory

After claiming, create a worktree for the issue using git-worktree-utils:

```bash
# Generate a descriptive branch name from the issue
# Format: issue-{number}-{slug} where slug is derived from title
# Example: "Fix type annotation in utils" → issue-42-fix-type-annotation-in-utils
SLUG=$(echo "$TITLE" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g' | sed 's/--*/-/g' | sed 's/^-//' | sed 's/-$//' | cut -c1-40)
BRANCH_NAME="issue-${NUMBER}-${SLUG}"

# Verify repo exists in WORKTREE_BASE
WORKTREE_BASE="${WORKTREE_BASE:-$HOME/worktrees}"
if [ ! -d "$WORKTREE_BASE/$REPO_NAME/.bare" ]; then
  echo "⚠️  Repository not found in worktree base."
  echo "   Clone it first with: wt-clone git@github.com:$REPO.git $REPO_NAME"
  # Offer to clone
fi

# Create the worktree for this issue
wt-new "$REPO_NAME" "$BRANCH_NAME"

# Change to the new worktree directory
cd "$WORKTREE_BASE/$REPO_NAME/$BRANCH_NAME"
# Or use: wt-cd "$REPO_NAME" "$BRANCH_NAME"
```

**Output after worktree creation:**

```
✓ Created worktree: ~/worktrees/$REPO_NAME/$BRANCH_NAME
✓ Now working in: ~/worktrees/$REPO_NAME/$BRANCH_NAME
```

### Step 7: Output Implementation Context

Parse and structure the issue body:

```markdown
## Implementation Context

**Issue:** #$NUMBER - $TITLE
**Claimed by:** @$USERNAME
**Status:** in progress
**Worktree:** ~/worktrees/$REPO_NAME/$BRANCH_NAME
**Branch:** $BRANCH_NAME

### Task

$EXTRACTED_TASK_DESCRIPTION

### Affected Files

- `$FILE1` — $WHAT_TO_DO
- `$FILE2` — $WHAT_TO_DO

### References

- **Originating PR:** $PR_LINK
- **Discussion:** $COMMENT_LINK
- **Requested by:** @$REQUESTER

### Code Context

$ANY_CODE_SNIPPETS_FROM_ISSUE

---

## Next Steps

1. **Implement** the changes described above (you are now in the worktree)
2. **Run quality checks:**
   ```
   Load the quality-checks skill
   ```
3. **Create PR:**
   ```bash
   gh pr create --repo $REPO --fill --body "Fixes #$NUMBER

   ## Summary
   [Brief description]

   ## Changes
   - [Change 1]
   - [Change 2]"
   ```
```

### Step 8: Hand Off to Full Pipeline (if chosen)

If user chooses (a):

```markdown
Handing off to full pipeline...

Load the `ticket-intake` skill with:
$ISSUE_URL
```

## Parsing CodeRabbit Issue Body

CodeRabbit issues follow a consistent structure:

```markdown
## Context
[Link to PR and comment]

## Issue / Problem / Goal
[Description]

## Affected Files / File Location / Locations
- `path/to/file.ts`

## References / Related
- PR: #1234
- Discussion: [link]
- Requested by: @user
```

Extract:
- **Task**: From "Issue", "Problem", "Goal", "Task", "Requested Action" sections
- **Files**: From "Affected Files", "File Location", "Locations" sections
- **PR Reference**: URLs matching `github.com/.*/pull/\d+`
- **Comment Reference**: URLs matching `#discussion_r\d+`
- **Requester**: `@username` after "Requested by"

## Error Handling

### Repository Not in Worktree Base

If the target repo hasn't been cloned with `wt-clone`:

```
⚠️ Repository "$REPO_NAME" not found in $WORKTREE_BASE.

To set up this repository for worktrees, run:
  wt-clone git@github.com:$REPO.git $REPO_NAME

Then retry this skill.
```

Alternatively, offer to clone automatically:

```bash
read -p "Clone $REPO now? [y/N] " response
if [[ "$response" =~ ^[Yy]$ ]]; then
  wt-clone "git@github.com:$REPO.git" "$REPO_NAME"
fi
```

### No "in progress" Label

If the label doesn't exist in the repo:

```
⚠️ Label "in progress" not found in $REPO.

Creating it now...
gh label create "in progress" --repo "$REPO" --color "FFA500" --description "Issue is being worked on"
```

### Issue Already Claimed

If the issue already has "in progress" label or assignee, skip and find next:

```
Issue #$NUMBER already claimed. Finding next...
```

### Worktree Already Exists

If a worktree for this branch already exists:

```
⚠️ Worktree already exists for $BRANCH_NAME.

Switching to existing worktree...
cd "$WORKTREE_BASE/$REPO_NAME/$BRANCH_NAME"
```

### Auth Issues

```
❌ GitHub CLI not authenticated or lacks permissions.
Run: gh auth login
```

## API Mode

When running as part of the full distributed pipeline, this skill can create tickets via the Pipeline API instead of operating as a terminal branch.

### When to Use API Mode

- **Full Pipeline Flow**: User wants centralized tracking, state transitions, and coordination with other pipeline stages
- **Terminal Branch** (default): Quick fix without API overhead — implement, quality-check, PR

### Environment Variables

```bash
PIPELINE_API_URL="http://localhost:3000"  # Pipeline API endpoint
AGENT_ID="coderabbit-intake"              # Identifies this agent in API calls
```

### Creating Tickets via API

When API mode is enabled, create a ticket after claiming the GitHub issue:

```typescript
import { PipelineClient } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'http://localhost:3000',
  agentId: process.env.AGENT_ID ?? 'coderabbit-intake',
});

// Create ticket for GitHub-sourced issue
const ticket = await client.createTicket({
  notion_page_id: '',  // Empty for GitHub-sourced tickets
  title: issueTitle,
  source: 'github',
  metadata: {
    github_issue_url: issueUrl,
    github_issue_number: issueNumber,
    github_repo: repo,
    complexity_assessment: assessment,
  }
});

// Transition to next state
await client.transitionState(ticket.id, 'IMPLEMENTATION', 'coderabbit-issue-claimed');
```

### Notes

- `notion_page_id` is optional/empty for GitHub-sourced issues
- The `source: 'github'` field distinguishes from Notion-originated tickets
- Store relevant GitHub metadata for downstream pipeline stages
- **Backward compatible**: Without `PIPELINE_API_URL`, skill operates as terminal branch

## Notes

- This is a **terminal branch** — no runs/ directory or persistent state
- Can be invoked from **any directory** — worktree ensures you end up in the right repo
- Uses `git-worktree-utils` to create isolated worktrees per issue
- Worktree path: `~/worktrees/<repo-name>/issue-<number>-<slug>`
- Reuses existing `quality-checks` skill for verification
- PR creation uses standard `gh pr create` with issue link
- Complexity assessment is heuristic — human makes final call
