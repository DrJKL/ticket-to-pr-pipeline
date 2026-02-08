---
name: research-orchestrator
description: Orchestrates parallel research subagents to gather context for a ticket. Use after ticket-intake completes.
---

# Research Orchestrator

Dispatches parallel research subagents to gather comprehensive context for implementing a ticket, then compiles findings into a research report.

**Supports both Notion and GitHub source tickets** - loads source-specific strategies for conditional research dispatch.

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

**Defaults (no setup required):**

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

**For write operations** (transitions), set:

```bash
export PIPELINE_API_KEY="..."  # Get from GCP Secret Manager or ask admin
```

**Local directory for working artifacts:**

```bash
PIPELINE_DIR="${PIPELINE_DIR:-$HOME/repos/ticket-to-pr-pipeline}"
```

## Prerequisites

- `ticket-intake` completed - ticket exists in API
- `gh` CLI authenticated for GitHub research
- Notion MCP connected (for Notion-sourced tickets)

## Quick Start

1. Get ticket data via public API
2. Transition to RESEARCH state (requires API key)
3. **Detect source type** from ticket data
4. **Load source-specific strategy** for conditional dispatch
5. Dispatch universal + source-specific subagents in parallel
6. Compile results into research report (saved locally)
7. Transition state and prompt for human review

## Workflow

### Step 0: Verify Pipeline Ticket Exists

Before proceeding, confirm a ticket exists in the pipeline API. If not, run `ticket-intake` first.

```typescript
const ticket = await client.getTicket(ticketId)
if (!ticket) {
  throw new Error('❌ No pipeline ticket found. Run ticket-intake first to register this ticket in the pipeline API.')
}
```

If no `ticketId` is available, search by Notion page ID or list recent tickets:

```typescript
const ticket = await client.findByNotionId(notionPageId)
if (!ticket) {
  console.error('❌ No pipeline ticket found for this Notion page. Run ticket-intake first.')
  process.exit(1)
}
const ticketId = ticket.id
```

### Step 1: Load Ticket Data

Get ticket data via the public API (no auth required):

```typescript
const API_URL = process.env.PIPELINE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app'

// Get ticket by ID
const response = await fetch(`${API_URL}/public/tickets/${ticketId}`)
const ticket = await response.json()

// Or list all tickets to find by Notion page ID
const listResponse = await fetch(`${API_URL}/public/tickets`)
const { tickets } = await listResponse.json()
const ticket = tickets.find((t) => t.notion_page_id === notionPageId)
```

Extract core fields:

- `source` - **Critical**: "notion" or "github"
- `title` - Ticket title
- `description` - Full description
- Source-specific fields (see Step 2)

Generate keywords from title and description for search queries.

### Step 2: Load Source Strategy

Based on `ticket.source` from the API, load the appropriate strategy:

| Source | Strategy File                 | Conditional Research                                 |
| ------ | ----------------------------- | ---------------------------------------------------- |
| notion | `source-strategies/notion.md` | Slack threads, Notion related pages                  |
| github | `source-strategies/github.md` | Dosu analysis, issue metadata, referenced issues/PRs |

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

| Subagent          | Purpose                      | Prompt Template                         |
| ----------------- | ---------------------------- | --------------------------------------- |
| git-history       | Commits, blame, file history | `prompts/research/git-history.md`       |
| github-prs-issues | Related PRs and issues       | `prompts/research/github-prs-issues.md` |
| codebase-analysis | Patterns and affected files  | `prompts/research/codebase-analysis.md` |

**Notion-conditional research:**

| Subagent       | Condition                  | Prompt Template                      |
| -------------- | -------------------------- | ------------------------------------ |
| slack-thread   | `slackLink` exists         | `prompts/research/slack-thread.md`   |
| notion-related | `relatedTasks` has entries | `prompts/research/notion-related.md` |

**GitHub-conditional research:**

| Subagent              | Condition                    | Prompt Template                             |
| --------------------- | ---------------------------- | ------------------------------------------- |
| dosu-analysis         | `dosuComment` exists         | `prompts/research/dosu-analysis.md`         |
| github-issue-metadata | Always for GitHub            | `prompts/research/github-issue-metadata.md` |
| referenced-items      | `referencedIssues/PRs` exist | `prompts/research/github-prs-issues.md`     |

**Optional for both:**

| Subagent          | Condition                           |
| ----------------- | ----------------------------------- |
| external-research | New patterns/libraries/technologies |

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
The repository being worked on. Read from ticket data via API or the current working directory.

**Prompt templates location:**

```
$PIPELINE_DIR/prompts/research/
```

**Template variables to fill:**

- `{{TICKET_TITLE}}` - From ticket data (via API)
- `{{TICKET_DESCRIPTION}}` - From ticket data (via API)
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

REPOSITORY: {target repository path from ticket data or current working directory}

OUTPUT FORMAT: {format section from prompt template}

When complete, return your findings in the specified format. Be thorough but concise.
```

### Step 6: Compile Research Report

Wait for all subagents to complete. If a subagent fails, note the failure but continue with others.

Create `research-report.md` as a local working artifact:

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

{Include sections based on source type - see source-strategies/\*.md}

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

### Step 7: Transition State

Transition the ticket to PLANNING state via the API:

```typescript
await client.transitionState(ticketId, 'PLANNING', 'Research complete, ready for planning')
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

### Missing Configuration

```
❌ Missing required environment variables.

PIPELINE_API_KEY must be set for write operations. Get it from GCP Secret Manager or ask admin.
```

### Unknown Source Type

```
❌ Unknown source type: "{source}"

Supported sources: notion, github
```

### API Errors

```typescript
import { PipelineAPIError } from '@pipeline/client'

try {
  const ticket = await client.getTicket(ticketId)
} catch (error) {
  if (error instanceof PipelineAPIError) {
    console.error(`API Error ${error.status}: ${error.message}`)
    // Handle specific status codes (404 = not found, 409 = invalid transition, etc.)
  }
  throw error
}
```

### Subagent Failure

```
⚠️ {subagent-name} research failed:
{error message}

Continuing with remaining research...
```

Note failure in research report but don't block other subagents.

### Ticket Not Found

```
❌ Ticket not found in API.

Ensure ticket-intake has been run for this ticket.
```

## Working Artifacts

The research report (`research-report.md`) is saved locally as a working artifact. Only ticket data and state transitions use the API.

## Notes

- Focus on actionable context, not exhaustive documentation
- Human checkpoint after research is critical - do not auto-continue to planning
- Failed subagents should not block the overall process
- Research report should be comprehensive but scannable
- Source-specific strategies allow tailored research without code duplication
