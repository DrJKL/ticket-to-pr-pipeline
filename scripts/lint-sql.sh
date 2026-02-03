#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# Find all SQL files in db/migrations and db/seed
SQL_FILES=()
while IFS= read -r -d '' file; do
  SQL_FILES+=("$file")
done < <(find "$ROOT_DIR/db" -type f -name "*.sql" -print0 2>/dev/null || true)

if [[ ${#SQL_FILES[@]} -eq 0 ]]; then
  echo "No SQL files found."
  exit 0
fi

echo "Validating ${#SQL_FILES[@]} SQL file(s)..."

# Basic SQL validation - check for common syntax issues
ERRORS=0
for file in "${SQL_FILES[@]}"; do
  # Check that file is valid (can be parsed by sql-formatter without error)
  if ! npx sql-formatter --language postgresql < "$file" > /dev/null 2>&1; then
    echo "SQL syntax issue: $file"
    ((ERRORS++)) || true
  fi
done

if [[ $ERRORS -gt 0 ]]; then
  echo ""
  echo "Found syntax issues in $ERRORS file(s)."
  exit 1
fi

echo "All SQL files have valid syntax."
