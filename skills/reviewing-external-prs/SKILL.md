---
name: reviewing-external-prs
description: 'Review external GitHub PRs with human approval for each comment. Use when asked to review a PR URL or leave review comments on someone else''s PR.'
---

# Reviewing External PRs

Reviews GitHub pull requests and posts human-approved inline comments. Checkout the PR branch locally, analyze changes, compile review findings, get approval for each comment, then post approved comments as natural-sounding inline reviews.

## When to Use

- User shares a GitHub PR URL and asks for review
- User asks to leave review comments on an external PR
- User wants to review someone else's code contribution

## Prerequisites

- GitHub CLI authenticated: `gh auth status`
- worktree-utils installed and sourced (for wt-continue)
- Repository already cloned in WORKTREE_BASE

## Workflow

### 1. Checkout the PR Branch

Use worktree-utils to create a local worktree tracking the PR branch:

```bash
# Extract branch name from PR
gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json headRefName -q .headRefName

# Create worktree tracking the branch
wt-continue <repo-name> <branch-name>
```

### 2. Identify PR-Specific Changes

Focus only on commits from this PR, not upstream changes:

```bash
# List PR commits
git log --oneline origin/main..HEAD

# Get changed files specific to PR
git diff origin/main...HEAD --name-only

# Get the actual diff
git diff origin/main...HEAD
```

### 3. Read and Understand Changes

For each changed file:

1. Read the full file to understand context
2. Read the diff to understand what changed
3. Check for AGENTS.md or project conventions
4. Understand the PR's purpose from description/commits

### 4. Compile Review Findings

Generate a list of potential comments. For each finding, include:

- File path and line number
- Category: Question, Suggestion, Issue, or Nitpick
- Draft comment text

**Important filtering rules:**

- Skip positive feedback entirely (not helpful, always skipped)
- Skip obvious/trivial observations
- Focus on actionable items: bugs, improvements, clarifying questions
- Prefix nitpicks with "nit:" to signal low priority

### 5. Present Findings for Approval

Show the user each finding with its draft comment:

```
## Review Findings

**[1] src/components/Foo.vue:42 - Question**
Draft: Just confirming: both key and label are set to item.id here. Is that intentional given the interface expects different values?

**[2] src/utils/parser.ts:128 - Nitpick**
Draft: nit: this split assumes the delimiter won't appear in the value. Probably fine since the format is controlled, but worth noting.

**[3] src/stores/userStore.ts:55 - Issue**
Draft: This computed property recalculates on every access. Consider memoizing if called frequently.

---

Which comments should I post? (e.g., "1, 2" or "all" or "none")
```

### 6. Revise Approved Comments

Before posting, ensure each approved comment:

- Uses natural, conversational language
- Avoids metadata tags, bold formatting, or emdashes
- Sounds like a human wrote it (not formal or robotic)
- Is concise and direct
- Asks questions genuinely, not rhetorically

**Good examples:**
- "nit: the HTML entity works fine, though you might consider a CSS approach if this pattern shows up elsewhere."
- "This split assumes the delimiter won't appear in values. Probably fine since the format is controlled, but worth keeping in mind."
- "Just confirming: both key and label are set to item.id here. Is that the intended mapping?"

**Bad examples:**
- "**Issue:** The implementation does not handle edge cases properly."
- "I noticed that this code — while functional — could be improved."
- "Great job on this implementation! One small suggestion..."

### 7. Show Final Draft Before Posting

Present the exact comment that will be posted:

```
Posting to src/components/Foo.vue:42:
> Just confirming: both key and label are set to item.id here. Is that the intended mapping?

Proceed? (y/n)
```

### 8. Post Inline Comments

Use GitHub API to post inline review comments:

```bash
gh api repos/<OWNER>/<REPO>/pulls/<PR_NUMBER>/comments \
  -f body="<comment text>" \
  -f path="<file path>" \
  -f commit_id="$(git rev-parse HEAD)" \
  -F line=<line number> \
  -f side=RIGHT
```

### 9. Summary

After posting all approved comments:

```
Posted 3 inline review comments on PR #9195:
- src/components/SettingGroup.vue:12 (nitpick)
- src/utils/useSettingSearch.ts:148 (observation)
- src/components/SettingDialog.vue:129 (question)

View at: https://github.com/OWNER/REPO/pull/9195
```

## Comment Categories

| Category | When to Use | Prefix |
|----------|-------------|--------|
| Question | Need clarification on intent or behavior | None |
| Suggestion | Proposing an improvement (optional) | "Consider..." |
| Issue | Potential bug or problem | Describe the issue directly |
| Nitpick | Minor style/preference | "nit:" |

## Rules

1. **Never post positive feedback** - it's not actionable and wastes reviewer/author time
2. **Never use bold, italics, or markdown formatting** in comments
3. **Never use emdashes** (use regular dashes or commas)
4. **Never sound robotic** - write like a helpful colleague, not a linter
5. **Always get human approval** before posting any comment
6. **Always show the exact text** that will be posted
7. **Prefix nitpicks with "nit:"** so authors know it's low priority

## Cleanup

After review is complete, optionally remove the worktree:

```bash
wt-rm <repo-name> <branch-name>
# Answer 'n' to branch deletion (it's not your branch)
```
