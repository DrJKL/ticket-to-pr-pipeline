# B3: Dependency & Secrets Scan

Batched agent running dependency vulnerability audit and secrets detection in one pass.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Deterministic tools - no [fallback cascade](../reference/fallback-cascade.md) needed. Runs two tools sequentially.

```bash
# Dependency audit
pnpm audit --json 2>/dev/null || true

# Secrets detection (scan only changed files for speed)
gitleaks detect --no-banner --report-format json --source {REPO_PATH} 2>/dev/null || true

# Or scan specific commits
gitleaks detect --no-banner --report-format json --log-opts="HEAD~1..HEAD" --source {REPO_PATH}
```

## What This Catches

### pnpm audit

- Known CVEs in dependencies
- Vulnerable transitive dependencies
- Severity levels from npm advisory database

### gitleaks

- API keys and tokens in code
- AWS credentials, GCP service account keys
- Database connection strings with passwords
- Private keys and certificates
- Generic high-entropy secrets

## Output Parsing

The Task subagent must:

1. Run both tools and collect JSON output
2. Parse pnpm audit JSON:
   - `critical` advisory → `critical` severity
   - `high` advisory → `major` severity
   - `moderate` advisory → `minor` severity
   - `low` advisory → `nitpick` severity
   - Category: `dependency`
3. Parse gitleaks JSON:
   - All findings → `critical` severity (secrets in code are always critical)
   - Category: `security`
4. Combine into single `## Agent: dep-secrets-scan` output

## Task Prompt

```
Run dependency audit and secrets scan.

Repo path: {REPO_PATH}

Steps:
1. Run: pnpm audit --json 2>/dev/null || true
2. Run: gitleaks detect --no-banner --report-format json --source {REPO_PATH} 2>/dev/null || true
3. Parse both JSON outputs
4. Convert to standard format:

## Agent: dep-secrets-scan

### Findings

For dependency vulns:
#### [{SEVERITY_CODE}{N}] Vulnerable dependency: {package}@{version}
- **File:** `package.json`
- **Severity:** critical | major | minor | nitpick
- **Category:** dependency
- **Description:** {advisory title}. CVE: {cve}. Affects: {paths}
- **Suggestion:** Upgrade to {patched_version} or find alternative

For secrets:
#### [{SEVERITY_CODE}{N}] Secret detected: {rule}
- **File:** `{file}:{line}`
- **Severity:** critical
- **Category:** security
- **Description:** {description}. Match: {redacted_match}
- **Suggestion:** Remove secret and rotate credentials. Use environment variables.

If both tools produce no findings, output:
## Agent: dep-secrets-scan
### Findings
No issues found.
```

## Fallback

| Tool not available | Action                                        |
| ------------------ | --------------------------------------------- |
| pnpm not found     | Skip audit, run gitleaks only                 |
| gitleaks not found  | Skip secrets scan, run audit only            |
| Both missing       | Skip entirely, note in summary               |

## Error Handling

| Error                 | Action                              |
| --------------------- | ----------------------------------- |
| pnpm audit fails      | Log, continue with gitleaks         |
| gitleaks fails        | Log, continue with audit results    |
| JSON parse error      | Return raw output with warning      |
