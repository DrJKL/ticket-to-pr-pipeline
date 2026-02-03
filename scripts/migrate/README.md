# Data Migration Scripts

Scripts to migrate existing local JSON-based pipeline data to Cloud SQL.

## Prerequisites

1. **Database Setup**: Ensure Cloud SQL is running and migrations are applied:

   ```bash
   pnpm run dev:infra      # Start local database
   pnpm run dev:migrate    # Apply schema migrations
   ```

2. **Environment Variables**:
   ```bash
   export DATABASE_URL="postgresql://user:password@host:port/database"
   ```

## Scripts

### migrate-local-to-cloud

Migrates local run data from `runs/` directory to Cloud SQL.

```bash
# Dry run - preview what would be migrated (no DB connection required)
pnpm run migrate:local-to-cloud -- --dry-run

# Migrate all runs
pnpm run migrate:local-to-cloud

# Migrate a specific run
pnpm run migrate:local-to-cloud 2cd6d73d

# Force re-migration (delete existing and re-insert)
pnpm run migrate:local-to-cloud -- --force
```

**Features:**

- Reads `ticket.json` and `status.json` from each run directory
- Transforms local status to Cloud SQL state (e.g., `pr-created` → `PR_CREATED`)
- Preserves metadata including original run ID, PR info, and timestamps
- Creates state history records for audit trail
- Idempotent: skips already-migrated tickets (use `--force` to re-migrate)
- Transactional: all-or-nothing migration

### validate-migration

Validates that local data matches Cloud SQL records.

```bash
# Validate all runs
pnpm run migrate:validate

# Validate with verbose output
pnpm run migrate:validate -- --verbose

# Validate a specific run
pnpm run migrate:validate 2cd6d73d
```

**Checks:**

- Ticket exists in Cloud SQL
- Title matches
- State matches (accounting for status mapping)
- PR URL and number match
- Metadata contains originalRunId

### rollback-migration

Removes migrated data from Cloud SQL.

```bash
# Dry run - preview what would be deleted
pnpm run migrate:rollback -- --dry-run --all

# Roll back all migrated tickets
pnpm run migrate:rollback -- --all

# Roll back a specific run
pnpm run migrate:rollback 2cd6d73d
```

**Safety:**

- Only deletes tickets with `metadata.migratedFrom = 'runs-directory'`
- Cascades to state_history via foreign key
- Transactional: all-or-nothing rollback

## Status Mapping

| Local Status | Cloud SQL State |
| ------------ | --------------- |
| intake       | INTAKE          |
| research     | RESEARCH        |
| planning     | PLANNING        |
| implementing | IMPLEMENTATION  |
| pr-created   | PR_CREATED      |
| done         | DONE            |
| blocked      | BLOCKED         |
| abandoned    | ABANDONED       |
| failed       | FAILED          |

## Data Transformation

### ticket.json → tickets table

| Local Field                  | Cloud SQL Column | Notes                           |
| ---------------------------- | ---------------- | ------------------------------- |
| pageId, notionPageId, fullId | notion_page_id   | Normalized to UUID format       |
| title                        | title            | Direct copy                     |
| -                            | state            | Derived from status.json        |
| -                            | github_pr_url    | From status.prUrl               |
| -                            | github_pr_number | Extracted from prUrl            |
| -                            | github_repo      | Extracted from prUrl            |
| (various)                    | metadata         | All additional fields preserved |

### State History

Two records created per ticket:

1. Initial INTAKE state
2. Transition to final state (if not INTAKE)

## Troubleshooting

### "No Notion page ID found"

The ticket.json must have one of: `pageId`, `notionPageId`, `fullId`, or a valid Notion URL.

### "Already exists" (skipped)

Ticket already migrated. Use `--force` to re-migrate.

### Database connection errors

Check `DATABASE_URL` is set and the database is reachable.
