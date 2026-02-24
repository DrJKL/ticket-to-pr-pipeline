#!/usr/bin/env bash
# verify-intake.sh — Verify that ticket-intake completed successfully
# Usage: ./scripts/verify-intake.sh <ticket-id-or-notion-page-id>
#
# Checks the pipeline API to confirm:
#   1. Ticket exists
#   2. State is RESEARCH (or later)
#   3. Notion page ID is set (for Notion tickets)
#
# Exit codes:
#   0 = all checks passed
#   1 = ticket not found or checks failed

set -euo pipefail

API_URL="${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}"
ID="${1:-}"

if [ -z "$ID" ]; then
  echo "❌ Usage: $0 <ticket-id-or-notion-page-id>"
  echo ""
  echo "Examples:"
  echo "  $0 abc12345                    # by ticket ID"
  echo "  $0 3026d73d-3650-8093-89e0-... # by Notion page ID"
  exit 1
fi

# Try by ticket ID first (public endpoint)
RESPONSE=$(curl -sf "${API_URL}/public/tickets/${ID}" 2>/dev/null || echo "")

# If not found, try by Notion page ID
if [ -z "$RESPONSE" ] || echo "$RESPONSE" | grep -q '"error"'; then
  RESPONSE=$(curl -sf "${API_URL}/public/tickets?notion_page_id=${ID}" 2>/dev/null || echo "")

  if [ -z "$RESPONSE" ] || echo "$RESPONSE" | grep -q '"error"'; then
    echo "❌ INTAKE VERIFICATION FAILED"
    echo ""
    echo "Ticket not found in pipeline API for ID: ${ID}"
    echo ""
    echo "This means ticket-intake did NOT call createTicket()."
    echo "The ticket was never registered in the pipeline."
    echo ""
    echo "🔧 Fix: Re-run ticket-intake and ensure it calls the Pipeline API."
    exit 1
  fi
fi

# Parse response
TICKET_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
STATE=$(echo "$RESPONSE" | grep -o '"state":"[^"]*"' | head -1 | cut -d'"' -f4)
TITLE=$(echo "$RESPONSE" | grep -o '"title":"[^"]*"' | head -1 | cut -d'"' -f4)
NOTION_ID=$(echo "$RESPONSE" | grep -o '"notion_page_id":"[^"]*"' | head -1 | cut -d'"' -f4)

PASS=true

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Ticket Intake Verification Report"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Check 1: Ticket exists
if [ -n "$TICKET_ID" ]; then
  echo "✅ Ticket exists: ${TICKET_ID}"
else
  echo "❌ Ticket ID not found in response"
  PASS=false
fi

# Check 2: Title set
if [ -n "$TITLE" ]; then
  echo "✅ Title: ${TITLE}"
else
  echo "⚠️  Title not set"
fi

# Check 3: State is RESEARCH or later
VALID_STATES="RESEARCH PLANNING IMPLEMENTING REVIEWING DONE"
if echo "$VALID_STATES" | grep -qw "$STATE"; then
  echo "✅ State: ${STATE} (intake transition succeeded)"
else
  echo "❌ State: ${STATE:-UNKNOWN} (expected RESEARCH or later)"
  echo "   transitionState() was likely not called"
  PASS=false
fi

# Check 4: Notion page ID (for Notion tickets)
if [ -n "$NOTION_ID" ]; then
  echo "✅ Notion page ID: ${NOTION_ID}"
else
  echo "⚠️  No Notion page ID (OK for GitHub tickets)"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ "$PASS" = true ]; then
  echo "✅ ALL CHECKS PASSED — intake completed correctly"
  exit 0
else
  echo "❌ SOME CHECKS FAILED — intake did not complete properly"
  echo ""
  echo "🔧 Re-run ticket-intake and verify API calls are made."
  exit 1
fi
