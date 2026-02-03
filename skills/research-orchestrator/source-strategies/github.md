# GitHub Source Strategy - Research Orchestrator

Research dispatch strategy for tickets originating from GitHub Issues.

## GitHub-Specific Research Areas

These research areas are **only dispatched for GitHub tickets**:

### 1. Dosu Bot Analysis

**Condition**: `ticket.json` has `dosuComment` field with content

**Action**: Parse and structure Dosu's automated analysis

Dosu bot typically provides:

- Root cause analysis
- Suggested files to modify
- Related issues/PRs
- Potential solutions
- Code snippets

**Prompt template**: `prompts/research/dosu-analysis.md`

**Key extractions**:

- Confirmed affected files
- Dosu's suggested approach
- Related issues Dosu identified
- Risk areas Dosu flagged

### 2. Issue Metadata Deep Dive

**Condition**: Always for GitHub issues

**Action**: Analyze labels, milestone, project board status

```bash
gh issue view {number} --repo {owner}/{repo} --json labels,milestone,projectItems
```

**Prompt template**: `prompts/research/github-issue-metadata.md`

**Key extractions**:

- Priority from labels
- Milestone deadlines
- Project board context
- Related label groupings

### 3. Referenced Issues/PRs

**Condition**: `ticket.json` has `referencedIssues` or `referencedPRs`

**Action**: Fetch context from all referenced items

```bash
# For each referenced issue
gh issue view {ref_number} --repo {owner}/{repo} --json title,body,state,comments

# For each referenced PR
gh pr view {ref_number} --repo {owner}/{repo} --json title,body,state,files,reviews
```

**Prompt template**: `prompts/research/github-prs-issues.md` (reuse with focus)

**Key extractions**:

- Context from related issues
- Patterns from related PRs
- Review feedback from similar work

### 4. Issue Comment Thread

**Condition**: Issue has comments beyond Dosu

**Action**: Analyze human discussion in issue comments

```bash
gh issue view {number} --repo {owner}/{repo} --comments
```

**Key extractions**:

- Clarifications from maintainers
- User-reported workarounds
- Reproduction steps
- Environment details

## Research Dispatch Matrix

| Research Area         | Always | Condition for GitHub         |
| --------------------- | ------ | ---------------------------- |
| git-history           | ✓      | —                            |
| github-prs-issues     | ✓      | —                            |
| codebase-analysis     | ✓      | —                            |
| dosu-analysis         | ✗      | `dosuComment` exists         |
| github-issue-metadata | ✓      | Always for GitHub            |
| referenced-issues     | ✗      | `referencedIssues` has items |
| referenced-prs        | ✗      | `referencedPRs` has items    |
| external-research     | ✗      | New patterns/libraries       |

## Dosu Bot Detection

Identify Dosu comments by author:

- `dosu[bot]`
- `dosu-bot`
- Username containing `dosu`

Dosu analysis structure (typical):

```markdown
### Summary

{brief summary}

### Relevant Files

- `path/to/file1.ts`
- `path/to/file2.ts`

### Suggested Fix

{code or approach suggestion}

### Related Issues

- #123 - Similar issue
- #456 - Related feature
```

## Report Sections

For GitHub-sourced tickets, include these sections in `research-report.md`:

```markdown
## Dosu Bot Analysis

{dosu-analysis subagent output if available}

**Suggested Files**:

- `src/file1.ts` - Dosu's confidence: high
- `src/file2.ts` - Dosu's confidence: medium

**Dosu's Approach**: Summary of suggested fix
**Related Issues (via Dosu)**: #123, #456

## Issue Metadata

**Labels**: bug, priority:high, area:ui
**Milestone**: v2.0 (due: 2024-02-01)
**Project**: Frontend Roadmap → In Progress

## Referenced Issues

{For each referenced issue}

### Issue #{number}: {title}

- **Status**: Open/Closed
- **Relevance**: Why this is related
- **Key Context**: What we learn from this

## Referenced PRs

{For each referenced PR}

### PR #{number}: {title}

- **Status**: Merged/Open/Closed
- **Files Changed**: List relevant files
- **Review Lessons**: Key feedback from reviews

## Issue Discussion

**Maintainer Clarifications**:

- @maintainer: "Key clarification..."

**Reported Workarounds**:

- User reported: "Workaround description..."

**Reproduction Details**:

- Environment: ...
- Steps: ...
```

## GitHub CLI Commands Reference

```bash
# Full issue details
gh issue view {number} --repo {owner}/{repo} --json title,body,state,labels,assignees,milestone,author,createdAt,comments,linkedPRs

# Just comments
gh issue view {number} --repo {owner}/{repo} --comments

# Search related issues
gh issue list --repo {owner}/{repo} --search "keyword" --state all --limit 10

# Search related PRs
gh pr list --repo {owner}/{repo} --search "keyword" --state all --limit 10

# PR with reviews
gh pr view {number} --repo {owner}/{repo} --json title,body,files,reviews,comments
```
