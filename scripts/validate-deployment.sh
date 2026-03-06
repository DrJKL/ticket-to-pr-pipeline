#!/usr/bin/env bash
#
# Staged Deployment Validation Script
# Run after deploying to verify the proxy chain and rollback mechanisms.
#
# Usage:
#   GATEWAY_URL=https://api-gateway-xxx.run.app ./scripts/validate-deployment.sh
#   GATEWAY_URL=https://api-gateway-xxx.run.app API_KEY=xxx ./scripts/validate-deployment.sh
#
set -euo pipefail

GATEWAY_URL="${GATEWAY_URL:?Set GATEWAY_URL to the api-gateway Cloud Run URL}"
API_KEY="${API_KEY:-}"
AUTH_HEADER=""
if [ -n "$API_KEY" ]; then
  AUTH_HEADER="Authorization: Bearer $API_KEY"
fi

pass=0
fail=0

check() {
  local name="$1"
  local expected_status="$2"
  local actual_status="$3"

  if [ "$actual_status" = "$expected_status" ]; then
    echo "✅ $name (HTTP $actual_status)"
    ((pass++))
  else
    echo "❌ $name (expected HTTP $expected_status, got HTTP $actual_status)"
    ((fail++))
  fi
}

echo "=== Stage 1: Public endpoints (no auth) ==="

status=$(curl -s -o /dev/null -w "%{http_code}" "$GATEWAY_URL/health")
check "Gateway health" "200" "$status"

status=$(curl -s -o /dev/null -w "%{http_code}" "$GATEWAY_URL/public/orchestrator/status")
check "Public orchestrator status" "200" "$status"

echo ""
echo "=== Stage 2: Auth enforcement ==="

status=$(curl -s -o /dev/null -w "%{http_code}" "$GATEWAY_URL/v1/orchestrator/status")
check "Orchestrator status without auth → 401" "401" "$status"

if [ -n "$AUTH_HEADER" ]; then
  echo ""
  echo "=== Stage 3: Authenticated proxy chain ==="

  status=$(curl -s -o /dev/null -w "%{http_code}" -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/status")
  check "Orchestrator status with auth" "200" "$status"

  body=$(curl -s -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/status")
  mode=$(echo "$body" | jq -r '.mode // "unknown"')
  echo "   → mode=$mode"

  status=$(curl -s -o /dev/null -w "%{http_code}" -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/costs?days=7")
  check "Costs endpoint" "200" "$status"

  status=$(curl -s -o /dev/null -w "%{http_code}" -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/alerts")
  check "Alerts endpoint" "200" "$status"

  echo ""
  echo "=== Stage 4: Kill switch dry-run ==="

  # Pause reviews only (safe — doesn't affect tickets)
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -X POST \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"workflow":"reviews","actor":"deployment-validation","reason":"Rollback dry-run"}' \
    "$GATEWAY_URL/v1/orchestrator/pause")
  check "Pause reviews" "200" "$status"

  # Verify paused
  body=$(curl -s -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/status")
  reviews_paused=$(echo "$body" | jq -r '.paused.reviews // "unknown"')
  if [ "$reviews_paused" = "true" ]; then
    echo "✅ Reviews confirmed paused"
    ((pass++))
  else
    echo "❌ Reviews not paused (got: $reviews_paused)"
    ((fail++))
  fi

  # Resume
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -X POST \
    -H "$AUTH_HEADER" \
    -H "Content-Type: application/json" \
    -d '{"workflow":"reviews","actor":"deployment-validation","reason":"Rollback dry-run complete"}' \
    "$GATEWAY_URL/v1/orchestrator/resume")
  check "Resume reviews" "200" "$status"

  # Verify resumed
  body=$(curl -s -H "$AUTH_HEADER" "$GATEWAY_URL/v1/orchestrator/status")
  reviews_paused=$(echo "$body" | jq -r '.paused.reviews // "unknown"')
  if [ "$reviews_paused" = "false" ]; then
    echo "✅ Reviews confirmed resumed"
    ((pass++))
  else
    echo "❌ Reviews still paused (got: $reviews_paused)"
    ((fail++))
  fi
else
  echo ""
  echo "⚠️  Skipping authenticated tests — set API_KEY to run them"
fi

echo ""
echo "=== Results: $pass passed, $fail failed ==="

if [ "$fail" -gt 0 ]; then
  echo "❌ DEPLOYMENT VALIDATION FAILED"
  exit 1
else
  echo "✅ DEPLOYMENT VALIDATION PASSED"
fi
