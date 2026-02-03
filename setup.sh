#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS_DIR="$SCRIPT_DIR/skills"
TARGET_DIR="$HOME/.claude/skills"

echo "=== Ticket-to-PR Pipeline Setup ==="
echo

# Check/set PIPELINE_DIR
if [ -z "${PIPELINE_DIR:-}" ]; then
    echo "ℹ️  PIPELINE_DIR not set. Add to your shell config:"
    echo "   export PIPELINE_DIR=\"$SCRIPT_DIR\""
    echo
fi

# Check required CLIs
echo "Checking required CLIs..."
missing=()

if ! command -v gh &>/dev/null; then
    missing+=("gh (GitHub CLI)")
fi

if ! command -v coderabbit &>/dev/null; then
    missing+=("coderabbit")
fi

if [ ${#missing[@]} -gt 0 ]; then
    echo "⚠️  Missing required CLIs:"
    for cli in "${missing[@]}"; do
        echo "   - $cli"
    done
    echo
else
    echo "✓ All required CLIs found"
fi

# Create runs directory
echo
echo "Creating runs/ directory..."
mkdir -p "$SCRIPT_DIR/runs"
echo "✓ runs/ directory ready"

# Function to create symlinks for a directory (handles both dirs and files)
create_symlinks() {
    local source_dir="$1"
    local target_dir="$2"
    local type_name="$3"
    
    if [ ! -d "$source_dir" ]; then
        return
    fi
    
    # Check if there's anything to link
    shopt -s nullglob
    local items=("$source_dir"/*)
    shopt -u nullglob
    
    if [ ${#items[@]} -eq 0 ]; then
        return
    fi
    
    echo
    echo "Creating $type_name symlinks in $target_dir..."
    mkdir -p "$target_dir"
    
    for item_path in "${items[@]}"; do
        item_name=$(basename "$item_path")
        target_link="$target_dir/$item_name"
        
        if [ -L "$target_link" ]; then
            rm "$target_link"
        fi
        
        if [ -e "$target_link" ]; then
            echo "   ⚠️  Skipping $item_name (non-symlink exists at target)"
        else
            ln -s "$item_path" "$target_link"
            echo "   ✓ $item_name"
        fi
    done
}

# Create symlinks for skills (check both locations)
create_symlinks "$SCRIPT_DIR/skills" "$HOME/.claude/skills" "skill"
create_symlinks "$SCRIPT_DIR/.claude/skills" "$HOME/.claude/skills" "skill"

# Create symlinks for commands (check both locations)
create_symlinks "$SCRIPT_DIR/commands" "$HOME/.claude/commands" "command"
create_symlinks "$SCRIPT_DIR/.claude/commands" "$HOME/.claude/commands" "command"

echo
echo "=== Setup Complete ==="
echo
echo "Skills are now available via: amp /skill <skill-name>"
echo "Run status checks with: make status"
