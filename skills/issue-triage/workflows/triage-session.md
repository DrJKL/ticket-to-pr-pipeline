# Triage Session Workflow

Step-by-step guide for running a triage session.

## Phase 0: Check Cross-Machine State

If using cross-machine state tracking:

```bash
# Check current state
comfyui-triage-status

# Or manually
cd ~/ticket-to-pr-pipeline && git pull
cat triage-state/comfyui-frontend.json | jq
```

## Phase 1: Initialize

### Load Repo Context

```bash
# Get repo info
gh repo view --json name,description,defaultBranchRef

# List existing labels (VERIFY before using any label)
gh label list

# Check issue templates
ls -la .github/ISSUE_TEMPLATE/ 2>/dev/null || echo "No templates"

# Check current version (for version staleness checks)
# For ComfyUI frontend: check package.json or releases
gh release list --limit 3
```

### Load Local Docs

- Check `docs/` for troubleshooting content
- Check `CONTRIBUTING.md` for tone guidance
- Check `README.md` for feature overview

### Set Session Parameters

- **Batch size**: 10-15 issues max
- **Rate limit**: 30+ seconds between comments
- **Confidence threshold**: Start at 80%
- **Current version**: Note for staleness checks (e.g., v1.39.4)

## Phase 2: Fetch Batch

### Get Oldest Untriaged Issues (Excluding Bots)

```bash
# Oldest open issues, excluding bot-created
gh issue list --state open --label "Potential Bug" --limit 50 \
  --json number,title,createdAt,updatedAt,labels,author \
  --jq '[.[] | select(.author.login != "coderabbitai" and .author.login != "dosubot")] | sort_by(.createdAt) | .[:15]'
```

### Exclusion Criteria

Skip issues that have:

- **Bot author**: `coderabbitai[bot]`, `dosubot[bot]`
- **In-flight PR**: Check `gh pr list --search "fixes #N"`
- **Already assigned**: Someone owns it
- **Recent maintainer activity**: Being worked on
- `do-not-triage` or equivalent label

## Phase 3: Process Each Issue

For each issue in batch:

### Step 1: Read Issue

```bash
gh issue view NUMBER --json title,body,comments,labels,author,createdAt
```

### Step 2: Pre-Processing Checks

Before main decision tree, check:

```bash
# Is there an in-flight PR?
gh pr list --state open --search "fixes #NUMBER"

# Is it assigned?
gh issue view NUMBER --json assignees
```

Skip if: bot author, in-flight PR, assigned, or maintainer active.

### Step 3: Check Dosu Comments

Look for Dosu bot analysis in comments. Extract:

- Suggested category
- Related issues/PRs
- Proposed solutions
- **Note**: Validate against current codebase (can be outdated)

### Step 4: Check Version Staleness

If reported version is >3 minor versions old:

- Request version verification
- Note any PRs that may have fixed it since
- Use consistent comment pattern: "Version check:"

### Step 5: Run Relevance Checks

See [reference/relevance-checks.md](../reference/relevance-checks.md)

### Step 6: Check if Wrong Repo

See [reference/transfer-targets.md](../reference/transfer-targets.md)

- Backend issues → `Comfy-Org/ComfyUI`
- Manager issues → `Comfy-Org/ComfyUI-Manager`
- Desktop issues → `Comfy-Org/desktop`

### Step 7: Run Decision Tree

See [reference/decision-tree.md](../reference/decision-tree.md)

### Step 8: Take Action

Based on decision:

**Close issue:**

```bash
gh issue close NUMBER --comment "Closing because [reason]. [reference if applicable]"
```

**Close as wontfix:**

```bash
gh issue close NUMBER --comment "This is working as designed. [explanation]"
gh issue edit NUMBER --add-label "wontfix"
```

**Transfer issue:**

```bash
gh issue transfer NUMBER Comfy-Org/ComfyUI  # or other target
```

**Add label:**

```bash
gh issue edit NUMBER --add-label "label-name"
```

**Request version verification:**

```bash
gh issue comment NUMBER --body "Version check: This was reported on vX.XX. Could you verify if this still occurs on the current version (vY.YY)?"
```

**Request info:**

```bash
gh issue comment NUMBER --body "$(cat templates/needs-info.md)"
```

**Escalate:**

- Do NOT take action on GitHub
- Add to escalation report
- Continue to next issue

### Step 9: Log Action

Track in session notes:

- Issue number
- Action taken
- Confidence level
- Notes

## Phase 4: Report

### Session Summary Format

```markdown
## Triage Session Summary

**Date**: YYYY-MM-DD
**Issues processed**: N
**Actions taken**:

- Closed: X (reasons: stale, duplicate, fixed, etc.)
- Labeled: Y
- Requested info: Z
- Escalated: W

### Escalations Requiring Human Decision

[See workflows/escalation.md format]

### Patterns Detected

[See workflows/self-evolution.md]

### Next Batch

Oldest remaining: #123, #124, #125...
```

## Rate Limiting

- Wait 30+ seconds between comments
- If hitting API limits, stop session
- Don't process more than 15 issues per session

## Rollback

If you made a mistake:

```bash
# Reopen closed issue
gh issue reopen NUMBER --comment "Reopening - closed in error"

# Remove label
gh issue edit NUMBER --remove-label "label-name"
```

## Phase 5: Save State

If using cross-machine state tracking:

```bash
# Save progress
comfyui-triage-save LAST_ISSUE_NUMBER "Session notes here"

# Or manually
cd ~/ticket-to-pr-pipeline
# Edit triage-state/comfyui-frontend.json with:
# - last_session date
# - last_processed_issue number
# - issues_pending_verification list
# - notes
git add -A && git commit -m "triage: update state" && git push
```

## Session Checklist

- [ ] Checked cross-machine state (if available)
- [ ] Loaded repo context (labels, templates, current version)
- [ ] Set batch size, rate limits, version threshold
- [ ] Excluded bot-created issues from batch
- [ ] Checked for in-flight PRs before processing
- [ ] Requested version verification for old issues
- [ ] Transferred misplaced issues to correct repos
- [ ] Processed each issue through decision tree
- [ ] Logged all actions
- [ ] Compiled escalations
- [ ] Noted patterns for self-evolution
- [ ] Generated session summary
- [ ] Saved cross-machine state
