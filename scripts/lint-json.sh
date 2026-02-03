#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# JSON files to validate
JSON_FILES=(
  "$ROOT_DIR/package.json"
  "$ROOT_DIR/tsconfig.json"
  "$ROOT_DIR/tsconfig.base.json"
  "$ROOT_DIR/nx.json"
  "$ROOT_DIR/.prettierrc"
  "$ROOT_DIR/.stylelintrc.json"
  "$ROOT_DIR/.markdownlint.json"
)

# Also find package.json files in apps and packages
while IFS= read -r -d '' file; do
  JSON_FILES+=("$file")
done < <(find "$ROOT_DIR/apps" "$ROOT_DIR/packages" -maxdepth 2 -name "package.json" -print0 2>/dev/null || true)

# Find tsconfig files in apps and packages
while IFS= read -r -d '' file; do
  JSON_FILES+=("$file")
done < <(find "$ROOT_DIR/apps" "$ROOT_DIR/packages" -maxdepth 2 -name "tsconfig*.json" -print0 2>/dev/null || true)

echo "Validating ${#JSON_FILES[@]} JSON file(s)..."

ERRORS=0
for file in "${JSON_FILES[@]}"; do
  if [[ -f "$file" ]]; then
    if ! python3 -c "import json; json.load(open('$file'))" 2>/dev/null; then
      echo "Invalid JSON: $file"
      ((ERRORS++)) || true
    fi
  fi
done

if [[ $ERRORS -gt 0 ]]; then
  echo ""
  echo "Found $ERRORS invalid JSON file(s)."
  exit 1
fi

echo "All JSON files are valid."
