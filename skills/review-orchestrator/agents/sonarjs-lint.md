# B1: SonarJS Lint

Runs SonarQube-grade static analysis using eslint-plugin-sonarjs. No server required.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Deterministic tool - no [fallback cascade](../reference/fallback-cascade.md) needed.

```bash
# Run against changed files only
npx --yes eslint \
  --no-eslintrc \
  --config skills/review-orchestrator/configs/eslint.strict.config.js \
  --format json \
  --ext .ts,.js,.vue \
  {changed_files} 2>/dev/null || true
```

## Configuration

Uses the strict config at [`../configs/eslint.strict.config.js`](../configs/eslint.strict.config.js) which enables:

- **Bug detection:** duplicated branches, element overwrite, identical conditions/expressions, one-iteration loops, empty return values
- **Code smells:** cognitive complexity (threshold: 15), duplicate strings, redundant booleans, small switches
- **Security patterns:** via sonarjs recommended ruleset

## Output Parsing

The Task subagent must:

1. Run eslint with `--format json` to get structured output
2. Parse the JSON array of file results
3. Map each eslint message to the [standard format](../reference/output-format.md):
   - `severity 2` (error) → map to `major` severity
   - `severity 1` (warning) → map to `minor` severity
   - Rule IDs starting with `sonarjs/no-` → category `logic`
   - Rule IDs with `cognitive-complexity` → category `dx`
   - Other sonarjs rules → category `style`
4. Output in `## Agent: sonarjs-lint` format

## Task Prompt

```
Run eslint-plugin-sonarjs analysis on the changed files.

Changed files: {FILES_LIST}
Repo path: {REPO_PATH}

Steps:
1. Run: npx --yes eslint --no-eslintrc --config {CONFIG_PATH} --format json --ext .ts,.js,.vue {files} 2>/dev/null || true
2. Parse the JSON output
3. Convert each finding to standard format:

## Agent: sonarjs-lint

### Findings

#### [{SEVERITY_CODE}{N}] {rule-id}: {message}
- **File:** `{filePath}:{line}`
- **Severity:** major (for errors) | minor (for warnings)
- **Category:** logic | dx | style
- **Description:** {message from eslint}
- **Suggestion:** {fix based on the rule}

If eslint produces no output or errors, output:
## Agent: sonarjs-lint
### Findings
No issues found.
```

## Fallback

If `npx` is unavailable or eslint fails to run:

1. Log the error
2. Output `Skipped: {reason}` in the agent section
3. Non-blocking - other agents continue

## Error Handling

| Error                     | Action                              |
| ------------------------- | ----------------------------------- |
| npx not found             | Skip, note in summary               |
| Plugin install fails      | Skip, note in summary               |
| ESLint parse error (Vue)  | Skip file, continue with others     |
| Config not found          | Skip, note in summary               |
