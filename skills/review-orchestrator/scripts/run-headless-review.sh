#!/usr/bin/env bash
# Fallback cascade for AI multi-model reviewers (Group A, agents A2-A7).
# Tries providers in order: codex -> claude -> gemini -> qwen -> amp (final).
#
# Usage: ./run-headless-review.sh <agent-id> <prompt-file> <diff-file> [output-dir]
#
# See: ../reference/fallback-cascade.md

set -euo pipefail

AGENT_ID="${1:?Usage: run-headless-review.sh <agent-id> <prompt-file> <diff-file> [output-dir]}"
PROMPT_FILE="${2:?Missing prompt file}"
DIFF_FILE="${3:?Missing diff file}"
OUTPUT_DIR="${4:-.}"

TIMEOUT="${HEADLESS_TIMEOUT:-120}"
SKIP="${HEADLESS_SKIP_PROVIDERS:-}"
PRIMARY_ONLY="${HEADLESS_PRIMARY_ONLY:-0}"

OUTPUT_FILE="${OUTPUT_DIR}/${AGENT_ID}.review.md"
PROMPT=$(cat "$PROMPT_FILE")
DIFF=$(cat "$DIFF_FILE")

FULL_PROMPT="${PROMPT}

---

\`\`\`diff
${DIFF}
\`\`\`"

log() {
  echo "[review-cascade:${AGENT_ID}] $*" >&2
}

should_skip() {
  local provider="$1"
  if [[ -n "$SKIP" ]] && echo "$SKIP" | grep -qw "$provider"; then
    return 0
  fi
  return 1
}

has_command() {
  command -v "$1" &>/dev/null
}

validate_output() {
  local file="$1"
  if [[ ! -s "$file" ]]; then
    return 1
  fi
  if grep -q "## Agent:" "$file"; then
    return 0
  fi
  # Accept output even without header (orchestrator cleans up)
  if [[ $(wc -l < "$file") -gt 3 ]]; then
    return 0
  fi
  return 1
}

try_codex() {
  if should_skip "codex" || ! has_command "codex"; then
    return 1
  fi
  log "Trying codex..."
  timeout "${TIMEOUT}" codex exec -q "${FULL_PROMPT}" > "$OUTPUT_FILE" 2>/dev/null || return 1
  validate_output "$OUTPUT_FILE"
}

try_claude() {
  if should_skip "claude" || ! has_command "claude"; then
    return 1
  fi
  log "Trying claude..."
  timeout "${TIMEOUT}" env CLAUDE_CODE_ENTRYPOINT='' claude -p "${FULL_PROMPT}" > "$OUTPUT_FILE" 2>/dev/null || return 1
  validate_output "$OUTPUT_FILE"
}

try_gemini() {
  if should_skip "gemini" || ! has_command "gemini"; then
    return 1
  fi
  log "Trying gemini..."
  timeout "${TIMEOUT}" gemini -p "${FULL_PROMPT}" > "$OUTPUT_FILE" 2>/dev/null || return 1
  validate_output "$OUTPUT_FILE"
}

try_qwen() {
  if should_skip "qwen" || ! has_command "qwen"; then
    return 1
  fi
  log "Trying qwen..."
  timeout "${TIMEOUT}" qwen -p "${FULL_PROMPT}" > "$OUTPUT_FILE" 2>/dev/null || return 1
  validate_output "$OUTPUT_FILE"
}

# Main cascade
if try_codex; then
  log "Success via codex"
  exit 0
fi

if [[ "$PRIMARY_ONLY" == "1" ]]; then
  log "PRIMARY_ONLY set, skipping fallbacks"
  echo "FALLBACK_TO_TASK" > "$OUTPUT_FILE"
  exit 1
fi

if try_claude; then
  log "Success via claude"
  exit 0
fi

if try_gemini; then
  log "Success via gemini"
  exit 0
fi

if try_qwen; then
  log "Success via qwen"
  exit 0
fi

# Final fallback - signal orchestrator to use Task subagent
log "All providers failed, falling back to Task subagent"
echo "FALLBACK_TO_TASK" > "$OUTPUT_FILE"
exit 1
