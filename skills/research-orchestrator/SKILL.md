---
name: research-orchestrator
description: Orchestrates parallel research subagents to gather context for a ticket. Use after ticket-intake completes and ticket.json exists.
---

# Research Orchestrator

Dispatches parallel research subagents to gather comprehensive context for implementing a ticket, then compiles findings into a research report.

**Supports both Notion and GitHub source tickets** - loads source-specific strategies for conditional research dispatch.

## Configuration

```bash
# Uses PIPELINE_DIR env var with fallback
PIPELINE_DIR="${PIPELINE_DIR:-$HOME/repos/ticket-to-pr-pipeline}"
RUNS_DIR="$PIPELINE_DIR/runs"
```

## Prerequisites

- `ticket-intake` completed - `$RUNS_DIR/{ticket-id}/ticket.json` exists
- `gh` CLI authenticated for GitHub research
- Notion MCP connected (for Notion-sourced tickets)

## Quick Start

1. Load ticket data from run directory
2. **Detect source type** from `ticket.json`
3. **Load source-specific strategy** for conditional dispatch
4. Dispatch universal + source-specific subagents in parallel
5. Compile results into research report
6. Update status and prompt for human review

## Workflow

### Step 1: Load Ticket Data

Read `ticket.json` from the current run directory:

```
$RUNS_DIR/{ticket-id}/ticket.json
```

Extract core fields:
- `source` - **Critical**: "notion" or "github"
- `title` - Ticket title
- `description` - Full description
- Source-specific fields (see Step 2)

Generate keywords from title and description for search queries.

### Step 2: Load Source Strategy

Based on `ticket.json.source`, load the appropriate strategy:

| Source | Strategy File                    | Conditional Research              |
| ------ | -------------------------------- | --------------------------------- |
| notion | `source-strategies/notion.md`    | Slack threads, Notion related pages |
| github | `source-strategies/github.md`    | Dosu analysis, issue metadata, referenced issues/PRs |

**Notion-specific fields to check:**
- `slackLink` - Slack thread URL
- `relatedTasks` - Linked Notion pages

**GitHub-specific fields to check:**
- `dosuComment` - Dosu bot analysis
- `referencedIssues` - Issues mentioned in body/comments
- `referencedPRs` - PRs mentioned in body/comments
- `labels` - Issue labels for metadata analysis

### Step 3: Determine Research Scope

**Universal research (always dispatch):**

| Subagent           | Purpose                          | Prompt Template              |
| ------------------ | -------------------------------- | ---------------------------- |
| git-history        | Commits, blame, file history     | `prompts/research/git-history.md` |
| github-prs-issues  | Related PRs and issues           | `prompts/research/github-prs-issues.md` |
| codebase-analysis  | Patterns and affected files      | `prompts/research/codebase-analysis.md` |

**Notion-conditional research:**

| Subagent       | Condition                  | Prompt Template                    |
| -------------- | -------------------------- | ---------------------------------- |
| slack-thread   | `slackLink` exists         | `prompts/research/slack-thread.md` |
| notion-related | `relatedTasks` has entries | `prompts/research/notion-related.md` |

**GitHub-conditional research:**

| Subagent              | Condition                    | Prompt Template                         |
| --------------------- | ---------------------------- | --------------------------------------- |
| dosu-analysis         | `dosuComment` exists         | `prompts/research/dosu-analysis.md`     |
| github-issue-metadata | Always for GitHub            | `prompts/research/github-issue-metadata.md` |
| referenced-items      | `referencedIssues/PRs` exist | `prompts/research/github-prs-issues.md` |

**Optional for both:**

| Subagent          | Condition                              |
| ----------------- | -------------------------------------- |
| external-research | New patterns/libraries/technologies    |

### Step 4: Handle Source-Specific Context

**For Notion tickets with Slack link:**

```
📋 This ticket has a linked Slack thread:
   {slackLink}

Please copy and paste the thread content, or type "skip" to continue without it.
```

Wait for user input before proceeding.

**For GitHub tickets:**

No manual input typically required - all data accessible via `gh` CLI.

### Step 5: Dispatch Subagents

Use Task tool to dispatch each research area in parallel.

**Target repository:**
The repository being worked on. Read from `ticket.json` or the current working directory.

**Prompt templates location:**

```
$PIPELINE_DIR/prompts/research/
```

**Template variables to fill:**

- `{{TICKET_TITLE}}` - From ticket.json
- `{{TICKET_DESCRIPTION}}` - From ticket.json
- `{{KEYWORDS}}` - Extracted from title/description
- `{{AFFECTED_FILES}}` - Estimated from description or Dosu analysis or "TBD"
- `{{SOURCE}}` - "notion" or "github"

**Subagent task format:**

```
You are a research subagent for the ticket-to-PR pipeline.

TICKET: {title}
SOURCE: {source}
DESCRIPTION: {description}
KEYWORDS: {keywords}
AFFECTED FILES: {affected_files}

YOUR TASK: {content from prompt template or inline task description}

REPOSITORY: {target repository path from ticket.json or current working directory}

OUTPUT FORMAT: {format section from prompt template}

When complete, return your findings in the specified format. Be thorough but concise.
```

### Step 6: Compile Research Report

Wait for all subagents to complete. If a subagent fails, note the failure but continue with others.

Create `research-report.md` in the run directory:

```markdown
# Research Report: {Ticket Title}

**Ticket ID:** {id}
**Source:** {notion | github}
**Generated:** {timestamp}

## Summary

- **Key findings:** [overview of most important discoveries]
- **Affected files:** [list of files identified]
- **Recommended reviewers:** [based on git blame/PR history]
- **Risk areas:** [potential challenges identified]

## Git History Findings

{git-history subagent output}

## GitHub PRs & Issues

{github-prs-issues subagent output}

## Codebase Analysis

{codebase-analysis subagent output}

## External Research

{external-research subagent output if dispatched, otherwise "Not applicable"}

---

## Source-Specific Research

{Include sections based on source type - see source-strategies/*.md}

### For Notion:
## Slack Context
## Notion Related Pages

### For GitHub:
## Dosu Bot Analysis
## Issue Metadata
## Referenced Issues
## Referenced PRs
## Issue Discussion

---

## Research Failures

{List any subagents that failed and why, or "None - all research completed successfully"}

## Next Steps

Based on this research, recommended approach for planning phase:

1. {recommendation 1}
2. {recommendation 2}
3. {recommendation 3}
```

### Step 7: Update Status

Update `status.json` in run directory:

```json
{
  "status": "planning",
  "lastUpdated": "{timestamp}",
  "researchCompletedAt": "{timestamp}"
}
```

### Step 8: Output Summary

Print summary for human:

```markdown
## Research Complete

**Ticket:** {title}
**Source:** {notion | github}
**Research Report:** {path to research-report.md}

### Findings Summary

- {key finding 1}
- {key finding 2}
- {key finding 3}

### Affected Files Identified

- {file 1}
- {file 2}

### Recommended Reviewers

- @{reviewer1} - {reason}
- @{reviewer2} - {reason}

---

📋 **Human Review Required**

Please review the research report before continuing:
{path to research-report.md}

When ready, load the `plan-generator` skill to begin planning.
```

## Error Handling

### Missing Source Field

```
❌ ticket.json missing 'source' field.

This may be a legacy ticket.json format. Please re-run ticket-intake
with the latest skill version.
```

### Unknown Source Type

```
❌ Unknown source type: "{source}"

Supported sources: notion, github

Check ticket.json for correct source field.
```

### Subagent Failure

```
⚠️ {subagent-name} research failed:
{error message}

Continuing with remaining research...
```

Note failure in research report but don't block other subagents.

### Missing ticket.json

```
❌ ticket.json not found in run directory.

Expected location: $RUNS_DIR/{ticket-id}/ticket.json

Please run ticket-intake first.
```

## API Mode

When `PIPELINE_API_URL` is set, the orchestrator operates in distributed API mode instead of reading local files.

### Environment Variables

```bash
PIPELINE_API_URL="http://localhost:3000"  # API endpoint (presence enables API mode)
AGENT_ID="research-orchestrator"          # Identifies this agent in API calls
```

### Getting Ticket Data

Instead of reading `ticket.json` from disk, use `PipelineClient`:

```typescript
import { PipelineClient, PipelineAPIError } from '@pipeline/client';

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL ?? 'http://localhost:3000',
  agentId: process.env.AGENT_ID ?? 'research-orchestrator',
});

// Get ticket by ID
const ticket = await client.getTicket(ticketId);

// Or find by Notion page ID
const ticket = await client.findByNotionId(notionPageId);
```

### State Transitions

Transition the ticket to RESEARCH state when starting:

```typescript
await client.transitionState(ticketId, 'RESEARCH', 'Starting research orchestration');
```

### Error Handling

```typescript
import { PipelineAPIError } from '@pipeline/client';

try {
  const ticket = await client.getTicket(ticketId);
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`);
    // Handle specific status codes (404 = not found, 409 = invalid transition, etc.)
  }
  throw error;
}
```

### Working Artifacts

The research report (`research-report.md`) is still saved locally as a working artifact. Only ticket data and state transitions use the API.

### Mode Detection

The orchestrator automatically detects which mode to use:

```typescript
const useApiMode = !!process.env.PIPELINE_API_URL;

if (useApiMode) {
  // Use PipelineClient for ticket data
} else {
  // Read from local $RUNS_DIR/{ticket-id}/ticket.json
}
```

This maintains backward compatibility with local-only workflows.

## Notes

- Focus on actionable context, not exhaustive documentation
- Human checkpoint after research is critical - do not auto-continue to planning
- Failed subagents should not block the overall process
- Research report should be comprehensive but scannable
- Source-specific strategies allow tailored research without code duplication
