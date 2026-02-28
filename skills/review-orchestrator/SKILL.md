---
name: review-orchestrator
description: 'Dispatch 22 parallel review agents, compile feedback, triage for human decision. Use after quality gates pass.'
---

# Review Orchestrator

Dispatches 22 review agents in parallel, compiles findings to disk, presents triaged results.

**References:** [agents/](./agents/README.md) | [output format](./reference/output-format.md) | [severity scale](./reference/severity-definitions.md)

## Context Budget Rules

This skill is designed for minimal parent-thread token usage. **Never inline large text into chat.**

1. **Diffs, file lists, and PR context live on disk** in `.review-orch/` — never paste them into Task prompts
2. **Agent findings are written to disk** — agents return only a 3-line receipt to parent
3. **Compilation is delegated** to a compiler subagent — parent never reads raw agent output
4. **Triage display is paginated** — Critical+Major first, then Minor+Nitpick on request

## Agent Groups

| Group | Agents | Method |
| ----- | ------ | ------ |
| **A: AI Reviewers** | A1-A16 (see [agents/](./agents/README.md)) | Task subagents reading from disk |
| **B: Static Analysis** | B1-B4 | Deterministic tools, parse JSON output |
| **C: Skill-Based** | C1 Regression Risk, C2 Pattern Compliance | Task subagents |

## Prerequisite

Must be inside a local git repo. For external PRs, the calling skill checks out the branch first.

## Mandatory Dispatch Checklist

| Agent | Skip conditions |
| ----- | --------------- |
| A1 CodeRabbit | CLI not installed AND no bot comments |
| A2-A11, A13, A15-A16 | **Never skip** |
| A12 Accessibility | No .vue/.tsx/.jsx in diff |
| A14 Vue Patterns | No .vue in diff |
| B1 SonarJS | npx unavailable or no node_modules |
| B2 Semgrep | semgrep not installed |
| B3 Dep & Secrets | pnpm/gitleaks not installed |
| B4 Import Graph | depcruise not installed |
| C1 Regression Risk | Shallow clone (no blame history) |
| C2 Pattern Compliance | **Never skip** |

**Minimum viable:** A2-A11, A13, A15-A16 + C2.

## Workflow

### 1. Gather Context to Disk

```bash
# Determine base ref (origin/main for PRs, HEAD~1 for local)
BASE="origin/main"

# Write review bundle — output is a short summary, NOT the diff
bash skills/review-orchestrator/scripts/gather-context.sh "$BASE" "PR title and context here"
```

This creates `.review-orch/` with `changed-files.txt`, `diff.patch`, `context.md`, and `agents/` dir.

**NEVER paste diff or file list into chat.** Only note the file count and diff size from the script output.

### 2. Dispatch All Agents in Parallel

Dispatch agents in a **single parallel batch** of Task calls. Each Task prompt must be SHORT — pass file paths, not content:

**Task prompt template:**

```
Review code changes in repo at: {REPO_PATH}

1. Read your instructions: skills/review-orchestrator/agents/{agent-id}.md
2. Read the review bundle from disk:
   - Changed files: .review-orch/changed-files.txt
   - Diff: .review-orch/diff.patch
   - Context: .review-orch/context.md
   - Base ref: {BASE_REF}
3. Use Read/Grep/Bash to examine full files as needed.
4. Write findings to: .review-orch/agents/{agent-id}.findings.md
5. Return ONLY this receipt:
   Agent: {agent-id}
   Findings: critical=N major=N minor=N nitpick=N
   File: .review-orch/agents/{agent-id}.findings.md
```

**B-group agents** run their tool first, then parse output:
- B1: `npx eslint --format json {files}` → parse
- B2: `semgrep --config=auto --json {files}` → parse
- B3: `pnpm audit --json` + `gitleaks detect` → parse
- B4: `npx depcruise --output-type json {dirs}` → parse

**A1 (CodeRabbit)**: try CLI first (`which coderabbit`), then check for bot comments via `gh api`, skip only if both fail.

**A8 (Ecosystem Compat)**: must use `mcp__comfy_codesearch__search_code` for changed exports.

After dispatch, log:
```
Dispatched: {list} ({count} agents)
Skipped: {list with reasons, or "none"}
```

### 3. Compile Findings (Delegated)

Dispatch ONE compiler Task subagent:

```
Compile review findings from .review-orch/agents/*.findings.md in repo at {REPO_PATH}.

1. Read all .findings.md files in .review-orch/agents/
2. Merge into a single list
3. Deduplicate: same file:line + similar description = one finding with "Found by: {agents}"
4. Resolve severity conflicts: use higher severity, note both
5. Sort: Critical → Major → Minor → Nitpick
6. Write compiled output to .review-orch/compiled.md using this format:

# Code Review Summary
## Statistics
- Agents: {dispatched}/{total} (skipped: {list})
- Findings: {total} (critical={n} major={n} minor={n} nitpick={n})
- Duplicates removed: {n}

## Critical Issues
### [C1] {Title}
- **File:** `path:line` | **Source:** {agents} | **Issue:** {desc} | **Fix:** {suggestion}

## Major Issues
### [M1] {Title}
- **File:** `path:line` | **Source:** {agents} | **Issue:** {desc} | **Fix:** {suggestion}

## Minor Issues
- [m1] `path:line` - {desc} (source: {agent})

## Nitpicks
- [N1] `path:line` - {desc} (source: {agent})

7. Return ONLY: finding counts and path to compiled.md
```

### 4. Present Triage (Paginated)

Read `.review-orch/compiled.md` and show findings in chunks to save context:

**First:** Show statistics + Critical + Major findings. Then:

```
{X} findings from {Z} agents. Showing {critical+major} Critical/Major above.
{minor+nitpick} Minor/Nitpick findings in .review-orch/compiled.md.

Type "more" to see Minor+Nitpick, or triage now:
- "C1, M1, M3" - select specific items
- "all critical" / "all major" / "all" - bulk select
- "skip N1, N2" - exclude items
- "clarify M2" - need more info
```

Wait for human decision.

### 5. Save Triage Decisions

Append to `.review-orch/compiled.md`:

```markdown
## Triage Decisions
- Selected: ["C1", "M1"]
- Skipped: ["N1"]
- Timestamp: {ISO}
```

### 6. Handoff or Implement

**For external PR reviews:** The calling skill (reviewing-external-prs) handles comment posting in a new thread. Stop here and report:

```
Review complete. Artifacts in .review-orch/:
- compiled.md: {N} findings ({selected} selected for posting)
- agents/*.findings.md: raw agent output

Handoff to comment-posting phase.
```

**For internal reviews:** Dispatch fix subagents per selected item, then re-run quality gates.

## Severity Definitions

| Severity | Action |
| -------- | ------ |
| Critical | Must fix before PR |
| Major | Should fix |
| Minor | Consider fixing |
| Nitpick | Optional |

## Common Mistakes

1. **Do NOT inline diffs/file lists into Task prompts** — pass `.review-orch/` file paths
2. **Do NOT read agent output into parent** — agents write to disk, return receipts only
3. **Do NOT compile findings in the parent thread** — delegate to compiler subagent
4. **Do NOT show all findings at once** — paginate Critical+Major first
5. **Do NOT dispatch agents sequentially** — single parallel batch
6. **Do NOT skip A3/A4** — always relevant
7. **Do NOT use `gh pr diff`** — use `git diff` from local checkout
8. **Do NOT use `HEAD~1` for PR reviews** — use `origin/${BASE}...HEAD`
9. **Do NOT run tests or install deps** in temp clones
