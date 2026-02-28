---
name: review-orchestrator
description: 'Dispatch 22 parallel review agents, compile feedback, triage for human decision. Use after quality gates pass.'
---

# Review Orchestrator

Dispatches 22 review agents across three groups in parallel, compiles and deduplicates findings, and presents a triaged list for human decision.

**Agent catalog:** [agents/README.md](./agents/README.md)
**Output format:** [reference/output-format.md](./reference/output-format.md)
**Severity scale:** [reference/severity-definitions.md](./reference/severity-definitions.md)

## Agent Groups

| Group | Agents | Method | Details |
| ----- | ------ | ------ | ------- |
| **A: AI Reviewers** | A1 CodeRabbit, A2 Bug Hunter, A3 Security Auditor, A4 Performance Profiler, A5 Architecture Reviewer, A6 DX & Readability, A7 Test Quality, A8 Ecosystem Compat, A9 DDD Structure, A10 Error Handling, A11 API Contract, A12 Accessibility, A13 Memory Leak, A14 Vue Patterns, A15 Doc Freshness, A16 Complexity | Task subagents with full file access | Each agent has a specialized prompt in [agents/](./agents/) |
| **B: Static Analysis** | B1 SonarJS Lint, B2 Semgrep SAST, B3 Dependency & Secrets, B4 Import Graph | Deterministic tools run locally | Parse JSON output into standard format |
| **C: Skill-Based** | C1 Regression Risk, C2 Pattern Compliance | Task subagents | Use git blame and AGENTS.md conventions |

## Prerequisite: Local Checkout

**This skill requires running inside a local git repository.** All agents need access to the full codebase, not just a diff.

- For internal reviews: you're already in the repo
- For external PR reviews: the calling skill (reviewing-external-prs) checks out the branch locally BEFORE invoking this orchestrator. The clone may be shallow (`--depth=100`) — B-group tools and deep blame history may be unavailable.

If you are not in a git repo, stop and checkout first.

## Mandatory Dispatch Checklist

**You MUST dispatch every agent or explicitly log why it was skipped.** Do not silently omit agents.

| Agent | Mandatory? | Skip conditions |
| ----- | ---------- | --------------- |
| A1 CodeRabbit | Yes | CLI not installed, rate limited. For PRs with existing bot comments, parse those instead. |
| A2 Bug Hunter | **ALWAYS** | Never skip |
| A3 Security Auditor | **ALWAYS** | Never skip |
| A4 Performance Profiler | **ALWAYS** | Never skip |
| A5 Architecture Reviewer | **ALWAYS** | Never skip |
| A6 DX & Readability | **ALWAYS** | Never skip |
| A7 Test Quality | **ALWAYS** | Never skip |
| A8 Ecosystem Compat | **ALWAYS** | Never skip |
| A9 DDD Structure | **ALWAYS** | Never skip |
| A10 Error Handling | **ALWAYS** | Never skip |
| A11 API Contract | **ALWAYS** | Never skip |
| A12 Accessibility | Yes | No .vue/.tsx/.jsx files in diff |
| A13 Memory Leak | **ALWAYS** | Never skip |
| A14 Vue Patterns | Yes | No .vue files in diff |
| A15 Doc Freshness | **ALWAYS** | Never skip |
| A16 Complexity | **ALWAYS** | Never skip |
| B1 SonarJS Lint | Yes | npx unavailable, eslint errors |
| B2 Semgrep SAST | Yes | semgrep not installed |
| B3 Dep & Secrets | Yes | pnpm/gitleaks not installed |
| B4 Import Graph | Yes | dependency-cruiser not installed, npx unavailable |
| C1 Regression Risk | Yes | Shallow clone (no blame history). Must receive base ref — never use HEAD~1 for PR reviews. |
| C2 Pattern Compliance | **ALWAYS** | Never skip |

**Minimum viable review:** A2-A11, A13, A15-A16 + C2 must ALWAYS run.

## When to Use

- Quality gates have passed (lint, typecheck, tests)
- Code changes are ready for review
- Before creating a PR
- When reviewing an external PR (via reviewing-external-prs skill, which checks out locally first)

## Configuration

Uses the **production API** by default for pipeline integration (optional).

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

For write operations: `export PIPELINE_API_KEY="..."`

## Workflow

### 0. Verify Local Checkout

```bash
# Confirm we're in a git repo
git rev-parse --is-inside-work-tree

# Confirm current branch
git branch --show-current

# Check tool availability (optional)
bash skills/review-orchestrator/scripts/setup-tools.sh --check-only
```

If not in a git repo, stop. The calling skill must checkout first.

### 1. Gather Context

```bash
# Determine the base to diff against
# For PRs: origin/main or origin/master
# For local changes: HEAD~1
BASE="origin/main"  # adjust as needed

# Changed files list
FILES=$(git diff "${BASE}...HEAD" --name-only)

# Full diff
DIFF=$(git diff "${BASE}...HEAD")

# Optional: pipeline ticket context
TICKET=$(curl -s "${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}/public/tickets/${TICKET_ID}" 2>/dev/null || echo "")
```

### 2. Dispatch All 22 Agents in Parallel

Use the Task tool to dispatch ALL agents simultaneously. **You MUST dispatch them in a SINGLE parallel batch** — do not dispatch sequentially.

Each Task subagent receives:
1. The agent's review prompt (from its markdown in [agents/](./agents/))
2. The full diff text
3. The list of changed files
4. The repo path so it can read full files for context
5. Any ticket/PR context

**Task prompt template for each agent:**

```
You are reviewing code changes in the repository at: {REPO_PATH}

Read the agent instructions at: skills/review-orchestrator/agents/{agent-id}.md
Then review the following changes using those instructions.

You have full access to the repository. Read any file you need for context using the Read tool.

Base ref for diffs: {BASE_REF} (e.g., "origin/main"). Use this instead of HEAD~1.

Changed files:
{FILES}

Diff:
{DIFF}

PR/Ticket context: {CONTEXT}

Output your findings in the standard format documented in the agent instructions.
```

**For B-group agents**, the Task prompt should run the actual tool and parse output:
- B1: `npx eslint --config ... --format json {files}`
- B2: `semgrep --config=auto --json {files}`
- B3: `pnpm audit --json` + `gitleaks detect`
- B4: `npx depcruise --output-type json {dirs}` (import graph validation + circular deps)

**For A1 (CodeRabbit)**, try these in order:
1. Check if CLI is installed: `which coderabbit`. If yes, run `coderabbit --prompt-only --type committed`.
2. If CLI unavailable AND a PR number is provided, check for existing bot comments:
   ```bash
   gh api repos/<OWNER>/<REPO>/pulls/<PR_NUMBER>/comments --jq '[.[] | select(.user.login == "coderabbitai")]'
   ```
   If bot comments exist, parse those into standard format.
3. If neither works, skip A1 with reason.

**Do NOT skip A1 just because no bot comments exist.** "No bot comments" + "CLI not installed" = skip. "No bot comments" + "CLI installed" = run CLI.

**For A8 (Ecosystem Compat)**, the Task must use `mcp__comfy_codesearch__search_code` to search for changed exports across the custom node ecosystem.

**After dispatching, immediately log:**

```
Dispatched: A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A12, A13, A14, A15, A16, B1, B2, B3, B4, C1, C2 (22 agents)
Skipped: {list with reasons, or "none"}
```

### 3. Compile and Deduplicate

After ALL agents complete:

1. **Collect** all `## Agent: {id}` sections from agent outputs
2. **Merge** findings into a single list
3. **Deduplicate**: same file:line + similar description = one finding with "Found by: {agent1}, {agent2}"
4. **Resolve conflicts**: different severities for same issue → use higher severity, note both opinions
5. **Group by file** for readability
6. **Sort by severity**: Critical → Major → Minor → Nitpick

### 4. Generate FULL Review Summary

**You MUST show ALL findings, not a condensed subset.** Every finding from every agent must appear in the compiled list.

````markdown
# Code Review Summary

## Statistics
- Agents dispatched: {count}/22 (skipped: {list with reasons})
- Total findings: {count}
- Critical: {count} | Major: {count} | Minor: {count} | Nitpick: {count}
- Duplicates removed: {count}

## Critical Issues (Must Fix)

### [C1] {Title}
- **File:** `path/to/file.ts:42`
- **Source:** {agent1}, {agent2}
- **Issue:** {description}
- **Fix:**
```typescript
// suggested fix
```

## Major Issues (Should Fix)

### [M1] {Title}
- **File:** `path/to/file.ts:55`
- **Source:** {agent}
- **Issue:** {description}
- **Fix:** {suggestion}

## Minor Issues (Consider)

### [m1] {Title}
- **File:** `path/to/file.ts:10`
- **Source:** {agent}
- **Issue:** {description}

## Nitpicks (Optional)

- [N1] `file.ts:10` - {description} (source: {agent})

## Conflicting Opinions

### {Topic}
- **{Agent1} says:** {opinion} (severity: {level})
- **{Agent2} says:** {opinion} (severity: {level})
- **Recommendation:** {which to follow and why}

## Skipped Agents
- {agent}: {reason}
````

### 5. Present Triage Interface

```
Review complete. {X} findings across {Y} files from {Z}/22 agents.

For each finding, respond with:
- Numbers to implement: "C1, M1, M3"
- "all critical" - implement all critical
- "all major" - implement all critical + major
- "all" - implement everything
- "skip N1, N2" - skip specific items
- "clarify M2" - need more info

Your response:
```

Wait for human decision.

### 6. Save Review Locally

Save to `review-comments.md`:

```markdown
# Code Review - {date}

{full review summary from step 4}

## Triage Decisions
- Selected: ["C1", "M1", "M2"]
- Skipped: ["N1", "N2"]
- Timestamp: {ISO timestamp}
```

### 7. Handle Implementation

For selected items:

- Dispatch fix subagents per item, OR
- Return to implementation phase with specific fix list

After fixes, re-run affected quality gates to verify.

## Severity Definitions

See [reference/severity-definitions.md](./reference/severity-definitions.md) for full definitions.

| Severity | Action             |
| -------- | ------------------ |
| Critical | Must fix before PR |
| Major    | Should fix         |
| Minor    | Consider fixing    |
| Nitpick  | Optional           |

## Fallback Behavior

- **Primary method:** Task subagents (always available, agents can read full files)
- **Optional optimization:** Headless CLI via [run-headless-review.sh](./scripts/run-headless-review.sh) for model diversity
- If CodeRabbit unavailable: skip A1, note reason
- If static tools missing (B-group): skip that agent, note reason

## Common Mistakes to Avoid

1. **Do NOT silently skip agents.** Every agent must be dispatched or explicitly logged as skipped with a reason.
2. **Do NOT dispatch agents sequentially.** Use a single parallel batch of Task calls. All 22 agents dispatch at once.
3. **Do NOT condense the findings list.** Show ALL findings in the review summary before triage.
4. **Do NOT skip A3 (Security) or A4 (Performance).** They are always relevant.
5. **Do NOT use `gh pr diff`.** You are in a local checkout — use `git diff` for the full diff with file context.
6. **Do NOT tell agents they lack workspace access.** They are Task subagents with full Read/Grep/Bash access to the local checkout.
7. **Do NOT skip A1 because no bot comments exist.** Try the CLI first. Only skip if CLI is unavailable AND no bot comments exist.
8. **Do NOT run tests or install dependencies** in temp clones. The checkout is for code review only.
9. **Do NOT use `HEAD~1` as diff base for PR reviews.** Use `origin/${BASE}...HEAD` where BASE is the PR's target branch. `HEAD~1` compares against the PR's own commits, producing false positives.

## Notes

- Review orchestrator does not change ticket state — stays in IMPLEMENTATION
- Ticket context comes from the API (optional) or PR description
- Review output saved locally as `review-comments.md`
- Agent prompts live in [agents/](./agents/) for easy iteration
- All agents run from a local checkout with full file access
