# Ticket Schema

Common schema for normalized ticket data across all sources.

## ticket.json Schema

```json
{
  // Required fields (all sources)
  "id": "string",           // Unique identifier (short form)
  "url": "string",          // Original URL
  "source": "notion | github",  // Source type
  "title": "string",        // Ticket title
  "description": "string",  // Full description/body
  "fetchedAt": "ISO8601",   // When ticket was fetched
  
  // Common optional fields
  "status": "string",       // Current status
  "assignee": "string",     // Assigned user
  "priority": "string",     // Priority level
  "area": "string",         // Category/area
  "labels": ["string"],     // Tags/labels
  "acceptanceCriteria": ["string"],  // List of AC items
  
  // Source-specific fields (see providers)
  // Notion: notionPageId, slackLink, relatedTasks, notionWrites
  // GitHub: githubOwner, githubRepo, githubIssueNumber, linkedPRs, dosuComment, referencedIssues
}
```

## status.json Schema

```json
{
  "ticketId": "string",
  "ticketUrl": "string",
  "source": "notion | github",
  "status": "research | planning | implementation | review | qa | done",
  "startedAt": "ISO8601",
  "lastUpdated": "ISO8601",
  
  // Optional phase timestamps
  "researchCompletedAt": "ISO8601",
  "planningCompletedAt": "ISO8601",
  "implementationCompletedAt": "ISO8601",
  
  // Source-specific write logs
  "notionWrites": [],   // For Notion source
  "githubWrites": []    // For GitHub source
}
```

## Priority Normalization

All sources should normalize to these values:

| Normalized | Description                    |
| ---------- | ------------------------------ |
| Critical   | Production down, security      |
| High       | Blocking work, urgent          |
| Medium     | Normal priority (default)      |
| Low        | Nice to have, backlog          |

## Status Normalization

Pipeline tracks these statuses internally:

| Status         | Description                    |
| -------------- | ------------------------------ |
| research       | Gathering context              |
| planning       | Creating implementation plan   |
| implementation | Writing code                   |
| review         | Code review in progress        |
| qa             | Quality assurance              |
| done           | PR merged or completed         |

## ID Generation

Generate short IDs for run directories:

- **Notion**: First 8 characters of page ID
- **GitHub**: `gh-{owner}-{repo}-{issue_number}` (sanitized)

Examples:
- Notion: `abc12345`
- GitHub: `gh-comfy-org-frontend-123`
