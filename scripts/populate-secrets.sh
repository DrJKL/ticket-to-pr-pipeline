#!/bin/bash
set -euo pipefail

# Populate GCP Secret Manager secrets from .env.secrets
# Run from repo root: ./scripts/populate-secrets.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
SECRETS_FILE="$PROJECT_ROOT/.env.secrets"
PROJECT_ID="ticket-pipeline-486202"

if [ ! -f "$SECRETS_FILE" ]; then
    echo "❌ .env.secrets not found at $SECRETS_FILE"
    exit 1
fi

echo "📂 Loading secrets from $SECRETS_FILE"
# shellcheck source=/dev/null
source "$SECRETS_FILE"

echo "🔐 Populating secrets in GCP Secret Manager..."

# GitHub token
if [ -n "${GITHUB_TOKEN:-}" ]; then
    echo "  → github-token-dev"
    echo -n "$GITHUB_TOKEN" | gcloud secrets versions add github-token-dev --data-file=- --project=$PROJECT_ID
else
    echo "  ⚠️  GITHUB_TOKEN not set, skipping"
fi

# Notion API key
if [ -n "${NOTION_API_KEY:-}" ]; then
    echo "  → notion-api-key-dev"
    echo -n "$NOTION_API_KEY" | gcloud secrets versions add notion-api-key-dev --data-file=- --project=$PROJECT_ID
else
    echo "  ⚠️  NOTION_API_KEY not set, skipping"
fi

# Slack webhook
if [ -n "${SLACK_WEBHOOK_URL:-}" ]; then
    echo "  → slack-webhook-url-dev"
    echo -n "$SLACK_WEBHOOK_URL" | gcloud secrets versions add slack-webhook-url-dev --data-file=- --project=$PROJECT_ID
else
    echo "  ⚠️  SLACK_WEBHOOK_URL not set, skipping"
fi

echo ""
echo "✅ Done! Verify with:"
echo "   gcloud secrets versions list github-token-dev --project=$PROJECT_ID"
echo "   gcloud secrets versions list notion-api-key-dev --project=$PROJECT_ID"
echo "   gcloud secrets versions list slack-webhook-url-dev --project=$PROJECT_ID"
