# C1: Regression Risk Reviewer

Detects potential regressions by analyzing git blame history of modified lines. Uses the existing `regression-risk-reviewer` skill.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Dispatched as a Task subagent. No [fallback cascade](../reference/fallback-cascade.md) needed - runs within the orchestrating amp session.

## Method

1. Get the list of changed files and their modified line ranges
2. Run `git blame` on those lines in the pre-change state
3. Check if any modified lines were previously part of a bugfix commit (commit message contains "fix", "bug", "patch", "hotfix", "revert")
4. Flag lines where a previous bugfix is being modified - these are regression risk areas

## Task Prompt

```
Perform regression risk analysis on the current changes using git blame.

Changed files: {FILES_LIST}

Steps:
1. For each changed file, run: git diff HEAD~1 -- {file}
2. Extract the modified line ranges from the diff
3. For each modified line, check git blame in the parent commit:
   git blame HEAD~1 -L {start},{end} -- {file}
4. Look for blame commits whose messages match bugfix patterns:
   - Contains: fix, bug, patch, hotfix, revert, regression, CVE
   - Ignore: "fix lint", "fix typo", "fix format", "fix style"
5. For each bugfix line being modified, report as a finding

Output format:

## Agent: regression-risk

### Findings

#### [{SEVERITY_CODE}{N}] Modifying previous bugfix: {commit_subject}
- **File:** `{file}:{line}`
- **Severity:** major
- **Category:** logic
- **Description:** Line {line} was last changed in commit {short_sha} ("{commit_subject}") which was a bugfix. Modifying this line risks reintroducing the original bug. Original fix date: {commit_date}.
- **Suggestion:** Verify the original bug scenario still works after this change. Consider adding a regression test if one doesn't exist.

If no bugfix lines are being modified, output:
## Agent: regression-risk
### Findings
No issues found.
```

## Error Handling

| Error                    | Action                              |
| ------------------------ | ----------------------------------- |
| Shallow clone (no blame) | Skip, note: "shallow clone"        |
| File renamed             | Try blame with --follow             |
| Binary file              | Skip file                           |
