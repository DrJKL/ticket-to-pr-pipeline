# Relevance Verification

How to determine if an issue is still relevant.

## Check 1: Code Existence

### Method

```bash
# Search for files/functions mentioned in issue
grep -r "functionName" src/
fd "ComponentName" --type f

# Check git history for removal
git log --oneline --all -- "path/to/file"
git log --oneline --grep="remove ComponentName"
```

### Decision

- Code exists → Issue may be relevant
- Code removed recently (<6 months) → Check if intentional deprecation
- Code removed long ago (>6 months) with no replacement → Close as stale

## Check 2: Already Fixed

### Method

```bash
# Search for PRs mentioning this issue
gh pr list --state merged --search "fixes #ISSUE_NUM"
gh pr list --state merged --search "closes #ISSUE_NUM"

# Search for commits mentioning issue
git log --oneline --grep="#ISSUE_NUM"

# Check if related files changed significantly
git log --oneline --since="ISSUE_DATE" -- "relevant/file.ts"
```

### Decision

- PR/commit explicitly fixes this → Close with reference
- Related code changed but unclear → Test if issue reproduces
- No related changes → Issue still relevant

## Check 3: Feature Deprecated

### Method

```bash
# Check changelog
grep -i "deprecated\|removed" CHANGELOG.md

# Check for deprecation warnings in code
grep -r "@deprecated" src/
grep -r "DEPRECATED" src/

# Check if feature in current docs
grep -r "featureName" docs/
```

### Decision

- Explicitly deprecated → Close with migration guide link
- Not in current docs, no replacement → Likely deprecated, close
- Still documented → Feature should work, issue relevant

## Check 4: Staleness

### Signals of Stale Issues

- No activity in 12+ months
- Reporter hasn't responded to questions in 60+ days
- Version mentioned is 2+ major versions old
- Platform/dependency mentioned no longer supported
- "Works for me" comment with no reply

### Staleness Action

Don't auto-close stale issues. Instead:

1. Comment asking if still relevant
2. Add `stale` or `needs-info` label
3. If no response in 30 days, close with explanation

### Stale Check-in Template

See [templates/responses.md](../templates/responses.md#stale-issue-check-in)

## Check 5: Duplicate Detection

### Method

```bash
# Search for similar issues
gh issue list --state all --search "keyword from title"

# Check if Dosu identified duplicates
# (Look in issue comments for Dosu bot)
```

### Decision

- Clear duplicate (same root cause) → Close with reference
- Related but different → Link but keep open
- Similar symptoms, different cause → Keep both open

## Quick Reference Table

| Check           | Command                             | Close If            |
| --------------- | ----------------------------------- | ------------------- |
| Code exists     | `grep -r "name" src/`               | Code gone >6mo      |
| Fixed elsewhere | `gh pr list --search "fixes #N"`    | PR merged           |
| Deprecated      | `grep -r "deprecated" CHANGELOG.md` | Explicitly removed  |
| Stale           | Check last activity date            | No response to ping |
| Duplicate       | `gh issue list --search "keywords"` | Same root cause     |
