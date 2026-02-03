#!/bin/bash
# ComfyUI Frontend Triage Status
# Reads state from ticket-to-pr-pipeline repo
#
# Usage: ./triage-status.sh [repo-name]
# Default: comfyui-frontend

REPO_NAME="${1:-comfyui-frontend}"
STATE_REPO="$HOME/ticket-to-pr-pipeline"
STATE_FILE="$STATE_REPO/triage-state/${REPO_NAME}.json"

# Map repo names to GitHub repos
case "$REPO_NAME" in
  comfyui-frontend)
    GITHUB_REPO="Comfy-Org/ComfyUI_frontend"
    BUG_LABEL="Potential Bug"
    ;;
  *)
    echo "Unknown repo: $REPO_NAME"
    exit 1
    ;;
esac

# Ensure state repo is up to date
if [ -d "$STATE_REPO" ]; then
  (cd "$STATE_REPO" && git pull --quiet 2>/dev/null)
else
  echo "State repo not found. Clone with: gh repo clone ticket-to-pr-pipeline ~/ticket-to-pr-pipeline"
  exit 1
fi

echo "=== $REPO_NAME Triage Status ==="
echo ""

if [ -f "$STATE_FILE" ]; then
  echo "## Last Session"
  jq -r '"Date: \(.last_session)\nLast processed: #\(.last_processed_issue)\nOldest untriaged: #\(.oldest_untriaged_bug // "unknown")\nPending verification: \(.issues_pending_verification | length) issues"' "$STATE_FILE"
  echo ""
  echo "Notes: $(jq -r '.notes // "none"' "$STATE_FILE")"
  echo ""
  
  echo "## Pending Verification Issues"
  jq -r '.issues_pending_verification[:10] | map("#\(.)") | join(", ")' "$STATE_FILE" 2>/dev/null || echo "none"
  echo ""
fi

echo "## Next Issues to Process (oldest, not by bots)"
gh issue list --repo "$GITHUB_REPO" --state open --label "$BUG_LABEL" --limit 50 \
  --json number,createdAt,title,author \
  --jq '[.[] | select(.author.login != "coderabbitai" and .author.login != "dosubot")] | sort_by(.createdAt) | .[:10] | .[] | "#\(.number)\t\(.createdAt[:10])\t\(.title[:55])"'

echo ""
echo "---"
echo "Update state: vim $STATE_FILE && cd $STATE_REPO && git add -A && git commit -m 'triage: update $REPO_NAME state' && git push"
