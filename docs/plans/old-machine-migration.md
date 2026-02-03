# Old Machine Migration Plan: JSON to Cloud API

**Created:** 2026-02-03  
**Status:** Draft  
**Approach:** Same-day SSH migration from central laptop

## Overview

Migrate all machines using local JSON-based pipeline storage (`runs/` directory) to the centralized Cloud SQL API in a single session via SSH from the laptop.

### Goals

1. **Data Preservation**: Migrate all existing run data without loss
2. **Single Session**: Complete all machines in one sitting
3. **Validation**: Verify all data migrated correctly immediately
4. **Rollback Capability**: Maintain ability to revert if issues arise

### Non-Goals

- Modifying the migration scripts (already complete)
- Changing the Cloud API schema
- Supporting hybrid mode long-term

---

## Target Machines

| Machine | SSH Access | Local Run Count |
|---------|------------|-----------------|
| `cbyrne-desktop` | `ssh desktop` | 15 runs |
| `worker-1` | `ssh worker-1` | TBD |
| `worker-2` | `ssh worker-2` | TBD |

### Discovery Command (run on each machine)

```bash
cd ~/repos/ticket-to-pr-pipeline && find runs/ -name "ticket.json" | wc -l
```

---

## Pre-Migration Checklist

- [ ] Ensure SSH access to all machines from laptop
- [ ] Verify `~/.secrets` has `PIPELINE_API_URL` and `DATABASE_URL` on laptop
- [ ] Confirm Cloud SQL is accessible: `pnpm run dev:migrate`
- [ ] Take database backup:
  ```bash
  gcloud sql backups create --instance=pipeline-db --description="pre-migration-backup"
  ```

---

## Migration Checklist

### For Each Machine (via SSH)

```bash
ssh <machine>
cd ~/repos/ticket-to-pr-pipeline
source ~/.secrets

# 1. Check local runs
find runs/ -name "ticket.json" | wc -l

# 2. Dry run
pnpm run migrate:local-to-cloud -- --dry-run

# 3. Execute migration
pnpm run migrate:local-to-cloud 2>&1 | tee ~/migration-output.log

# 4. Validate immediately
pnpm run migrate:validate -- --verbose

# 5. If validation passes, archive local runs
mv runs/ runs-archive-$(date +%Y%m%d)/
mkdir runs && touch runs/.gitkeep

# 6. Update environment (add to ~/.secrets if not present)
echo 'export PIPELINE_API_URL="https://api-gateway-856475788601.us-central1.run.app"' >> ~/.secrets
echo 'export AGENT_ID="$(hostname)"' >> ~/.secrets
```

### Machine Progress

| Machine | Migrated | Validated | Archived |
|---------|----------|-----------|----------|
| `cbyrne-desktop` | ⏳ | ⏳ | ⏳ |
| `worker-1` | ⏳ | ⏳ | ⏳ |
| `worker-2` | ⏳ | ⏳ | ⏳ |

---

## Validation

Run on laptop after all machines complete:

```bash
# Total ticket count in Cloud SQL
psql $DATABASE_URL -c "SELECT COUNT(*) FROM tickets WHERE metadata->>'migratedFrom' = 'runs-directory'"

# Spot check: pick 3 random tickets and verify title, state, PR URL
```

### Expected Validation Output

```
============================================================
Validation Summary
============================================================
Total:   15
Valid:   15
Invalid: 0
```

---

## Rollback Procedure

If migration fails on any machine:

```bash
# Dry run first
pnpm run migrate:rollback -- --dry-run --all

# Execute rollback
pnpm run migrate:rollback -- --all

# Verify
psql $DATABASE_URL -c "SELECT COUNT(*) FROM tickets WHERE metadata->>'migratedFrom' = 'runs-directory'"
# Should return 0
```

### Rollback Single Ticket

```bash
pnpm run migrate:rollback <run-id>
```

---

## Post-Migration

- [ ] All machines show validation pass
- [ ] Pipeline-tracker skill reads from API on all machines
- [ ] Local `runs/` directories archived on all machines
- [ ] Update docs to remove local JSON references

---

## Commands Reference

```bash
# Dry run migration
pnpm run migrate:local-to-cloud -- --dry-run

# Execute migration
pnpm run migrate:local-to-cloud

# Force re-migrate (overwrites existing)
pnpm run migrate:local-to-cloud -- --force

# Validate migration
pnpm run migrate:validate
pnpm run migrate:validate -- --verbose

# Rollback
pnpm run migrate:rollback -- --dry-run --all
pnpm run migrate:rollback -- --all
pnpm run migrate:rollback <run-id>
```

---

## Related Documents

- [Migration Guide](../migration-from-json.md)
- [Migration Scripts README](../../scripts/migrate/README.md)
- [State Management](../state-management.md)
- [API Design](../api-first-design.md)
