#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
RUNS_DIR="$PROJECT_ROOT/runs"
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_ROOT}"

if [ ! -d "$RUNS_DIR" ]; then
  echo "Error: runs directory not found at $RUNS_DIR"
  exit 1
fi

run_count=$(find "$RUNS_DIR" -mindepth 1 -maxdepth 1 -type d | wc -l)
if [ "$run_count" -eq 0 ]; then
  echo "No run directories to archive"
  exit 0
fi

DATE=$(date +%Y%m%d-%H%M%S)
ARCHIVE_NAME="runs-archive-${DATE}.tar.gz"
ARCHIVE_PATH="$BACKUP_DIR/$ARCHIVE_NAME"

echo "Archiving runs directory..."
echo "  Source: $RUNS_DIR"
echo "  Destination: $ARCHIVE_PATH"
echo "  Run count: $run_count"
echo ""

tar -czf "$ARCHIVE_PATH" -C "$PROJECT_ROOT" runs

echo "Archive created: $ARCHIVE_PATH"
echo "Size: $(du -h "$ARCHIVE_PATH" | cut -f1)"
echo ""

if [ "${REMOVE_ORIGINAL:-}" = "true" ]; then
  echo "Removing original run directories..."
  find "$RUNS_DIR" -mindepth 1 -maxdepth 1 -type d -exec rm -rf {} +
  echo "Original directories removed. Kept .gitkeep if present."
else
  echo "Original files preserved. Set REMOVE_ORIGINAL=true to delete after archiving."
fi

echo ""
echo "Done!"
