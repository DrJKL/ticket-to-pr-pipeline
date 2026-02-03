# Migrating from JSON to Cloud API

This guide explains how to migrate from the old local JSON-based pipeline to the new Cloud API.

## Background

**Old system:** Each machine stored pipeline state in `runs/{ticket-id}/ticket.json` and `status.json`

**New system:** All state is stored in Cloud SQL via the Pipeline API at `https://api-gateway-856475788601.us-central1.run.app`

## Migration Options

### Option 1: Central Migration (Recommended)

Old machines push their `runs/` directory to a shared location. Migration is done once, centrally.

**For users on old machines:**

```bash
# 1. Tar up your runs directory
cd ~/repos/ticket-to-pr-pipeline
tar -czf runs-$(hostname)-$(date +%Y%m%d).tar.gz runs/

# 2. Upload to shared location (e.g., Google Drive, S3, or just commit to a branch)
# Option A: Push to a branch
git checkout -b migrate/runs-$(hostname)
git add runs/
git commit -m "chore: export runs from $(hostname) for migration"
git push origin migrate/runs-$(hostname)

# Option B: Upload somewhere and share the link
```

**For the person doing central migration:**

```bash
# 1. Collect all runs directories
mkdir -p /tmp/all-runs
# Extract each tarball into /tmp/all-runs/

# 2. Merge into the main runs/ directory (or migrate from each)
cp -r /tmp/all-runs/*/runs/* runs/

# 3. Run migration
source ~/.secrets
pnpm run migrate:local-to-cloud -- --dry-run  # Preview first
pnpm run migrate:local-to-cloud               # Migrate all

# 4. Validate
pnpm run migrate:validate

# 5. Clean up branches
git branch -D migrate/runs-*
```

### Option 2: Self-Migration

Each machine runs the migration script directly.

```bash
# 1. Pull latest code
cd ~/repos/ticket-to-pr-pipeline
git pull origin main

# 2. Install dependencies
pnpm install

# 3. Set environment variables
export DATABASE_URL="postgresql://..."  # Get from ~/.secrets or team
export PIPELINE_API_URL="https://api-gateway-856475788601.us-central1.run.app"

# 4. Run migration
pnpm run migrate:local-to-cloud -- --dry-run  # Preview
pnpm run migrate:local-to-cloud               # Migrate

# 5. Validate
pnpm run migrate:validate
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
