# Escalation Workflow

When and how to escalate to human decision-makers.

## When to Escalate

### Always Escalate (Non-negotiable)

- **Security issues**: Any mention of vulnerabilities, exploits, auth bypass
- **Data loss potential**: Issues that could cause data corruption
- **Legal/licensing**: Any IP, license, or legal concerns

### Escalate for Decision

- **Uncertain category**: Can't determine bug vs. feature
- **Contentious threads**: Emotional or heated discussions
- **Core architecture**: Issues requiring design decisions
- **Major contributors**: Issues from sponsors, top contributors
- **Breaking changes**: Fixes that might break compatibility

### Escalate for Review

- **Medium confidence actions**: 50-80% confidence
- **First closure of a type**: New pattern, not sure if correct
- **High-profile issues**: Many reactions, watchers

## Escalation Format

```markdown
🚨 ESCALATION: Issue #[NUMBER]

**Title**: [Issue title]
**Link**: [URL]
**Category**: [suspected category]
**Confidence**: [high/medium/low]
**Reason**: [why escalating]

## Summary

[1-2 sentence summary of the issue]

## Analysis

[What you found during triage]

- Code existence: [yes/no/deprecated]
- Similar issues: [links if any]
- Dosu analysis: [summary if present]

## Options

1. [Option A]: [action and rationale]
2. [Option B]: [action and rationale]
3. [Option C]: [action and rationale]

## Recommendation

[Your suggested action and why]

## Decision Needed

[Specific question for human]
```

## Example Escalations

### Security Issue

```markdown
🚨 ESCALATION: Issue #456

**Title**: Possible XSS in user input
**Link**: https://github.com/org/repo/issues/456
**Category**: security
**Confidence**: high (it's definitely security-related)
**Reason**: Security issues require human review

## Summary

User reports that script tags in comments are not sanitized.

## Analysis

- Checked code: sanitization exists in `src/sanitize.ts`
- Reproduction unclear from report
- No CVE mentioned

## Options

1. Request private reproduction details via security@
2. Investigate internally before responding
3. Close if not reproducible

## Recommendation

Contact reporter privately to get reproduction steps.

## Decision Needed

Should we respond publicly or contact privately first?
```

### Uncertain Category

```markdown
🚨 ESCALATION: Issue #789

**Title**: Clicking button does unexpected thing
**Link**: https://github.com/org/repo/issues/789
**Category**: bug OR feature request (unclear)
**Confidence**: low
**Reason**: Can't determine if current behavior is intended

## Summary

User expects button X to do Y, but it does Z.

## Analysis

- Current behavior matches code intent
- No docs specifying expected behavior
- 3 other users commented agreeing with reporter

## Options

1. Close as "working as intended" (bug → not a bug)
2. Label as enhancement (feature request)
3. Discuss with team if behavior should change

## Recommendation

Label as `needs-discussion` — this seems like a UX issue.

## Decision Needed

Is the current behavior intentional? Should we change it?
```

## Escalation Batching

Collect escalations during session, present together:

```markdown
# Escalation Report - [DATE]

## Critical (Needs Immediate Attention)

- #456: Security - possible XSS [link to details]

## Needs Decision

- #789: Uncertain category [link to details]
- #790: Breaking change consideration [link to details]

## Needs Review (Lower Priority)

- #791: First time closing for this reason [link to details]

---

[Detailed escalation blocks below]
```

## What NOT to Escalate

- Clear duplicates (just close with reference)
- Clear stale issues (follow stale workflow)
- Simple categorization (apply label directly)
- Questions answered in docs (respond and close)

## After Escalation

Once human decides:

1. Take the decided action
2. Note the decision for future similar cases
3. If pattern emerges, add to decision tree
4. Update confidence thresholds if needed
