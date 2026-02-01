#!/bin/bash
# Quality checks script for ComfyUI_frontend
# Runs all quality gates and writes structured output optimized for agent consumption
#
# Usage: run-quality-checks.sh [REPO_DIR] [OUTPUT_DIR]
#   REPO_DIR   - Path to repository (default: current directory)
#   OUTPUT_DIR - Where to write reports (default: /tmp/quality-checks)
#
# Output files:
#   failures.txt   - Only failed checks with errors (read this first)
#   summary.txt    - One-line status per check
#   <check>.log    - Full output per check (only if failed)

set -o pipefail

# Arguments with defaults
REPO_DIR="${1:-$(pwd)}"
OUTPUT_DIR="${2:-/tmp/quality-checks}"

# Resolve to absolute path
REPO_DIR="$(cd "$REPO_DIR" 2>/dev/null && pwd)" || {
    echo "ERROR: Cannot access repo directory: $1" >&2
    exit 1
}

# Validate it's a node project
if [[ ! -f "$REPO_DIR/package.json" ]]; then
    echo "ERROR: No package.json in $REPO_DIR" >&2
    exit 1
fi

# Setup output directory (clean slate)
rm -rf "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR"

# Track results
declare -A RESULTS
declare -A DURATIONS

#------------------------------------------------------------------------------
# Node.js Environment Setup
#------------------------------------------------------------------------------
setup_node() {
    # Try nvm first (more common)
    if [[ -f "$HOME/.nvm/nvm.sh" ]]; then
        export NVM_DIR="$HOME/.nvm"
        # shellcheck source=/dev/null
        source "$NVM_DIR/nvm.sh" --no-use 2>/dev/null
        
        # Check for .nvmrc
        if [[ -f "$REPO_DIR/.nvmrc" ]]; then
            local required_version
            required_version=$(cat "$REPO_DIR/.nvmrc")
            
            # Install if not present
            if ! nvm ls "$required_version" &>/dev/null; then
                echo "Installing Node $required_version..." >&2
                nvm install "$required_version" >/dev/null 2>&1
            fi
            
            nvm use "$required_version" >/dev/null 2>&1 || {
                echo "ERROR: Failed to use Node $required_version" >&2
                return 1
            }
        fi
        return 0
    fi
    
    # Try fnm
    if command -v fnm &>/dev/null; then
        eval "$(fnm env --shell bash 2>/dev/null)"
        if [[ -f "$REPO_DIR/.nvmrc" ]]; then
            fnm use --install-if-missing 2>/dev/null || {
                echo "ERROR: fnm failed to set Node version" >&2
                return 1
            }
        fi
        return 0
    fi
    
    # Fallback: check if system node is acceptable
    if command -v node &>/dev/null; then
        local node_major
        node_major=$(node -v | sed 's/v\([0-9]*\).*/\1/')
        if [[ -f "$REPO_DIR/.nvmrc" ]]; then
            local required_major
            required_major=$(cat "$REPO_DIR/.nvmrc" | sed 's/v\?\([0-9]*\).*/\1/')
            if [[ "$node_major" != "$required_major" ]]; then
                echo "ERROR: Node $required_major required, but system has $node_major. Install nvm or fnm." >&2
                return 1
            fi
        fi
        return 0
    fi
    
    echo "ERROR: No Node.js found. Install nvm, fnm, or Node directly." >&2
    return 1
}

#------------------------------------------------------------------------------
# Ensure dependencies are installed
#------------------------------------------------------------------------------
ensure_deps() {
    cd "$REPO_DIR" || return 1
    
    # Check if node_modules exists and is reasonably fresh
    if [[ ! -d "node_modules" ]] || [[ ! -f "node_modules/.pnpm/lock.yaml" ]]; then
        echo "Installing dependencies..." >&2
        pnpm install --frozen-lockfile 2>&1 | tail -5 >&2
        return $?
    fi
    
    # Check if lockfile is newer than node_modules
    if [[ "pnpm-lock.yaml" -nt "node_modules/.pnpm/lock.yaml" ]]; then
        echo "Lockfile changed, updating dependencies..." >&2
        pnpm install --frozen-lockfile 2>&1 | tail -5 >&2
        return $?
    fi
    
    return 0
}

#------------------------------------------------------------------------------
# Run a single check
#------------------------------------------------------------------------------
run_check() {
    local name="$1"
    local cmd="$2"
    local start_time end_time duration
    local exit_code
    local log_file="$OUTPUT_DIR/${name}.log"
    
    start_time=$(date +%s.%N)
    
    # Run in repo directory, capture output
    cd "$REPO_DIR" || return 1
    
    # Execute and capture
    eval "$cmd" > "$log_file" 2>&1
    exit_code=$?
    
    end_time=$(date +%s.%N)
    duration=$(echo "$end_time - $start_time" | bc 2>/dev/null || echo "?")
    
    DURATIONS[$name]="${duration%.*}s"
    
    if [[ $exit_code -eq 0 ]]; then
        RESULTS[$name]="PASS"
        # Remove log file for passing checks (no need to read)
        rm -f "$log_file"
    else
        RESULTS[$name]="FAIL"
        # Keep log file, will be included in failures.txt
    fi
    
    return $exit_code
}

#------------------------------------------------------------------------------
# Extract concise error summary from log
#------------------------------------------------------------------------------
extract_errors() {
    local log_file="$1"
    local max_lines="${2:-30}"
    
    if [[ ! -f "$log_file" ]]; then
        return
    fi
    
    # For different tools, extract relevant lines
    local filename
    filename=$(basename "$log_file" .log)
    
    case "$filename" in
        typecheck)
            # vue-tsc outputs errors directly, grep for error lines
            grep -E "^(src/|packages/|apps/|error TS)" "$log_file" | head -n "$max_lines"
            ;;
        lint)
            # oxlint and eslint output - get error lines
            grep -E "(error|warning|✖|×|Error:)" "$log_file" | grep -v "^$" | head -n "$max_lines"
            ;;
        format)
            # oxfmt shows files that need formatting
            grep -E "^(Would|src/|packages/|apps/)" "$log_file" | head -n "$max_lines"
            ;;
        *)
            # Generic: last N lines, skip empty
            tail -n "$max_lines" "$log_file" | grep -v "^$"
            ;;
    esac
}

#------------------------------------------------------------------------------
# Main
#------------------------------------------------------------------------------
main() {
    echo "Quality checks for: $REPO_DIR" >&2
    echo "Output directory: $OUTPUT_DIR" >&2
    echo "" >&2
    
    # Setup environment
    setup_node || exit 1
    ensure_deps || exit 1
    
    echo "Node: $(node -v), pnpm: $(pnpm -v)" >&2
    echo "" >&2
    
    # Run checks (order matters - format before lint)
    echo "Running format..." >&2
    run_check "format" "pnpm format"
    
    echo "Running lint..." >&2
    run_check "lint" "pnpm lint:fix"
    
    echo "Running typecheck..." >&2
    run_check "typecheck" "pnpm typecheck"
    
    # Optional checks (comment out if not needed)
    # echo "Running stylelint..." >&2
    # run_check "stylelint" "pnpm stylelint:fix"
    
    # echo "Running knip..." >&2
    # run_check "knip" "pnpm knip"
    
    # echo "Running tests..." >&2
    # run_check "test" "pnpm test:unit"
    
    #--------------------------------------------------------------------------
    # Generate summary.txt (minimal, one line per check)
    #--------------------------------------------------------------------------
    {
        for check in format lint typecheck; do
            printf "%-12s %s  %s\n" "$check" "${RESULTS[$check]:-SKIP}" "${DURATIONS[$check]:-}"
        done
    } > "$OUTPUT_DIR/summary.txt"
    
    #--------------------------------------------------------------------------
    # Generate failures.txt (only if there are failures)
    #--------------------------------------------------------------------------
    local has_failures=0
    for check in "${!RESULTS[@]}"; do
        if [[ "${RESULTS[$check]}" == "FAIL" ]]; then
            has_failures=1
            break
        fi
    done
    
    if [[ $has_failures -eq 1 ]]; then
        {
            echo "FAILED CHECKS:"
            echo ""
            for check in format lint typecheck; do
                if [[ "${RESULTS[$check]}" == "FAIL" ]]; then
                    echo "=== $check ==="
                    extract_errors "$OUTPUT_DIR/${check}.log" 50
                    echo ""
                fi
            done
        } > "$OUTPUT_DIR/failures.txt"
    fi
    
    #--------------------------------------------------------------------------
    # Print final status to stdout (what agent sees)
    #--------------------------------------------------------------------------
    echo ""
    echo "=== QUALITY CHECK RESULTS ==="
    cat "$OUTPUT_DIR/summary.txt"
    echo ""
    
    if [[ $has_failures -eq 1 ]]; then
        echo "FAILED - See $OUTPUT_DIR/failures.txt"
        echo ""
        echo "--- Failure Details ---"
        cat "$OUTPUT_DIR/failures.txt"
        exit 1
    else
        echo "ALL CHECKS PASSED"
        exit 0
    fi
}

main "$@"
