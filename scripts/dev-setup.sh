#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
DOCKER_DIR="$PROJECT_ROOT/docker"

echo "🔧 Setting up development environment..."

# Check prerequisites
if ! command -v docker &> /dev/null; then
    echo "❌ Docker is not installed. Please install Docker first."
    exit 1
fi

if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
    echo "❌ Docker Compose is not installed. Please install Docker Compose first."
    exit 1
fi

# Copy .env.example to .env if not exists
if [ ! -f "$PROJECT_ROOT/.env" ]; then
    echo "📄 Creating .env from .env.example..."
    cp "$DOCKER_DIR/.env.example" "$PROJECT_ROOT/.env"
    echo "⚠️  Please update .env with your API keys before running the pipeline."
fi

# Start containers
echo "🐳 Starting Docker containers..."
cd "$DOCKER_DIR"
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

# Run migrations
echo "📦 Running database migrations..."
"$SCRIPT_DIR/run-migrations.sh"

# Optional seed flag
if [ "${1:-}" = "--seed" ]; then
    echo "🌱 Seeding test data..."
    # Add seed script here when available
    echo "⚠️  Seed script not yet implemented."
fi

echo "✅ Development environment is ready!"
echo ""
echo "📍 Services:"
echo "   PostgreSQL: localhost:5432"
echo "   Redis:      localhost:6379"
echo "   Pub/Sub:    localhost:8085"
