# B4: Import Graph Analysis

Runs `dependency-cruiser` to validate import rules, detect circular dependencies, and enforce layer boundaries. Deterministic — parses JSON output into standard format.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Deterministic tool — no [fallback cascade](../reference/fallback-cascade.md). Runs `npx depcruise` directly.

## Prerequisites

- Node.js and npx available
- For full analysis: `dependency-cruiser` in devDependencies OR available globally
- TypeScript config if the project uses TS (auto-detected)

## Method

1. Check if dependency-cruiser is available: `npx depcruise --version`
2. Run against changed files with JSON output
3. Parse violations from JSON into standard format

## Task Prompt

```
Run dependency-cruiser import graph analysis on the changed files.

Changed files: {FILES_LIST}
Repo path: {REPO_PATH}

Steps:

1. Check tool availability:
   npx depcruise --version

2. If a .dependency-cruiser.js or .dependency-cruiser.cjs config exists, use it:
   npx depcruise --output-type json {changed_directories} 2>/dev/null

   If no config exists, run with built-in defaults:
   npx depcruise --no-config --output-type json --validate {changed_directories} 2>/dev/null

3. Also check for circular dependencies specifically:
   npx depcruise --no-config --output-type json --do-not-follow "node_modules" --include-only "^src" src 2>/dev/null | jq '.output.modules[] | select(.circular == true)'

4. Parse the JSON output. Each violation has:
   - rule.name: the violated rule
   - rule.severity: error, warn, info
   - from: importing module
   - to: imported module

5. Map violations to standard format:
   - error → major
   - warn → minor
   - info → nitpick
   - Circular dependencies → major (category: architecture)
   - Orphan modules → nitpick (category: dx)

Output format:

## Agent: import-graph

### Findings

#### [{SEVERITY_CODE}{N}] {rule_name}: {from} → {to}
- **File:** `{from_path}:{line}`
- **Severity:** major | minor | nitpick
- **Category:** architecture
- **Description:** Import from `{from}` to `{to}` violates rule "{rule_name}". {explanation}
- **Suggestion:** {how to fix — usually move the import or extract an interface}

If dependency-cruiser is not available, output:
## Agent: import-graph
### Findings
Skipped: dependency-cruiser not available (npx depcruise not found)

If no violations found, output:
## Agent: import-graph
### Findings
No issues found.
```

## What It Catches

| Rule                     | What It Detects                                         |
| ------------------------ | ------------------------------------------------------- |
| `no-circular`            | Circular dependency chains (A → B → C → A)              |
| `no-orphans`             | Modules with no incoming or outgoing dependencies       |
| `not-to-dev-dep`         | Production code importing devDependencies               |
| `no-duplicate-dep-types` | Same dependency in multiple sections of package.json    |
| Custom layer rules       | Import direction violations (e.g., platform → renderer) |

## Repo-Specific Config

If the repo has a `.dependency-cruiser.js` config, it may define custom rules for layer boundaries. Use it. Otherwise fall back to built-in defaults which check circular deps, orphans, and dev-dep imports.

For ComfyUI_frontend, if a config exists with layer rules matching the DDD structure (`base → platform → workbench → renderer`), dependency-cruiser will automatically enforce import direction.

## Error Handling

| Error                     | Action                            |
| ------------------------- | --------------------------------- |
| npx not available         | Skip, note in summary             |
| depcruise not installed   | Skip, note in summary             |
| Config parse error        | Run with `--no-config --validate` |
| Timeout (>60s)            | Kill, skip, note in summary       |
| Too many violations (>50) | Report first 20, note total count |
