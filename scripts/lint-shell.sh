#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# Find all shell scripts
SHELL_FILES=()
while IFS= read -r -d '' file; do
  SHELL_FILES+=("$file")
done < <(find "$ROOT_DIR" -type f -name "*.sh" ! -path "*/node_modules/*" ! -path "*/.git/*" ! -path "*/.husky/_/*" -print0)

if [[ ${#SHELL_FILES[@]} -eq 0 ]]; then
  echo "No shell scripts found."
  exit 0
fi

echo "Checking ${#SHELL_FILES[@]} shell script(s)..."

# Check if shellcheck is installed
if ! command -v shellcheck &> /dev/null; then
  echo "Error: shellcheck is not installed."
  echo "Install with: sudo apt install shellcheck (Ubuntu) or brew install shellcheck (macOS)"
  exit 1
fi

# Run shellcheck on each file
ERRORS=0
for file in "${SHELL_FILES[@]}"; do
  if ! shellcheck -x "$file"; then
    ((ERRORS++)) || true
  fi
done

if [[ $ERRORS -gt 0 ]]; then
  echo ""
  echo "Found issues in $ERRORS file(s)."
  exit 1
fi

echo "All shell scripts passed shellcheck."
