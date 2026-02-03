#!/bin/bash
# Save triage state after a session
#
# Usage: ./triage-save.sh [repo-name] [last_issue_number] [notes]
# Example: ./triage-save.sh comfyui-frontend 8545 "Processed 15 issues"

REPO_NAME="${1:-comfyui-frontend}"
LAST_ISSUE="${2:-}"
NOTES="${3:-}"

STATE_REPO="$HOME/ticket-to-pr-pipeline"
STATE_FILE="$STATE_REPO/triage-state/${REPO_NAME}.json"

if [ ! -d "$STATE_REPO" ]; then
  echo "State repo not found at $STATE_REPO"
  echo "Clone with: gh repo clone ticket-to-pr-pipeline ~/ticket-to-pr-pipeline"
  exit 1
fi

cd "$STATE_REPO" || exit 1
git pull --quiet 2>/dev/null

TODAY=$(date +%Y-%m-%d)

# Create state file if it doesn't exist
if [ ! -f "$STATE_FILE" ]; then
  echo '{
  "repo": "'"$REPO_NAME"'",
  "last_session": "'"$TODAY"'",
  "last_processed_issue": 0,
  "oldest_untriaged_bug": null,
  "issues_pending_verification": [],
  "notes": "",
  "session_log": []
}' > "$STATE_FILE"
  echo "Created new state file: $STATE_FILE"
fi

if [ -n "$LAST_ISSUE" ]; then
  # Update last_processed_issue and last_session
  jq --arg issue "$LAST_ISSUE" --arg date "$TODAY" \
    '.last_processed_issue = ($issue | tonumber) | .last_session = $date' \
    "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
  echo "Updated last_processed_issue to #$LAST_ISSUE"
fi

if [ -n "$NOTES" ]; then
  jq --arg notes "$NOTES" '.notes = $notes' \
    "$STATE_FILE" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
  echo "Updated notes"
fi

# Show current state
echo ""
echo "Current state:"
jq -r '"Last session: \(.last_session)\nLast processed: #\(.last_processed_issue)\nNotes: \(.notes)"' "$STATE_FILE"

echo ""
read -p "Commit and push? [y/N] " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
  git add -A
  git commit -m "triage: update $REPO_NAME state ($TODAY)"
  git push
  echo "Pushed to remote"
else
  echo "Not pushed. Manual: cd $STATE_REPO && git add -A && git commit -m 'triage: update' && git push"
fi
