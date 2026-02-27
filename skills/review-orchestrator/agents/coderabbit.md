# A1: CodeRabbit

General code quality review using CodeRabbit's AST-aware analysis engine.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

CodeRabbit has its own CLI and does not use the [fallback cascade](../reference/fallback-cascade.md).

**Try these in order:**

**1. CLI (preferred — always try first):**

```bash
# Check if installed
which coderabbit

# For uncommitted changes
coderabbit --prompt-only --type uncommitted

# For committed changes
coderabbit --prompt-only --type committed
```

**2. Parse existing bot comments (fallback when CLI unavailable):**

If reviewing an external PR AND the CLI is not installed, check if the CodeRabbit bot already commented:

```bash
# Fetch CodeRabbit's review comments
gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json comments --jq '.comments[] | select(.author.login == "coderabbitai")'

# Also check review threads
gh api repos/<OWNER>/<REPO>/pulls/<PR_NUMBER>/reviews --jq '.[] | select(.user.login == "coderabbitai")'
```

Parse the bot's findings and convert them to the [standard output format](../reference/output-format.md).

**3. Skip:** If CLI is not installed AND no bot comments exist, skip with reason.

> **Do NOT skip just because no bot comments exist.** The CLI is the primary method. Bot comments are only a fallback when the CLI is unavailable.

## Prerequisites

- CodeRabbit CLI installed: `which coderabbit`
- Authenticated: `coderabbit auth login`
- Pro tier recommended (8 reviews/hour)

## Rate Limiting

CodeRabbit Pro allows 8 reviews/hour. The orchestrator should track usage and warn if approaching the limit. If the limit is hit, skip this agent and note it in the review summary.

## Output Parsing

CodeRabbit outputs its own format. The Task subagent must parse it into the [standard output format](../reference/output-format.md):

1. Parse each finding from CodeRabbit output
2. Map CodeRabbit severity to standard severity levels
3. Categorize each finding (logic, security, performance, style, etc.)
4. Output in the standard `## Agent: coderabbit` format

## Fallback

If CodeRabbit is unavailable (not installed, auth expired, rate limited):

1. Log the reason: `"CodeRabbit review skipped: {reason}"`
2. Note in the compiled review summary
3. Other agents continue - CodeRabbit is not blocking

## Task Prompt

```
Run CodeRabbit CLI review on the current changes.

Commands:
  cd {REPO_PATH}
  coderabbit --prompt-only --type uncommitted

Parse the output and reformat each finding using this structure:

## Agent: coderabbit

### Findings

#### [{SEVERITY_CODE}{N}] {Title}
- **File:** `path/to/file.ts:{line}`
- **Severity:** critical | major | minor | nitpick
- **Category:** logic | security | performance | style | test | architecture | dx
- **Description:** {description}
- **Suggestion:** {fix}

If CodeRabbit is not available, output:
## Agent: coderabbit
### Findings
Skipped: {reason}
```

## Error Handling

| Error                  | Action                                  |
| ---------------------- | --------------------------------------- |
| CLI not installed      | Skip, note in summary                  |
| Auth expired           | Skip, note in summary                  |
| Rate limit hit         | Skip, note in summary                  |
| Timeout (>120s)        | Kill, skip, note in summary            |
| Parse error            | Return raw output with warning          |
