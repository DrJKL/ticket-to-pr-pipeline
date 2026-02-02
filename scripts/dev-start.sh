#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
DOCKER_DIR="$PROJECT_ROOT/docker"

echo "🐳 Starting Docker containers..."
cd "$DOCKER_DIR"
if docker compose version &> /dev/null; then
    docker compose up -d
else
    docker-compose up -d
fi

echo "✅ Containers started!"
