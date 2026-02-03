# Skip Patterns

Issues to skip during triage (don't process, just note and move on).

## Always Skip

### 1. CodeRabbit Auto-Generated Issues

**Author**: `coderabbitai[bot]`

These are automated refactoring suggestions. They:

- Are generated in bulk
- Often low priority
- Need batch handling, not individual triage

**Detection**:

```bash
gh issue list --author "coderabbitai[bot]" --state open
```

**Handling options** (suggest to maintainers):

- Batch-close low-priority ones
- Convert to "tech debt" tracking document
- Add "good first issue" to actionable ones

### 2. Issues with In-Flight PRs

If an open PR addresses the issue, skip triage.

**Detection**:

```bash
gh pr list --state open --search "fixes #<number>"
gh pr list --state open --search "closes #<number>"
```

**Action**: Note the PR exists, move to next issue.

### 3. Recently Assigned Issues

Someone owns it and is (presumably) working on it.

**Detection**: Check `assignees` field in issue JSON.

### 4. Active Maintainer Discussion

Recent activity from maintainers indicates ongoing work.

**Signals**:

- Maintainer comment in last 7 days
- `in-progress` or similar label
- Part of active milestone/project

## Skip with Note

### Dosu Auto-Issues

If Dosu created the issue (not just commented), may be auto-generated.

**Author**: `dosubot[bot]}` (as author, not commenter)

### Issues Labeled "do-not-triage"

Some repos use this to mark issues that should be left alone.

## Query to Exclude Bots

```bash
# Oldest open issues, excluding bot authors
gh issue list --state open --label "Potential Bug" --limit 50 \
  --json number,createdAt,title,author \
  --jq '[.[] | select(.author.login != "coderabbitai" and .author.login != "dosubot")] | sort_by(.createdAt) | .[:10]'
```

## Batch Handling Suggestions

When you encounter many skippable issues, suggest improvements:

| Pattern                     | Suggestion                                 |
| --------------------------- | ------------------------------------------ |
| 20+ CodeRabbit issues       | Recommend batch closure or "tech debt" doc |
| Many assigned but stale     | Recommend checking assignment staleness    |
| Many with same in-flight PR | Recommend PR labels referencing issues     |
