# Dosu Bot Analysis Research Subagent

## Objective

Parse and structure Dosu bot's automated analysis from GitHub issue comments to extract actionable implementation guidance.

## Input Context

```
Ticket: {{TICKET_TITLE}}
Description: {{TICKET_DESCRIPTION}}
Dosu Comment: {{DOSU_COMMENT}}
Repository: {{REPOSITORY}}
```

## Research Tasks

### 1. Parse Dosu Structure

Dosu typically provides structured analysis. Extract:

- **Summary**: Brief problem description
- **Root Cause**: What Dosu identified as the issue
- **Relevant Files**: Files Dosu suggests modifying
- **Suggested Fix**: Code or approach Dosu recommends
- **Related Issues**: Other issues Dosu identified as related

### 2. Validate Suggested Files

For each file Dosu suggests:

```bash
# Verify file exists
ls -la {{FILE_PATH}}

# Check recent changes
git log --oneline -5 -- {{FILE_PATH}}

# Quick content check
head -50 {{FILE_PATH}}
```

### 3. Cross-Reference Related Issues

For each issue Dosu references:

```bash
gh issue view {{ISSUE_NUMBER}} --repo {{REPOSITORY}} --json title,state,body
```

Determine:

- Is the issue still open?
- Was it a similar problem?
- What was the resolution (if closed)?

### 4. Evaluate Dosu's Confidence

Assess reliability based on:

- How specific are the file suggestions?
- Does the suggested fix make sense?
- Do related issues actually relate?

## Output Format

````markdown
## Dosu Bot Analysis Report

### Summary

Dosu analyzed this issue and provided {{HIGH|MEDIUM|LOW}} confidence guidance.

### Root Cause (Dosu's Analysis)

{Dosu's identified root cause}

**Validation**: {{AGREE|PARTIALLY_AGREE|DISAGREE}} - {reasoning}

### Suggested Files

| File               | Dosu Confidence | Exists | Recent Changes       | Our Assessment  |
| ------------------ | --------------- | ------ | -------------------- | --------------- |
| `path/to/file1.ts` | High            | ✓      | 3 commits in 30 days | Likely relevant |
| `path/to/file2.ts` | Medium          | ✓      | None recent          | May need review |

### Dosu's Suggested Approach

```{language}
{Dosu's code suggestion if any}
```
````

**Assessment**:

- Pros: {what's good about this approach}
- Cons: {potential issues}
- Recommendation: {adopt / modify / ignore}

### Related Issues (via Dosu)

#### Issue #{number}: {title}

- **Status**: Open/Closed
- **Relevance**: {why Dosu linked this}
- **Useful Context**: {what we learn from this issue}
- **Resolution** (if closed): {how it was fixed}

### Dosu Reliability Assessment

**Overall Confidence**: {{HIGH|MEDIUM|LOW}}

**Reasoning**:

- File suggestions accuracy: {assessment}
- Root cause validity: {assessment}
- Related issue relevance: {assessment}

### Recommendations

Based on Dosu's analysis:

1. **Accept**: {what to use from Dosu's analysis}
2. **Verify**: {what needs human validation}
3. **Ignore**: {what seems off or irrelevant}

### Additional Investigation Needed

- {areas Dosu didn't cover}
- {contradictions to resolve}
- {missing context}

```

## Success Criteria

- Dosu's file suggestions validated against codebase
- Related issues checked for useful context
- Clear assessment of Dosu's reliability
- Actionable recommendations extracted
```
