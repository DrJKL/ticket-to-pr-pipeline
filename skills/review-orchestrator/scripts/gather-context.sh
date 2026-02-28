#!/usr/bin/env bash
# Gathers review context into .review-orch/ artifacts.
# Agents read from these files instead of receiving inline content.
#
# Usage: bash skills/review-orchestrator/scripts/gather-context.sh [BASE_REF] [PR_CONTEXT]
#
# Arguments:
#   BASE_REF    - Git ref to diff against (default: origin/main)
#   PR_CONTEXT  - Optional PR context string (title, body, author)
#
# Output: .review-orch/ directory with:
#   changed-files.txt  - one file per line
#   diff.patch         - full unified diff
#   context.md         - PR/ticket context
#   agents/            - empty dir for agent output

set -euo pipefail

BASE="${1:-origin/main}"
PR_CONTEXT="${2:-}"

DIR=".review-orch"

# Clean previous run
rm -rf "$DIR"
mkdir -p "$DIR/agents"

# Changed files
git diff "${BASE}...HEAD" --name-only > "$DIR/changed-files.txt" 2>/dev/null || \
  git diff "${BASE}..HEAD" --name-only > "$DIR/changed-files.txt"

FILE_COUNT=$(wc -l < "$DIR/changed-files.txt")

# Full diff (cap at 200KB to avoid huge diffs)
git diff "${BASE}...HEAD" --no-color 2>/dev/null | head -c 200000 > "$DIR/diff.patch" || \
  git diff "${BASE}..HEAD" --no-color | head -c 200000 > "$DIR/diff.patch"

DIFF_SIZE=$(wc -c < "$DIR/diff.patch")

# PR/ticket context
if [[ -n "$PR_CONTEXT" ]]; then
  echo "$PR_CONTEXT" > "$DIR/context.md"
else
  echo "No PR context provided." > "$DIR/context.md"
fi

# Summary for parent thread
cat <<EOF
Review bundle written to ${DIR}/
  Files changed: ${FILE_COUNT}
  Diff size: ${DIFF_SIZE} bytes
  Base ref: ${BASE}
  Artifacts: changed-files.txt, diff.patch, context.md, agents/
EOF
