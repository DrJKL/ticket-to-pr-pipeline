#!/usr/bin/env bash
# Installs optional tools used by review-orchestrator agents.
# Run once per environment. All tools are optional - agents degrade gracefully.
#
# Usage: ./setup-tools.sh [--check-only]

set -euo pipefail

CHECK_ONLY="${1:-}"

check() {
  local name="$1"
  local cmd="$2"
  if command -v "$cmd" &>/dev/null; then
    echo "  ✅ $name ($cmd)"
    return 0
  else
    echo "  ❌ $name ($cmd) - not found"
    return 1
  fi
}

echo "=== Review Orchestrator Tool Check ==="
echo ""
echo "Group A - AI Providers (headless CLI):"
check "Codex CLI" "codex" || true
check "Claude Code" "claude" || true
check "Gemini CLI" "gemini" || true
check "Qwen CLI" "qwen" || true
check "Amp CLI" "amp" || true

echo ""
echo "Group A - CodeRabbit:"
check "CodeRabbit CLI" "coderabbit" || true

echo ""
echo "Group B - Static Analysis:"
check "Node.js" "node" || true
check "npx" "npx" || true
check "Semgrep" "semgrep" || true
check "Gitleaks" "gitleaks" || true
check "pnpm" "pnpm" || true

echo ""

if [[ "$CHECK_ONLY" == "--check-only" ]]; then
  echo "Check-only mode. Run without --check-only to install missing tools."
  exit 0
fi

echo "=== Installing Missing Tools ==="

# eslint-plugin-sonarjs (installed as needed via npx, no global install)
echo "  ℹ️  eslint-plugin-sonarjs: used via npx (no install needed)"

# Semgrep
if ! command -v semgrep &>/dev/null; then
  echo "  📦 Installing semgrep..."
  if command -v pip3 &>/dev/null; then
    pip3 install semgrep 2>/dev/null || echo "    ⚠️  Failed to install semgrep via pip3"
  elif command -v pipx &>/dev/null; then
    pipx install semgrep 2>/dev/null || echo "    ⚠️  Failed to install semgrep via pipx"
  else
    echo "    ⚠️  Cannot install semgrep: pip3/pipx not found. Install manually: https://semgrep.dev/docs/getting-started/"
  fi
else
  echo "  ✅ semgrep already installed"
fi

# Gitleaks
if ! command -v gitleaks &>/dev/null; then
  echo "  📦 Installing gitleaks..."
  if command -v brew &>/dev/null; then
    brew install gitleaks 2>/dev/null || echo "    ⚠️  Failed to install gitleaks via brew"
  elif command -v go &>/dev/null; then
    go install github.com/gitleaks/gitleaks/v8@latest 2>/dev/null || echo "    ⚠️  Failed to install gitleaks via go"
  else
    echo "    ⚠️  Cannot install gitleaks: brew/go not found. Install manually: https://github.com/gitleaks/gitleaks"
  fi
else
  echo "  ✅ gitleaks already installed"
fi

echo ""
echo "=== Setup Complete ==="
echo "Run with --check-only to verify installation status."
