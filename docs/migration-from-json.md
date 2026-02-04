# Migrating from JSON to Cloud API

This guide explains how to migrate from the old local JSON-based pipeline to the new Cloud API.

## Background

**Old system:** Each machine stored pipeline state in `runs/{ticket-id}/ticket.json` and `status.json`

**New system:** All state is stored in Cloud SQL via the Pipeline API at `https://api-gateway-856475788601.us-central1.run.app`

## Prerequisites

The **central machine** (where you run the migration) needs:

- `DATABASE_URL` in `~/.secrets` — Cloud SQL connection string
- `gcloud auth` configured for the project
- Latest code: `git pull origin main && pnpm install`

Remote machines only need SSH access to the central machine.

## Migration Steps (SCP Approach)

### Step 1: Collect Files from Each Remote Machine

On each remote machine, tar up the runs directory:

```bash
cd ~/repos/ticket-to-pr-pipeline
tar -czf pipeline-runs-$(hostname).tar.gz runs/
```

### Step 2: SCP to Central Machine

From each remote machine, transfer the archive:

```bash
scp pipeline-runs-*.tar.gz central-machine:~/ticket-pipeline-migrations/
```

Or from the central machine, pull from each remote:

```bash
mkdir -p ~/ticket-pipeline-migrations
scp remote-machine-1:~/repos/ticket-to-pr-pipeline/pipeline-runs-*.tar.gz ~/ticket-pipeline-migrations/
scp remote-machine-2:~/repos/ticket-to-pr-pipeline/pipeline-runs-*.tar.gz ~/ticket-pipeline-migrations/
```

### Step 3: Extract and Merge on Central Machine

```bash
cd ~/ticket-pipeline-migrations

# Extract all archives
for f in pipeline-runs-*.tar.gz; do
  mkdir -p "${f%.tar.gz}"
  tar -xzf "$f" -C "${f%.tar.gz}"
done

# Merge all runs into a single directory
mkdir -p all-runs
for d in pipeline-runs-*/runs/*; do
  cp -rn "$d" all-runs/
done

echo "Collected $(ls all-runs | wc -l) runs from all machines"
```

### Step 4: Run Migration

```bash
cd ~/repos/ticket-to-pr-pipeline
source ~/.secrets

# Copy merged runs to local runs directory (or symlink)
cp -rn ~/ticket-pipeline-migrations/all-runs/* runs/

# Preview first
pnpm run migrate:local-to-cloud -- --dry-run

# Execute migration
pnpm run migrate:local-to-cloud

# Validate
pnpm run migrate:validate
```

## Validation

After migration, verify:

```bash
# Check ticket count in database
pnpm run migrate:validate

# Test API access
curl -s "$PIPELINE_API_URL/tickets" | jq '.count'
```

## After Migration

### Update Your Environment

Add to your shell profile (`~/.bashrc`, `~/.zshrc`):

```bash
export PIPELINE_API_URL="https://api-gateway-856475788601.us-central1.run.app"
export AGENT_ID="$(hostname)"  # Or a unique identifier
```

### Verify Skills Work

Test that skills can read from the API:

```bash
# Load pipeline-tracker skill and run 'status' command
# Should show tickets from Cloud SQL, not local JSON
```

### Archive Local Runs (Optional)

Once migration is validated:

```bash
# Archive
mv runs/ runs-archive-$(date +%Y%m%d)/

# Or delete if you're confident
rm -rf runs/
```

## Troubleshooting

### "No Notion page ID found"

The ticket must have a Notion page ID or GitHub issue URL. Check your `ticket.json`:

```bash
cat runs/abc123/ticket.json | jq '.pageId, .notionPageId, .url'
```

### "Already exists" (skipped)

The ticket was already migrated. Use `--force` to re-migrate:

```bash
pnpm run migrate:local-to-cloud -- --force
```

### Database connection errors

Ensure you have the correct `DATABASE_URL`:

```bash
source ~/.secrets
echo $DATABASE_URL  # Should show postgresql://...
```

## Timeline

1. **Week 1:** Collect runs from all old machines (Option 1) or notify users to self-migrate (Option 2)
2. **Week 2:** Run central migration and validate
3. **Week 3:** Verify all machines are using API mode
4. **Week 4:** Archive/delete local runs directories

## Questions?

Reach out in Slack or open an issue.
