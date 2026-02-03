# Data Migration Guide

This document describes how to migrate existing run data from the local `runs/` directory to the database via the Pipeline API.

## Prerequisites

1. **API running**: The Pipeline API must be running and accessible
2. **Database ready**: Database migrations must be applied (`pnpm dev:migrate`)
3. **Environment variables**:
   - `PIPELINE_API_URL` - API base URL (default: `http://localhost:3000`)
   - `PIPELINE_API_KEY` - API authentication key (required for non-dry-run)
   - `PIPELINE_AGENT_ID` - Agent identifier (default: `migration-script`)

## What Gets Migrated

For each run directory, the migration script:

1. Reads `ticket.json` to extract:
   - `pageId` → `notion_page_id`
   - `title` → ticket title
   - `taskId` → stored in metadata
   - `description` → stored in metadata

2. Reads `status.json` to extract:
   - `status` → mapped to new state machine states
   - `prUrl` → `github_pr_url`

### Status Mapping

| Old Status   | New State      |
| ------------ | -------------- |
| intake       | INTAKE         |
| research     | RESEARCH       |
| planning     | PLANNING       |
| implementing | IMPLEMENTATION |
| pr-created   | PR_CREATED     |
| done         | DONE           |
| blocked      | BLOCKED        |
| failed       | FAILED         |

## Running the Migration

### 1. Preview Changes (Dry Run)

First, run in dry-run mode to see what will be migrated:

```bash
pnpm migrate:runs --dry-run
```

This outputs each run that would be migrated without making any changes.

### 2. Execute Migration

After reviewing the dry run output:

```bash
# Set required environment variables
export PIPELINE_API_URL=http://localhost:3000
export PIPELINE_API_KEY=your-api-key

# Run the migration
pnpm migrate:runs
```

### 3. Verify Migration

After migration completes:

1. Check the summary output for any failures
2. Query the API to verify tickets exist:
   ```bash
   curl -H "Authorization: Bearer $PIPELINE_API_KEY" \
        $PIPELINE_API_URL/v1/tickets | jq '.tickets | length'
   ```
3. Spot-check a few tickets to verify data integrity

## Error Handling

- The script continues on individual failures
- A summary of all failures is printed at the end
- Exit code is 1 if any migrations failed, 0 otherwise
- Already-existing tickets (by Notion page ID) are skipped

## Rollback Considerations

The migration is additive - it creates new records in the database but does not modify or delete the `runs/` directory.

### If migration needs to be reverted:

1. The original `runs/` data remains intact
2. Database tickets can be deleted manually or via API
3. Re-run migration after fixing issues

### After successful migration:

Archive the runs directory using the provided script:

```bash
./scripts/archive-runs.sh
```

This creates a timestamped backup and can optionally remove the original files.

## Troubleshooting

### "PIPELINE_API_KEY environment variable is required"

Set the API key before running:

```bash
export PIPELINE_API_KEY=your-key-here
```

### "No ticket.json found"

The run directory is missing required data. Check if the directory contains valid JSON files.

### Connection refused

Ensure the API is running:

```bash
pnpm dev:infra  # Start Docker infrastructure
# Then start the API server
```

### Invalid transition errors

These are expected and handled gracefully. They occur when trying to transition a ticket that's already in the target state.
