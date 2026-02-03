# Escalation Report Format

Copy-paste template for escalation reports.

## Single Issue Escalation

```markdown
🚨 ESCALATION: Issue #[NUMBER]

**Title**: [Issue title]
**Link**: [Full URL]
**Category**: [suspected category]
**Confidence**: [high/medium/low]
**Reason**: [why escalating - security/uncertain/contentious/etc.]

## Summary

[1-2 sentence summary of the issue]

## Analysis

[What you found during triage]

- Code existence: [yes/no/deprecated]
- Similar issues: [#links if any]
- Dosu analysis: [summary if present]
- Reporter context: [first-time/contributor/sponsor]

## Options

1. **[Action A]**: [rationale]
2. **[Action B]**: [rationale]
3. **[Action C]**: [rationale]

## Recommendation

[Your suggested action and reasoning]

## Decision Needed

[Specific yes/no or choice question]
```

## Session Escalation Report

```markdown
# Escalation Report - [YYYY-MM-DD]

## Summary

- Issues processed: [N]
- Escalations: [M]
- Critical: [X]
- Needs decision: [Y]
- Needs review: [Z]

---

## 🔴 Critical (Immediate Attention)

### Issue #[N]: [Title]

**Type**: Security / Data Loss / Legal
**Summary**: [one line]
**Action needed**: [specific ask]

[Full escalation block]

---

## 🟡 Needs Decision

### Issue #[N]: [Title]

**Type**: Uncertain Category / Breaking Change / Architecture
**Summary**: [one line]
**Options**: [A] or [B] or [C]

[Full escalation block]

---

## 🟢 Needs Review (Low Priority)

### Issue #[N]: [Title]

**Type**: First of Kind / Medium Confidence
**Summary**: [one line]
**Proposed action**: [what you'd do if approved]

[Full escalation block]

---

## Patterns Detected

[Any systemic patterns worth discussing]

## Recommended Next Steps

1. [First priority]
2. [Second priority]
3. [Third priority]
```

## Pattern-Based Escalation

```markdown
📊 PATTERN ESCALATION

**Pattern**: [Description of repeated pattern]
**Occurrences**: [N] issues in [timeframe]
**Examples**: #[X], #[Y], #[Z]

## Current State

[How this is currently handled]

## Suggested Improvement

[What change would address this]

## Impact Estimate

[Expected reduction in issues / time saved]

## Trade-offs

[Any downsides to the suggestion]

## Decision Needed

[Specific approval question]
```

## Quick Reference

### Escalation Reasons

- `security` - Any security concern
- `data-loss` - Potential data corruption
- `legal` - IP, licensing, legal
- `uncertain` - Can't determine category/action
- `contentious` - Heated/emotional thread
- `architecture` - Design decision needed
- `breaking` - Fix might break compatibility
- `high-profile` - Many watchers/reactions
- `contributor` - From major contributor/sponsor

### Confidence Levels

- `high` - >80%, would act automatically
- `medium` - 50-80%, reasonably sure
- `low` - <50%, significant uncertainty
