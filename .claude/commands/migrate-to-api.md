# Migrate Local Runs to Cloud API

Migrates local JSON-based pipeline runs to the Cloud SQL database.

## Usage

Run this command when you have local `runs/` data that needs to be migrated to the API.

## Steps

### 1. Check for local runs

```bash
ls -la runs/
```

If no `runs/` directory or it's empty, you're already on API mode. Skip migration.

### 2. Preview migration (dry run)

```bash
pnpm run migrate:local-to-cloud -- --dry-run
```

Review the output. It shows what would be migrated without making changes.

### 3. Set up environment

```bash
source ~/.secrets  # Should set DATABASE_URL
```

Verify:

```bash
echo $DATABASE_URL  # Should show postgresql://...
```

### 4. Run migration

```bash
pnpm run migrate:local-to-cloud
```

### 5. Validate

```bash
pnpm run migrate:validate
```

All runs should show as "valid".

### 6. Update environment for API mode

Add to `~/.bashrc` or `~/.zshrc`:

```bash
export PIPELINE_API_URL="https://api-gateway-856475788601.us-central1.run.app"
export AGENT_ID="$(hostname)"
```

### 7. Archive local runs

```bash
mv runs/ runs-archive-$(date +%Y%m%d)/
```

## If Something Goes Wrong

### Rollback a specific run

```bash
pnpm run migrate:rollback abc123
```

### Rollback all migrated data

```bash
pnpm run migrate:rollback -- --all
```

### Re-migrate with force

```bash
pnpm run migrate:local-to-cloud -- --force
```

## See Also

- [Full migration guide](../docs/migration-from-json.md)
- [Migration scripts README](../scripts/migrate/README.md)
