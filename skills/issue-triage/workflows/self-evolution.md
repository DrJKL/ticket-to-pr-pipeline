# Self-Evolution Workflow

Detect patterns and suggest systemic improvements.

## Core Principle

Don't just process issues — learn from patterns and suggest improvements that reduce future issue volume.

## Pattern Detection

### When to Check for Patterns

Run pattern analysis:

- At end of each triage session
- When closing 3+ issues for same reason
- When requesting same info 5+ times
- When giving same workaround repeatedly

### Pattern Triggers

| Pattern              | Threshold                       | Suggested Action          |
| -------------------- | ------------------------------- | ------------------------- |
| Same question asked  | 5+ similar issues               | Add FAQ or docs section   |
| Same error reported  | 3+ same stack trace             | Add troubleshooting entry |
| Same confusion       | 5+ misunderstanding same thing  | Clarify in README/docs    |
| Same missing info    | 10+ times asking for version/OS | Update issue template     |
| Same closure reason  | 10+ "expected behavior"         | Document the behavior     |
| Same feature request | 5+ similar requests             | Create tracking issue     |
| Same workaround      | 5+ times suggesting same fix    | Document or fix in code   |

### How to Query for Patterns

```bash
# Find issues closed with similar reason
gh issue list --state closed --limit 100 --json number,title,body \
  | jq '[.[] | select(.body | contains("keyword"))]'

# Find issues with same label
gh issue list --state all --label "needs-info" --limit 50

# Search for common terms
gh issue list --state all --search "error message here" --limit 30
```

## Improvement Categories

### 1. CONTRIBUTING.md Updates

**Detection**: Many issues closed because process not followed
**Example**: PRs without issues, wrong branch, missing tests

**Suggestion Format**:

```markdown
Pattern detected: 15 issues closed because PR opened without issue first.

Suggestion: Add to CONTRIBUTING.md:

> Please open an issue before submitting PRs for new features
> to discuss the approach first.

Action: [Create PR] [Dismiss] [Remind later]
```

### 2. Documentation Improvements

**Detection**: Same question asked repeatedly, not covered in docs
**Example**: "How do I configure X?"

**Suggestion Format**:

````markdown
Pattern detected: 12 issues asking "how do I configure X?"

Current docs: No mention of X configuration.

Suggestion: Add configuration section to docs/setup.md

Draft content:

> ## Configuring X
>
> To configure X, add the following to your config file:
>
> ```yaml
> x:
>   enabled: true
> ```

Action: [Create PR] [Create issue] [Dismiss]
````

### 3. Issue Template Updates

**Detection**: Same info missing from most bug reports
**Example**: Missing reproduction steps, version, OS

**Suggestion Format**:

```markdown
Pattern detected: 80% of bug reports missing reproduction steps.

Current template: Has repro section but optional.

Suggestion: Make reproduction steps required with example:

> ### Steps to Reproduce
>
> 1. [First Step]
> 2. [Second Step]
> 3. [Expected vs Actual]

Action: [Update template] [Dismiss]
```

### 4. Label Suggestions

**Detection**: Issues closed with reason that has no label
**Example**: "Works on our end", "Environment-specific"

**Suggestion Format**:

```markdown
Pattern detected: 23 issues closed as "environment-specific"

No existing label for this.

Suggestion: Create label `environment-specific` (color: gray)
Description: "Issue could not be reproduced, likely environment-related"

Action: [Create label] [Dismiss]
```

### 5. Error Message Improvements

**Detection**: Same error confuses many users
**Example**: "ENOENT: config.json" with no context

**Suggestion Format**:

```markdown
Pattern detected: 8 issues confused by "ENOENT: config.json"

Current error: Generic file not found

Suggestion: Improve error in src/config.ts:

> Config file not found at ./config.json
> Run `app init` to create a default configuration.

Action: [Create PR] [Create issue] [Dismiss]
```

## Tracking Improvements

### Log Suggested Improvements

```markdown
| Pattern          | Suggestion       | Status  | Impact          |
| ---------------- | ---------------- | ------- | --------------- |
| Config questions | Add docs section | Pending | TBD             |
| ENOENT confusion | Better error msg | PR #123 | TBD             |
| Missing repro    | Template update  | Merged  | -40% needs-info |
```

### Measure Impact

After improvement merged, track:

- Issue volume for that category
- Reduction in "needs-info" labels
- Reduction in closure for that reason

## Advanced Self-Evolution

### Canned Response Optimization

- Track which responses get replies
- Suggest rewording unresponsive templates

### Triage Rule Refinement

- Track reopen rate after auto-close
- If >20% reopen, lower confidence threshold
- "Rule X has 30% reopen rate — disable?"

### Seasonal Patterns

- Issues spike after releases → Add release checklist item
- Issues about X drop after docs update → Pattern working

### Deprecation Candidates

- Feature has only confusion issues, no feature requests
- Consider suggesting deprecation

## Escalation of Patterns

Some patterns need human decision:

- "Should we deprecate feature X?"
- "Is this error message change breaking?"
- "This improvement requires architecture change"

Use [escalation format](./escalation.md) for pattern-based escalations.

## Common Improvement Suggestions

Based on real triage experience, these improvements often arise:

### Stale Issue Bot

**Pattern**: Many old issues (3+ months) without activity after version verification requests.
**Suggestion**: Add stale bot to auto-close issues without activity 30 days after verification request.

### Version Verification Label

**Pattern**: Issues awaiting user confirmation on newer versions hard to track.
**Suggestion**: Create `needs-verification` label to track issues awaiting user confirmation.

### Issue Consolidation

**Pattern**: Multiple issues report variants of the same underlying bug.
**Suggestion**: Create meta-issues to track clusters (e.g., "Missing nodes handling" umbrella issue).

### Bot Issue Volume

**Pattern**: 20+ CodeRabbit auto-generated refactoring issues accumulating.
**Suggestions**:

- Batch-close low-priority ones
- Convert to "tech debt" tracking document
- Add "good first issue" to actionable ones

### Feature-Specific Labels

**Pattern**: Many bugs are specific to a new feature (e.g., "Nodes 2.0").
**Suggestion**: Create feature-specific labels for filtering/prioritizing (e.g., `nodes-v2`).

### Renderer-Specific Documentation

**Pattern**: Issues differ between legacy and VueNodes renderers.
**Suggestion**: Document renderer differences; some issues only affect one renderer.
