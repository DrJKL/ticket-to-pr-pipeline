#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
TF_DIR="$ROOT_DIR/terraform"

if [[ ! -d "$TF_DIR" ]]; then
  echo "No terraform directory found."
  exit 0
fi

echo "Checking Terraform formatting..."

# Check if terraform is installed
if ! command -v terraform &> /dev/null; then
  echo "Warning: terraform is not installed. Skipping terraform checks."
  echo "Install from: https://developer.hashicorp.com/terraform/downloads"
  exit 0
fi

# Run terraform fmt -check
cd "$TF_DIR"
if ! terraform fmt -check -recursive -diff; then
  echo ""
  echo "Terraform files need formatting."
  echo "Run 'pnpm lint:terraform:fix' to auto-format."
  exit 1
fi

echo "All Terraform files are properly formatted."

# Optional: Run terraform validate if .terraform is initialized
if [[ -d ".terraform" ]]; then
  echo ""
  echo "Running terraform validate..."
  if ! terraform validate; then
    echo "Terraform validation failed."
    exit 1
  fi
  echo "Terraform validation passed."
else
  echo ""
  echo "Skipping terraform validate (.terraform not initialized)."
  echo "Run 'terraform init' in terraform/ to enable validation."
fi
