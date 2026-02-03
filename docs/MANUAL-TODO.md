# Manual TODO List

Things that require human action and cannot be done by agents.

---

## Credentials & Secrets

### Required Now

- [ ] **Ensure `~/.secrets` is set up** on all machines with:
  - `DATABASE_URL` — Cloud SQL connection string
  - `PIPELINE_API_URL` — https://api-gateway-856475788601.us-central1.run.app
  - `AGENT_ID` — Unique identifier per machine

### For Slack Notifications (Future)

- [ ] **Create Slack App** at https://api.slack.com/apps
  - Enable Incoming Webhooks
  - Create webhook for target channel
  - Add `SLACK_WEBHOOK_URL` to Secret Manager

### For Dashboard UI (Future)

- [ ] **Firebase project setup**
  - Run `firebase login`
  - Run `firebase init hosting`
  - Select `ticket-pipeline-486202` project

---

## GCP Console Actions

### Already Done ✓

- [x] Cloud SQL instance created
- [x] Cloud Run services deployed
- [x] Pub/Sub topics created
- [x] IAM service accounts configured

### Manual Verification Recommended

- [ ] **Check Cloud Run logs** for any errors: https://console.cloud.google.com/run?project=ticket-pipeline-486202
- [ ] **Verify Pub/Sub subscriptions** are active and not backing up
- [ ] **Review billing** — should be minimal but worth checking

---

## Migration Tasks (One-Time)

### Old Machine Migration (Do Today)

From your central laptop, SSH into each machine and run:

```bash
# For each machine:
ssh <machine>
cd ~/repos/ticket-to-pr-pipeline
git pull origin main
source ~/.secrets
pnpm install
pnpm run migrate:local-to-cloud -- --dry-run  # Check first
pnpm run migrate:local-to-cloud               # Migrate
pnpm run migrate:validate                     # Verify
```

Machines to migrate:

- [ ] Desktop
- [ ] Worker 1
- [ ] Worker 2
- [ ] (add others as needed)

---

## Decisions Required

### State Machine Expansion

Before implementing, decide:

- [ ] **Option A**: Add QUALITY_GATES + CODE_REVIEW only
- [ ] **Option B**: Full expansion (8+ new states)
- [ ] **Option C**: Use metadata instead of new states
- [ ] **Option D**: No change, current states are sufficient

> Run research first: `use skill: research-orchestrator` to analyze state_history data

### Dashboard Priority

- [ ] Confirm Vue + shadcn-vue stack is acceptable
- [ ] Decide Phase 1 scope (just list view, or include metrics?)

---

## Ongoing Human Tasks

### Weekly

- [ ] **Check for stuck tickets** — Run `pipeline-tracker status`
- [ ] **Review Dead Letter Queue** — Check Pub/Sub DLQ for failed messages
- [ ] **Verify PR-checker** is running on schedule

### Monthly

- [ ] **Review Cloud costs** — Should be <$20/month
- [ ] **Update dependencies** — `pnpm update`
- [ ] **Backup consideration** — Cloud SQL automatic backups enabled?

---

## Documentation to Write (Human)

- [ ] **Team onboarding guide** — How new team members get set up
- [ ] **Troubleshooting guide** — Common issues and fixes
- [ ] **Architecture decision records** — Why we made certain choices

---

## Not Automatable

These things will always need human judgment:

1. **Code review approval** — Final merge decision
2. **Security review** — Before adding auth/API keys
3. **Breaking change decisions** — State machine changes affect all users
4. **Priority calls** — Which roadmap items to tackle next
5. **Incident response** — When something breaks in production
