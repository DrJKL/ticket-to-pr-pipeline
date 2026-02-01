# Notion Source Strategy - Research Orchestrator

Research dispatch strategy for tickets originating from Notion.

## Notion-Specific Research Areas

These research areas are **only dispatched for Notion tickets**:

### 1. Slack Thread Analysis

**Condition**: `ticket.json` has `slackLink` field

**Action**: Prompt user for thread content, then analyze:

```
📋 This ticket has a linked Slack thread:
   {slackLink}

Please copy and paste the thread content, or type "skip" to continue without it.
```

**Prompt template**: `prompts/research/slack-thread.md`

**Key extractions**:
- Original request/problem statement
- Decisions made in discussion
- Alternative approaches considered
- Action items assigned
- People involved (potential reviewers)

### 2. Notion Related Pages

**Condition**: `ticket.json` has `relatedTasks` array with entries

**Action**: Fetch linked Notion pages via MCP

```
Use Notion:notion-fetch for each related page ID
```

**Prompt template**: `prompts/research/notion-related.md`

**Key extractions**:
- Related ticket context
- Prior decisions
- Dependencies
- Shared acceptance criteria

## Research Dispatch Matrix

| Research Area      | Always | Condition for Notion        |
| ------------------ | ------ | --------------------------- |
| git-history        | ✓      | —                           |
| github-prs-issues  | ✓      | —                           |
| codebase-analysis  | ✓      | —                           |
| slack-thread       | ✗      | `slackLink` exists          |
| notion-related     | ✗      | `relatedTasks` has entries  |
| external-research  | ✗      | New patterns/libraries      |

## Slack URL Handling

Convert Notion's Slack URL format for user:

**Input** (stored in Notion):
```
slackMessage://comfy-organization.slack.com/CHANNEL_ID/THREAD_TS/MESSAGE_TS
```

**Output** (browser-clickable):
```
https://comfy-organization.slack.com/archives/CHANNEL_ID/pMESSAGE_TS_NO_DOT
```

Remove the dot from MESSAGE_TS and prefix with `p`.

## Report Sections

For Notion-sourced tickets, include these sections in `research-report.md`:

```markdown
## Slack Context

{slack-thread subagent output}

**Thread Participants**: @user1, @user2
**Key Decision**: Summary of main decision
**Open Questions**: Any unresolved items

## Notion Related Pages

{notion-related subagent output}

**Linked Tickets**: 
- [Ticket Title](notion-url) - Relationship/context

**Dependencies Identified**: List any blocking or related work
```

## User Prompts

### Slack Thread Prompt

```markdown
📋 **Slack Thread Linked**

This ticket references a Slack discussion:
{converted_slack_url}

**Options:**
1. Paste the thread content below
2. Type "skip" to continue without Slack context
3. Type "later" to be reminded after other research completes

Your choice:
```

### Related Pages Access

```markdown
📋 **Related Notion Pages**

This ticket links to {count} related pages:
{list of page titles}

Fetching content via Notion MCP...
```

If MCP fails:
```markdown
⚠️ Could not fetch related pages automatically.
Please copy relevant content from:
- {page_url_1}
- {page_url_2}
```
