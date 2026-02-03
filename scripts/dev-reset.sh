#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
DOCKER_DIR="$PROJECT_ROOT/docker"

echo "⚠️  This will destroy all local data and reset the development environment."
read -p "Are you sure? (y/N) " -n 1 -r
echo

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "❌ Cancelled."
    exit 0
fi

echo "🗑️  Removing containers and volumes..."
cd "$DOCKER_DIR"
if docker compose version &> /dev/null; then
    docker compose down -v
else
    docker-compose down -v
fi

echo "🐳 Starting fresh containers..."
if docker compose version &> /dev/null; then
    docker compose up -d
else
    docker-compose up -d
fi

# Wait for postgres
echo "⏳ Waiting for PostgreSQL to be ready..."
for i in {1..30}; do
    if docker exec pipeline-postgres pg_isready -U pipeline -d pipeline &> /dev/null; then
        echo "✅ PostgreSQL is ready!"
        break
    fi
    if [ "$i" -eq 30 ]; then
        echo "❌ PostgreSQL failed to start within 30 seconds."
        exit 1
    fi
    sleep 1
done

echo "📦 Running database migrations..."
"$SCRIPT_DIR/run-migrations.sh"

echo "✅ Development environment has been reset!"
