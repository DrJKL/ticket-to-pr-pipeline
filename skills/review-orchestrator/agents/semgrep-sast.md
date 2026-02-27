# B2: Semgrep SAST

Runs Semgrep static application security testing with auto-configured rules for JS/TS/Vue.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Deterministic tool - no [fallback cascade](../reference/fallback-cascade.md) needed.

```bash
# Run against changed files
semgrep --config=auto --json --quiet {changed_files} 2>/dev/null || true

# Or scan specific directory
semgrep --config=auto --json --quiet --include='*.ts' --include='*.js' --include='*.vue' {REPO_PATH}
```

## What Semgrep Catches

With `--config=auto`, Semgrep loads community-maintained rules for:

- **Security vulnerabilities:** injection, XSS, SSRF, path traversal, open redirect
- **Dangerous patterns:** eval(), innerHTML, dangerouslySetInnerHTML, exec()
- **Crypto issues:** weak hashing, hardcoded secrets, insecure random
- **Best practices:** missing security headers, unsafe deserialization
- **Framework-specific:** Express, React, Vue security patterns

## Output Parsing

The Task subagent must:

1. Run semgrep with `--json` flag
2. Parse the JSON output (`.results[]` array)
3. Map each result to the [standard format](../reference/output-format.md):
   - Semgrep `ERROR` severity → `critical`
   - Semgrep `WARNING` severity → `major`
   - Semgrep `INFO` severity → `minor`
   - All findings get category `security`
4. Include the semgrep rule ID in the title for reference
5. Output in `## Agent: semgrep-sast` format

## Task Prompt

```
Run Semgrep SAST analysis on the changed files.

Changed files: {FILES_LIST}
Repo path: {REPO_PATH}

Steps:
1. Run: semgrep --config=auto --json --quiet {files} 2>/dev/null || true
2. Parse the JSON output (.results array)
3. Convert each finding to standard format:

## Agent: semgrep-sast

### Findings

#### [{SEVERITY_CODE}{N}] {check_id}: {message}
- **File:** `{path}:{start.line}`
- **Severity:** critical | major | minor
- **Category:** security
- **Description:** {extra.message}. Rule: {check_id}
- **Suggestion:** {extra.fix or general remediation}

If semgrep is not installed or produces no findings, output:
## Agent: semgrep-sast
### Findings
No issues found.
```

## Fallback

If semgrep is not installed:

1. Log: `"Semgrep not installed. Install: pip3 install semgrep"`
2. Output `Skipped: semgrep not installed` in agent section
3. Non-blocking - other agents continue

## Error Handling

| Error                    | Action                              |
| ------------------------ | ----------------------------------- |
| semgrep not installed    | Skip, note in summary               |
| Config download fails    | Skip, note in summary               |
| Parse error on file      | Skip file, continue with others     |
| Timeout (>60s)           | Kill, report partial results        |
