# Old Machine Migration Plan: JSON to Cloud API

**Created:** 2026-02-03  
**Status:** Draft  
**Owner:** TBD

## Overview

This plan outlines the migration of machines still using local JSON-based pipeline storage (`runs/` directory) to the centralized Cloud SQL API. The goal is to consolidate all pipeline state into a single source of truth and deprecate the local JSON approach.

### Goals

1. **Data Preservation**: Migrate all existing run data without loss
2. **Zero Downtime**: Ensure no interruption to active pipeline work
3. **Clear Communication**: Provide users with clear instructions and timeline
4. **Validation**: Verify all data migrated correctly before deprecation
5. **Rollback Capability**: Maintain ability to revert if issues arise

### Non-Goals

- Modifying the migration scripts (already complete)
- Changing the Cloud API schema
- Supporting hybrid mode long-term

---

## Inventory of Known Old Machines

> **Action Required**: Update this list with actual machine names/users before proceeding.

| Machine/User     | Location | Last Activity | Local Run Count | Priority |
| ---------------- | -------- | ------------- | --------------- | -------- |
| `cbyrne-desktop` | Home     | 2026-02-03    | 15 runs         | High     |
| `[PLACEHOLDER]`  | TBD      | TBD           | TBD             | TBD      |
| `[PLACEHOLDER]`  | TBD      | TBD           | TBD             | TBD      |

### Discovery Commands

Run on each suspected machine to identify local runs:

```bash
# Check if runs directory exists and has content
cd ~/repos/ticket-to-pr-pipeline
ls -la runs/ | head -20
find runs/ -name "ticket.json" | wc -l
```

### Current State (from cbyrne workspace)

The current workspace has **15 local runs** in `runs/`:

- `2cd6d73d`, `2ce6d73d`, `2cf6d73d`, `2d86d73d`, `2db6d73d`
- `2e06d73d`, `2e16d73d`, `2e36d73d`, `2e86d73d`, `2ee6d73d`
- `2f56d73d`, `2f86d73d`, `2fa6d73d`, `2fb6d73d`, `gh-comfy-frontend-8467`

---

## Communication Plan

### Phase 1: Announcement (Week 1, Day 1-2)

**Channel**: Slack `#eng-pipeline` + direct messages to known users

**Template Message**:

```
📢 Pipeline Migration: JSON → Cloud API

We're consolidating all pipeline data to Cloud SQL. If you have local runs in
`~/repos/ticket-to-pr-pipeline/runs/`, action is required.

**Timeline:**
- Week 1: Export your runs (instructions below)
- Week 2: Central migration + validation
- Week 3: Switch to API mode
- Week 4: Archive local data

**What you need to do:**
1. Check if you have local runs: `ls runs/`
2. If yes, follow migration guide: docs/migration-from-json.md
3. Questions? Reply here or open an issue.

/cc @[affected-users]
```

### Phase 2: Reminder (Week 1, Day 5)

**Template**:

```
⏰ Reminder: Pipeline migration deadline approaching

If you haven't exported your local runs yet, please do so by EOD Monday.

Quick check: `ls ~/repos/ticket-to-pr-pipeline/runs/`

Need help? Reach out!
```

### Phase 3: Final Notice (Week 2, Day 1)

**Template**:

```
🔔 Final Notice: Migrating pipeline data today

Proceeding with central migration. If your runs weren't exported, they will
not be included. You can still self-migrate after (see docs).

Status will be posted after migration completes.
```

### Phase 4: Completion (Week 2, Day 3)

**Template**:

```
✅ Pipeline migration complete!

Summary:
- Tickets migrated: X
- Tickets skipped (already existed): Y
- Failed: Z (see details if applicable)

**Next steps for everyone:**
1. Update your environment: Add `PIPELINE_API_URL` to ~/.secrets
2. Verify skills work: Run `status` command in pipeline-tracker
3. Archive your local runs/ directory

Full details: docs/migration-from-json.md#after-migration
```

---

## Step-by-Step Rollout Phases

### Phase 1: Preparation (Week 1, Days 1-3)

- [ ] **1.1** Announce migration in Slack
- [ ] **1.2** Update machine inventory (fill in placeholders above)
- [ ] **1.3** Ensure all users have access to migration docs
- [ ] **1.4** Test migration scripts in dry-run mode on one machine
  ```bash
  source ~/.secrets
  pnpm run migrate:local-to-cloud -- --dry-run
  ```
- [ ] **1.5** Verify database connectivity and schema is current
  ```bash
  pnpm run dev:migrate  # Ensure schema is up to date
  ```

### Phase 2: Collection (Week 1, Days 3-5)

**Option A: Central Collection (Recommended)**

- [ ] **2.1** Each user exports their runs:
  ```bash
  cd ~/repos/ticket-to-pr-pipeline
  tar -czf runs-$(hostname)-$(date +%Y%m%d).tar.gz runs/
  ```
- [ ] **2.2** Upload to shared location (Google Drive folder or git branch)
- [ ] **2.3** Collect all tarballs in central location
  ```bash
  mkdir -p /tmp/all-runs
  # Extract each tarball
  tar -xzf runs-machine1-*.tar.gz -C /tmp/all-runs/machine1/
  tar -xzf runs-machine2-*.tar.gz -C /tmp/all-runs/machine2/
  ```
- [ ] **2.4** Merge runs (check for duplicates by Notion page ID)
  ```bash
  # Dedupe by comparing ticket.json pageId fields
  for dir in /tmp/all-runs/*/runs/*; do
    jq -r '.pageId // .notionPageId // .fullId' "$dir/ticket.json" 2>/dev/null
  done | sort | uniq -d  # Shows duplicates
  ```

**Option B: Self-Migration**

- [ ] **2.1** Each user runs migration directly:
  ```bash
  source ~/.secrets
  pnpm run migrate:local-to-cloud -- --dry-run  # Preview
  pnpm run migrate:local-to-cloud               # Execute
  ```
- [ ] **2.2** User reports success/failure to migration coordinator

### Phase 3: Migration (Week 2, Days 1-2)

- [ ] **3.1** Take database snapshot/backup before migration

  ```bash
  # For Cloud SQL
  gcloud sql backups create --instance=pipeline-db --description="pre-migration-backup"

  # For local dev
  pg_dump -h localhost -U pipeline pipeline > backup-pre-migration.sql
  ```

- [ ] **3.2** Run dry-run one final time to confirm expected results
  ```bash
  pnpm run migrate:local-to-cloud -- --dry-run
  ```
- [ ] **3.3** Execute migration
  ```bash
  source ~/.secrets
  pnpm run migrate:local-to-cloud
  ```
- [ ] **3.4** Record migration output (save to file)
  ```bash
  pnpm run migrate:local-to-cloud 2>&1 | tee migration-output-$(date +%Y%m%d).log
  ```

### Phase 4: Validation (Week 2, Days 2-3)

- [ ] **4.1** Run validation script
  ```bash
  pnpm run migrate:validate -- --verbose
  ```
- [ ] **4.2** Verify all expected tickets exist in Cloud SQL
  ```bash
  # Quick count check
  psql $DATABASE_URL -c "SELECT COUNT(*) FROM tickets WHERE metadata->>'migratedFrom' = 'runs-directory'"
  ```
- [ ] **4.3** Spot-check 3-5 tickets manually:
  - Compare title, state, PR URL
  - Verify state_history records exist
  - Check metadata.originalRunId matches
- [ ] **4.4** Test pipeline-tracker skill reads from API
  ```bash
  # In Claude/Amp session:
  # Load pipeline-tracker skill and run 'status' command
  # Should show tickets from Cloud SQL
  ```

### Phase 5: Environment Updates (Week 3)

- [ ] **5.1** Notify users to update their environment
- [ ] **5.2** Each user adds to `~/.secrets` or `~/.bashrc`:
  ```bash
  export PIPELINE_API_URL="https://api-gateway-856475788601.us-central1.run.app"
  export AGENT_ID="$(hostname)"
  ```
- [ ] **5.3** Verify skills work with API mode on each machine
- [ ] **5.4** Remove any hardcoded local JSON paths in skills

### Phase 6: Deprecation (Week 4)

- [ ] **6.1** Archive local runs on each machine
  ```bash
  cd ~/repos/ticket-to-pr-pipeline
  mv runs/ runs-archive-$(date +%Y%m%d)/
  mkdir runs && touch runs/.gitkeep
  ```
- [ ] **6.2** Update documentation to remove references to local JSON mode
- [ ] **6.3** Add deprecation warnings to any remaining JSON code paths
- [ ] **6.4** Final announcement: migration complete

---

## Validation Checkpoints

| Checkpoint             | Criteria                            | How to Verify                                  | Owner |
| ---------------------- | ----------------------------------- | ---------------------------------------------- | ----- |
| **V1: Pre-migration**  | Dry-run shows expected ticket count | `pnpm run migrate:local-to-cloud -- --dry-run` | TBD   |
| **V2: Post-migration** | Created count matches expected      | Check migration output log                     | TBD   |
| **V3: Data integrity** | 100% validation pass rate           | `pnpm run migrate:validate`                    | TBD   |
| **V4: API reads work** | Skills can list tickets from API    | Manual test in Claude session                  | TBD   |
| **V5: No regressions** | Existing Cloud tickets unaffected   | Compare ticket counts before/after             | TBD   |

### Validation Script Output (Expected)

```
============================================================
Validation: Local JSON vs Cloud SQL
============================================================
Runs directory: /home/cbyrne/repos/ticket-to-pr-pipeline/runs
Validating 15 run(s)...

✓ 2cd6d73d
✓ 2ce6d73d
... (all should pass)

============================================================
Validation Summary
============================================================
Total:   15
Valid:   15
Invalid: 0
```

---

## Rollback Procedure

### When to Rollback

- Migration validation fails for >10% of tickets
- Critical data loss discovered
- API becomes unavailable and local fallback needed

### Rollback Steps

1. **Stop any in-progress migrations**

   ```bash
   # Ctrl+C if running, or kill the process
   ```

2. **Check current state**

   ```bash
   pnpm run migrate:validate
   ```

3. **Execute rollback** (removes migrated tickets only)

   ```bash
   # Dry run first
   pnpm run migrate:rollback -- --dry-run --all

   # Execute
   pnpm run migrate:rollback -- --all
   ```

4. **Verify rollback**

   ```bash
   psql $DATABASE_URL -c "SELECT COUNT(*) FROM tickets WHERE metadata->>'migratedFrom' = 'runs-directory'"
   # Should return 0
   ```

5. **Communicate to users**

   ```
   ⚠️ Migration Rolled Back

   We encountered issues and have reverted the migration.
   Your local runs/ directories are still the source of truth.

   We'll communicate next steps once issues are resolved.
   ```

### Rollback Single Ticket

If only one ticket has issues:

```bash
# Find the run ID
pnpm run migrate:validate -- --verbose | grep -A5 "FAILED"

# Rollback just that run
pnpm run migrate:rollback 2cd6d73d
```

---

## Success Criteria

| Metric          | Target                    | Measurement             |
| --------------- | ------------------------- | ----------------------- |
| Data migrated   | 100% of identified runs   | Validation script       |
| Data integrity  | 0 validation errors       | `migrate:validate`      |
| User adoption   | 100% of users on API mode | Manual check            |
| Downtime        | 0 minutes                 | No service interruption |
| Rollback tested | Yes, before go-live       | Dry-run on test data    |

### Definition of Done

- [ ] All known machines have exported/migrated their data
- [ ] Validation passes with 0 errors
- [ ] All users have updated their environment to use API
- [ ] Local `runs/` directories archived (not deleted) on all machines
- [ ] Documentation updated to reflect API-only mode
- [ ] Rollback procedure tested at least once (dry-run)
- [ ] Final announcement sent

---

## Timeline

| Week       | Phase                    | Key Activities                             | Owner     |
| ---------- | ------------------------ | ------------------------------------------ | --------- |
| **Week 1** | Preparation + Collection | Announce, inventory machines, collect runs | TBD       |
| **Week 2** | Migration + Validation   | Execute migration, validate, fix issues    | TBD       |
| **Week 3** | Environment Updates      | Users update to API mode, verify skills    | All users |
| **Week 4** | Deprecation              | Archive local runs, update docs, close out | TBD       |

### Key Dates

| Milestone            | Target Date   | Status     |
| -------------------- | ------------- | ---------- |
| Announcement sent    | Week 1, Day 1 | ⏳ Pending |
| All runs collected   | Week 1, Day 5 | ⏳ Pending |
| Migration executed   | Week 2, Day 2 | ⏳ Pending |
| Validation complete  | Week 2, Day 3 | ⏳ Pending |
| All users on API     | Week 3, Day 5 | ⏳ Pending |
| Deprecation complete | Week 4, Day 5 | ⏳ Pending |

---

## Appendix

### Related Documents

- [Migration Guide](../migration-from-json.md) - User-facing migration instructions
- [Migration Scripts README](../../scripts/migrate/README.md) - Technical details
- [State Management](../state-management.md) - Cloud SQL state machine docs
- [API Design](../api-first-design.md) - Pipeline API documentation

### Commands Reference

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

### Status Mapping Reference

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
