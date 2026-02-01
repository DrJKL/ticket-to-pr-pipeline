# GitHub Issue Metadata Research Subagent

## Objective

Analyze GitHub issue metadata (labels, milestone, project board, author history) to extract priority signals, deadlines, and organizational context.

## Input Context

```
Ticket: {{TICKET_TITLE}}
Issue Number: {{ISSUE_NUMBER}}
Repository: {{REPOSITORY}}
Labels: {{LABELS}}
```

## Research Tasks

### 1. Label Analysis

```bash
# Get full issue details with labels
gh issue view {{ISSUE_NUMBER}} --repo {{REPOSITORY}} --json labels,milestone,projectItems
```

Categorize labels:

| Category     | Example Labels                           | Extract           |
| ------------ | ---------------------------------------- | ----------------- |
| Priority     | P0, P1, priority:high, urgent, critical  | Priority level    |
| Area         | area:ui, frontend, backend, api          | Affected area     |
| Type         | bug, feature, enhancement, docs          | Work type         |
| Status       | needs-triage, ready, in-progress         | Current state     |
| Complexity   | good-first-issue, complex, large         | Effort estimate   |
| Platform     | windows, linux, macos, browser           | Target platform   |

### 2. Milestone Context

```bash
# Get milestone details if present
gh api repos/{{OWNER}}/{{REPO}}/milestones --jq '.[] | select(.title == "{{MILESTONE}}")'
```

Extract:
- Due date
- Milestone description/goals
- Other issues in milestone
- Completion percentage

### 3. Project Board Status

```bash
# Check project item status
gh issue view {{ISSUE_NUMBER}} --repo {{REPOSITORY}} --json projectItems
```

Extract:
- Which project(s) the issue is in
- Current column/status
- Custom field values

### 4. Author Analysis

```bash
# Get author's other issues
gh issue list --repo {{REPOSITORY}} --author {{AUTHOR}} --state all --limit 10

# Check if author is maintainer
gh api repos/{{OWNER}}/{{REPO}}/collaborators/{{AUTHOR}}/permission 2>/dev/null || echo "Not a collaborator"
```

Determine:
- Is author a maintainer/collaborator?
- Author's issue history quality
- Response expectations

### 5. Issue Timeline

```bash
# Get issue timeline events
gh api repos/{{OWNER}}/{{REPO}}/issues/{{ISSUE_NUMBER}}/timeline
```

Check for:
- Assignments/unassignments
- Label changes
- Milestone additions
- Cross-references
- Review requests

## Output Format

```markdown
## GitHub Issue Metadata Report

### Priority Assessment

**Inferred Priority**: {{CRITICAL|HIGH|MEDIUM|LOW}}

**Signals**:
- Labels: {priority-related labels found}
- Milestone urgency: {if has milestone with near deadline}
- Author type: {maintainer issues may be higher priority}
- Age: {old issues may indicate lower priority or difficulty}

### Labels Breakdown

| Category   | Labels Found          | Implication                    |
| ---------- | --------------------- | ------------------------------ |
| Priority   | {labels}              | {what this means}              |
| Area       | {labels}              | {affected components}          |
| Type       | {labels}              | {bug fix / feature / etc}      |
| Complexity | {labels}              | {effort expectation}           |

### Milestone Context

**Milestone**: {milestone name or "None"}
**Due Date**: {date or "N/A"}
**Description**: {milestone goals}
**Progress**: {X of Y issues closed}

**Implications**:
- {deadline pressure if any}
- {related issues to coordinate with}

### Project Board Status

**Project**: {project name or "None"}
**Status/Column**: {current status}
**Custom Fields**: 
- {field}: {value}

### Author Context

**Author**: @{{AUTHOR}}
**Role**: {Maintainer / Collaborator / External Contributor}
**Issue History**: {X issues, Y% closed}
**Communication Style**: {based on issue description quality}

### Timeline Highlights

- {date}: {significant event}
- {date}: {significant event}

### Organizational Context

**Team/Owner**: {if determinable from labels or project}
**Dependencies**: {other issues blocking or blocked by this}
**Stakeholders**: {people who have engaged with this issue}

### Recommendations

- **Priority handling**: {how urgent based on metadata}
- **Coordination needed**: {who to loop in based on labels/project}
- **Deadline awareness**: {if milestone has deadline}
- **Scope expectations**: {based on complexity labels}
```

## Success Criteria

- Clear priority assessment from available signals
- Milestone deadlines identified if present
- Project board context extracted
- Author credibility/role understood
- Actionable organizational context provided
