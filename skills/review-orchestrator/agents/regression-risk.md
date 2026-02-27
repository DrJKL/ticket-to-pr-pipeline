# C1: Regression Risk Reviewer

Detects potential regressions by analyzing git blame history of modified lines. Uses the existing `regression-risk-reviewer` skill.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Dispatched as a Task subagent. No [fallback cascade](../reference/fallback-cascade.md) needed - runs within the orchestrating amp session.

## Method

1. Get the list of changed files and their modified line ranges
2. Run `git blame` on those lines in the pre-change state (using the base ref, NOT `HEAD~1`)
3. Check if any modified lines were previously part of a bugfix commit (commit message contains "fix", "bug", "patch", "hotfix", "revert")
4. **Verify** that the blamed commit is NOT one of the PR's own commits (otherwise it's a false positive)
5. Flag lines where a previous bugfix is being modified - these are regression risk areas

## Important: Base Ref for PR Reviews

**Never use `HEAD~1` as the diff base when reviewing a PR.** Use the base ref provided by the orchestrator (e.g., `origin/main`).

- `HEAD~1` compares against the PR's own prior commit, which causes false positives: lines added/modified within the PR are blamed to the PR's own commits, which may have "fix" in their messages.
- `origin/${BASE}...HEAD` compares against the merge base, showing only lines changed by this PR relative to the target branch.

The orchestrator passes the base ref. Use it for both `git diff` and `git blame`:
- Diff: `git diff origin/${BASE}...HEAD -- {file}`
- Blame pre-change state: `git blame origin/${BASE} -L {start},{end} -- {file}`

## Task Prompt

```
Perform regression risk analysis on the current changes using git blame.

Changed files: {FILES_LIST}
Base ref: {BASE_REF}  (e.g., "origin/main")

Steps:
1. Get the PR's own commits: PR_COMMITS=$(git log --format=%H {BASE_REF}..HEAD)
2. For each changed file, run: git diff {BASE_REF}...HEAD -- {file}
3. Extract the modified line ranges from the diff (lines removed or changed in the base version)
4. For each modified line, check git blame in the BASE version:
   git blame {BASE_REF} -L {start},{end} -- {file}
5. Look for blame commits whose messages match bugfix patterns:
   - Contains: fix, bug, patch, hotfix, revert, regression, CVE
   - Ignore: "fix lint", "fix typo", "fix format", "fix style"
6. **CRITICAL: Filter out false positives.** If the blamed commit SHA is in PR_COMMITS, skip it — that's the PR's own commit, not a prior bugfix.
7. For each verified bugfix line being modified, report as a finding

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

## Shallow Clone Limitations

When reviewing external PRs cloned with `--depth=100`, `git blame` may not have full history. If blame fails with "no such path in revision" or shows truncated history:
- Report only findings where blame succeeds
- Note in output: "Shallow clone — blame history limited to ~100 commits"

## Error Handling

| Error                    | Action                              |
| ------------------------ | ----------------------------------- |
| Shallow clone (no blame) | Skip, note: "shallow clone"        |
| Blame shows PR's own SHA | **Skip finding** (false positive)   |
| File renamed             | Try blame with --follow             |
| Binary file              | Skip file                           |
