---
name: reviewing-external-prs
description: 'Review external GitHub PRs with human approval for each comment. Use when asked to review a PR URL or leave review comments on someone else''s PR.'
---

# Reviewing External PRs

Reviews GitHub pull requests and posts human-approved inline comments as a single batched review. Checks out the PR branch locally, analyzes changes, compiles review findings using conventional comments format, gets human approval, then posts all approved comments in one review submission.

## When to Use

- User shares a GitHub PR URL and asks for review
- User asks to leave review comments on an external PR
- User wants to review someone else's code contribution

## Prerequisites

- GitHub CLI authenticated: `gh auth status`

## Workflow

### 1. Checkout the PR Branch Locally

**You MUST get a local checkout before doing anything else.** Try these methods in order until one works:

**Method 1: wt-continue (preferred)**

```bash
# Check if wt-continue is available
which wt-continue

# If available:
BRANCH=$(gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json headRefName -q .headRefName)
wt-continue <repo-name> "$BRANCH"
```

**Method 2: git fetch PR ref (most reliable for fork PRs)**

```bash
# Clone via HTTPS (SSH often fails on workers)
gh repo clone "https://github.com/<OWNER>/<REPO>.git" /tmp/review-<REPO>-<PR_NUMBER> -- --depth=100
cd /tmp/review-<REPO>-<PR_NUMBER>

# Fetch the PR head ref directly — this always works, even for fork PRs
git fetch origin pull/<PR_NUMBER>/head:pr-<PR_NUMBER>
git checkout pr-<PR_NUMBER>
```

**Method 3: gh pr checkout (sometimes fails for fork PRs)**

```bash
gh repo clone "https://github.com/<OWNER>/<REPO>.git" /tmp/review-<REPO>-<PR_NUMBER> -- --depth=100
cd /tmp/review-<REPO>-<PR_NUMBER>
gh pr checkout <PR_NUMBER>
```

> **Note:** `gh pr checkout` frequently fails for fork PRs with "starting point is not a branch" errors. Prefer Method 2.

After checkout, confirm you're on the right branch:

```bash
pwd  # Note this path — all subsequent steps run from here
git branch --show-current
```

**All subsequent steps run from inside the checked-out repo. Do NOT proceed without a local checkout.**

### 2. Identify PR-Specific Changes

Focus only on commits from this PR, not upstream changes:

```bash
# Get the base branch (usually main or master)
BASE=$(gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json baseRefName -q .baseRefName)

# Fetch latest base
git fetch origin "$BASE"

# List PR commits
git log --oneline "origin/${BASE}..HEAD"

# Get changed files specific to PR
git diff "origin/${BASE}...HEAD" --name-only

# Get the actual diff for PR-only changes
git diff "origin/${BASE}...HEAD"
```

### 3. Analyze Changes Using Review Orchestrator

**You MUST call the `skill` tool now** to load the `review-orchestrator` skill:

```json
{"name": "review-orchestrator"}
```

After loading, follow the review-orchestrator workflow.

Pass to the orchestrator:
- **Repo path:** the current worktree directory (pwd)
- **Base ref:** `origin/${BASE}` (from step 2)
- **Changed files:** from step 2
- **Diff command:** `git diff origin/${BASE}...HEAD`
- **PR context:** title, body, author from `gh pr view`
- **PR number and repo:** for CodeRabbit bot comment parsing
- **Clone depth:** mention `--depth=100` so agents know blame history is limited

> **Expected agent availability in temp clones:** A-group (A1-A16) and C-group always run. B-group (static analysis) will usually be skipped because `node_modules` is not installed. This is fine — the minimum viable review is A2-A11, A13, A15-A16 + C2. A12 (Accessibility) and A14 (Vue Patterns) are skipped if no relevant files are in the diff.

**Do NOT skip this step.** Do NOT manually review files instead. Do NOT use `gh pr diff` — use `git diff` from the local worktree. The orchestrator must run. Do NOT run tests or install dependencies — the temp clone is for code review only.

### 4. Convert ALL Findings to Review Comments

Convert EVERY finding from the orchestrator into a conventional comment. **Do NOT drop, filter, or condense findings.** The human decides what to post in step 5.

The ONLY things to exclude:
- Positive feedback or praise (not actionable)
- Exact duplicates (same file:line, same issue — already handled by orchestrator dedup)
- Factually wrong findings (agent misread the code, references a line that doesn't exist, or describes behavior that is demonstrably incorrect — verify before dropping)

**For each finding, convert to conventional comment format:**

- Map orchestrator severities to conventional comment labels:
  - Critical → `issue:` or `todo:` (blocking)
  - Major → `issue:` or `suggestion:` (varies)
  - Minor → `suggestion: (non-blocking)` or `nitpick:`
  - Nitpick → `nitpick: (non-blocking)`
- Make it clear whether each comment is optional or required
- For optional items that should be done eventually, mark for followup issue creation

### 5. Present Findings for Approval

Show the user each finding with its draft comment text. **Do NOT auto-add `@coderabbitai` tags.** The human chooses which comments get tracking issues.

```
## Review Findings

[1] src/components/Foo.vue:42 - question
Draft: question: both key and label are set to item.id here. Is that the intended mapping?

[2] src/utils/parser.ts:128 - nitpick
Draft: nitpick (non-blocking): this split assumes the delimiter won't appear in the value.

[3] src/stores/userStore.ts:55 - issue
Draft: issue: this computed recalculates on every access since the dependency array changes each render.

---

Which comments should I post?
- Numbers to post: "1, 2, 3"
- Add "cr" suffix to create a @coderabbitai tracking issue: "1, 2cr, 3"
- "all" or "none"

Example: "1, 3cr" → post comment 1 as-is, post comment 3 with @coderabbitai tag appended
```

Wait for human decision.

**Handling the response:**
- Plain number (e.g., `2`): post the comment as drafted
- Number with `cr` suffix (e.g., `2cr`): append `\n\n@coderabbitai Make an Issue to do this in a followup PR on a future date` to the comment body before posting
- `all`: post all comments as drafted (no cr tags unless specified)
- `allcr`: post all with cr tags
- `none`: skip posting

### 6. Choose Review Event Type

After approval, ask the user what type of review to submit:

```
How should I submit this review?
1. COMMENT - just leave feedback, no approval decision
2. APPROVE - approve the PR (use when all comments are nits/non-blocking)
3. REQUEST_CHANGES - request changes before merge (use when blocking issues exist)
```

Use this decision tree from the team's guidelines:
- All comments are nits/non-blocking -> APPROVE with comments
- Has blocking issues -> REQUEST_CHANGES
- Just questions/discussion -> COMMENT
- Not confident enough to approve -> COMMENT with "LGTM" in body

### 7. Revise Approved Comments

Before posting, ensure each approved comment follows conventional comments format and sounds natural:

**Format:** `<label> [decorations]: <subject>`

Labels:
- `nitpick:` - trivial preference-based, always non-blocking
- `suggestion:` - proposes an improvement, explain what and why
- `issue:` - highlights a specific problem
- `question:` - potential concern, asking for clarification
- `todo:` - small necessary change
- `note:` - always non-blocking, informational

Decorations (in parentheses after label):
- `(non-blocking)` - should not prevent merge
- `(blocking)` - must be resolved before merge
- `(if-minor)` - resolve only if the fix is trivial

**For nits and non-blocking suggestions intended as followup work**, append this at the end of the comment in a new paragraph:

```
@coderabbitai Make an Issue to do this in a followup PR on a future date
```

**Good examples:**
- "nitpick (non-blocking): the HTML entity works fine, though you might consider a CSS approach if this separator pattern shows up elsewhere.\n\n@coderabbitai Make an Issue to do this in a followup PR on a future date"
- "question: both key and label are set to item.id here. Is that the intended mapping?"
- "issue: this split assumes the delimiter won't appear in values. If a subcategory ever contains `/` this will silently break."
- "suggestion (non-blocking): consider extracting this into a shared utility since the pattern appears in three places."

**Bad examples:**
- "**Issue:** The implementation does not handle edge cases properly." (bold formatting)
- "I noticed that this code -- while functional -- could be improved." (emdashes, vague)
- "Great job on this! One small suggestion..." (praise, filler)

### 8. Show Final Review Before Posting

Present the complete review that will be submitted:

```
Submitting as: COMMENT

Comment 1 on src/components/Foo.vue:42:
> question: both key and label are set to item.id here. Is that the intended mapping?

Comment 2 on src/utils/parser.ts:128:
> nitpick (non-blocking): this split assumes the delimiter won't appear in values.
>
> @coderabbitai Make an Issue to do this in a followup PR on a future date

Proceed? (y/n)
```

### 9. Post as a Single Batched Review

Use the GitHub Reviews API to submit all comments in one review:

```bash
# Build the JSON payload with all comments
gh api repos/<OWNER>/<REPO>/pulls/<PR_NUMBER>/reviews \
  --method POST \
  -f event="COMMENT" \
  -f body="" \
  --input comments.json
```

The JSON payload structure:

```json
{
  "event": "COMMENT",
  "body": "",
  "comments": [
    {
      "path": "src/components/Foo.vue",
      "line": 42,
      "side": "RIGHT",
      "body": "question: both key and label are set to item.id here. Is that the intended mapping?"
    },
    {
      "path": "src/utils/parser.ts",
      "line": 128,
      "side": "RIGHT",
      "body": "nitpick (non-blocking): this split assumes the delimiter won't appear in values.\n\n@coderabbitai Make an Issue to do this in a followup PR on a future date"
    }
  ]
}
```

In practice, construct and POST this with `gh api`:

```bash
gh api repos/<OWNER>/<REPO>/pulls/<PR_NUMBER>/reviews \
  --method POST \
  --input <(cat <<'EOF'
{
  "commit_id": "<HEAD_SHA>",
  "event": "COMMENT",
  "body": "",
  "comments": [ ... ]
}
EOF
)
```

### 10. Reassign PR After Review

Per team guidelines, `Assignee` signals whose turn it is next. After posting the review:

1. Remove yourself from Assignees
2. Add the PR author as Assignee (so they know it's their turn)

```bash
# Get your own GitHub username
SELF=$(gh api user -q .login)

# Get PR author
AUTHOR=$(gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json author -q .author.login)

# Remove self from assignees
gh api repos/<OWNER>/<REPO>/issues/<PR_NUMBER>/assignees \
  --method DELETE \
  -f "assignees[]=$SELF"

# Add author as assignee
gh api repos/<OWNER>/<REPO>/issues/<PR_NUMBER>/assignees \
  --method POST \
  -f "assignees[]=$AUTHOR"
```

### 11. Summary

After posting:

```
Posted review with 3 inline comments on PR #9195 (as COMMENT):
- src/components/SettingGroup.vue:12 (nitpick)
- src/utils/useSettingSearch.ts:148 (question)
- src/components/SettingDialog.vue:129 (issue)

Assignee updated: removed @you, added @author

View at: https://github.com/OWNER/REPO/pull/9195
```

## Conventional Comments Reference

| Label | When to Use | Blocking? |
|-------|-------------|-----------|
| `nitpick:` | Trivial preference, author chooses | Never |
| `suggestion:` | Proposes improvement, explain why | Varies |
| `issue:` | Specific problem found | Usually |
| `question:` | Potential concern, need clarification | No |
| `todo:` | Small necessary change | Yes |
| `note:` | Informational, highlight for reader | Never |

Decorations: `(non-blocking)`, `(blocking)`, `(if-minor)`, `(security)`, `(test)`

## Team PR Review Guidelines

These rules come from the team's Frontend PR Guidelines:

1. **Assignee = whose turn it is.** After reviewing, reassign to author. Author reassigns back when changes are addressed.
2. **Comment clarity.** Always make it clear if a comment is optional (`nitpick:`, `(non-blocking)`) or required (no prefix, `issue:`, `(blocking)`).
3. **Follow-up work.** If deferring work, must create a tracking issue. Use `@coderabbitai please make a tracking issue for this and assign me` in the comment.
4. **Reviewers resolve their own comments.** Authors should not resolve reviewer comments (except bot comments and acknowledged nits).
5. **No prefix = required change.** A comment without a conventional label is treated as blocking and must be addressed before merge.

## Rules

1. **Never post positive feedback** - not actionable, wastes time
2. **Never use bold, italics, or markdown formatting in labels** - write plaintext conventional comments
3. **Never use emdashes** - use regular dashes or commas
4. **Never sound robotic** - write like a helpful colleague
5. **Always get human approval** before posting any comment
6. **Always show the exact review** that will be posted
7. **Always batch comments into a single review** - never post individual comments
8. **Always reassign** after posting the review
9. **Tag @coderabbitai for followup issues** on non-blocking items that should be done eventually
10. **Never run tests or install dependencies** in the temp checkout — it's for code review only
11. **Never skip the reassignment step** (step 10) — always reassign to the PR author after posting

## Cleanup

After review is complete, optionally remove the worktree:

```bash
wt-rm <repo-name> <branch-name>
# Answer 'n' to branch deletion (it's not your branch)
```
