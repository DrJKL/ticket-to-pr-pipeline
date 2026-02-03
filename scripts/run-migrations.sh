#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Source .env if it exists
if [ -f "$PROJECT_ROOT/.env" ]; then
    set -a
    # shellcheck source=/dev/null
    source "$PROJECT_ROOT/.env"
    set +a
fi

# Check for dbmate
if ! command -v dbmate &> /dev/null; then
    echo "❌ dbmate is not installed. Please install it first:"
    echo "   brew install dbmate"
    echo "   or: go install github.com/amacneil/dbmate@latest"
    exit 1
fi

echo "📦 Running database migrations..."
cd "$PROJECT_ROOT"
dbmate up

echo "✅ Migrations complete!"
