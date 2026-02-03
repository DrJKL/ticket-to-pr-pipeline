# Cross-Machine State Tracking

Track triage progress across sessions and machines.

## State Location

State stored in: `ticket-to-pr-pipeline/triage-state/<repo-name>.json`

Example: `ticket-to-pr-pipeline/triage-state/comfyui-frontend.json`

## State File Format

```json
{
  "repo": "Comfy-Org/ComfyUI_frontend",
  "last_session": "2026-02-03",
  "last_processed_issue": 8545,
  "oldest_untriaged_bug": 604,
  "issues_pending_verification": [7426, 7432, 7439, 7441, 7585, 7690, 7697],
  "notes": "Current status notes",
  "session_log": [
    {
      "date": "2026-02-02",
      "processed": 15,
      "actions": "10 version checks, 3 labels, 2 technical analysis"
    }
  ]
}
```

## Helper Scripts

### Check Status: `comfyui-triage-status`

```bash
#!/bin/bash
# ComfyUI Frontend Triage Status
STATE_REPO="$HOME/ticket-to-pr-pipeline"
STATE_FILE="$STATE_REPO/triage-state/comfyui-frontend.json"
REPO="Comfy-Org/ComfyUI_frontend"

# Ensure state repo is up to date
(cd "$STATE_REPO" && git pull --quiet 2>/dev/null)

echo "=== ComfyUI Frontend Triage Status ==="
if [ -f "$STATE_FILE" ]; then
  jq -r '"Date: \(.last_session)\nLast processed: #\(.last_processed_issue)\nPending verification: \(.issues_pending_verification | length) issues"' "$STATE_FILE"
fi

echo ""
echo "## Next Issues (oldest, not by bots)"
gh issue list --repo "$REPO" --state open --label "Potential Bug" --limit 50 \
  --json number,createdAt,title,author \
  --jq '[.[] | select(.author.login != "coderabbitai" and .author.login != "dosubot")] | sort_by(.createdAt) | .[:10] | .[] | "#\(.number)\t\(.createdAt[:10])\t\(.title[:55])"'
```

### Save Progress: `comfyui-triage-save`

```bash
#!/bin/bash
# Save ComfyUI triage state after a session
STATE_REPO="$HOME/ticket-to-pr-pipeline"
STATE_FILE="$STATE_REPO/triage-state/comfyui-frontend.json"

cd "$STATE_REPO" && git pull --quiet

LAST_ISSUE="${1:-}"
NOTES="${2:-}"
TODAY=$(date +%Y-%m-%d)

if [ -n "$LAST_ISSUE" ]; then
  jq --arg issue "$LAST_ISSUE" --arg date "$TODAY" \
    '.last_processed_issue = ($issue | tonumber) | .last_session = $date' \
    "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
fi

if [ -n "$NOTES" ]; then
  jq --arg notes "$NOTES" '.notes = $notes' \
    "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
fi

read -p "Commit and push? [y/N] " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
  git add -A && git commit -m "triage: update comfyui-frontend state ($TODAY)" && git push
fi
```

## Session Workflow

### Start of Session

```bash
# Pull latest state
comfyui-triage-status

# Or manually check
cd ~/ticket-to-pr-pipeline && git pull
cat triage-state/comfyui-frontend.json | jq
```

### During Session

Track:

- Issues processed
- Actions taken (version checks, labels, closes, transfers)
- Issues pending verification response

### End of Session

```bash
# Save state
comfyui-triage-save 8545 "Processed 15 issues, 10 pending verification"

# Or manually
cd ~/ticket-to-pr-pipeline
# Edit triage-state/comfyui-frontend.json
git add -A && git commit -m "triage: update state" && git push
```

## Alternative: Derive from GitHub

If state file not available, derive from GitHub:

```bash
# Find issues with triage comments (already processed)
gh issue list --repo Comfy-Org/ComfyUI_frontend --state open \
  --search "in:comments 'Version check:'" --limit 50

# Find oldest without triage patterns
gh issue list --repo Comfy-Org/ComfyUI_frontend --state open \
  --label "Potential Bug" --limit 20 \
  --json number,createdAt --jq 'sort_by(.createdAt) | .[0]'
```

## Triage Comment Patterns

Use consistent patterns so they can be detected:

- `Version check:` — Requesting version verification
- `This was reported on v` — Noting old version
- `Could you verify` — Requesting user confirmation
- `transferred to` — Issue transferred

These patterns allow querying for already-triaged issues.

## Pending Verification Tracking

Track issues awaiting user response:

```json
{
  "issues_pending_verification": [7426, 7432, 7439]
}
```

Check periodically:

```bash
# Issues with verification request but no response
gh issue view 7426 --json comments --jq '.comments[-1].author.login'
```

If no response in 30+ days, consider closing as stale.

## Multi-Repo State

For triaging multiple repos, create separate state files:

```
triage-state/
  comfyui-frontend.json
  comfyui-backend.json
  comfyui-manager.json
```

Each follows the same format with repo-specific data.
