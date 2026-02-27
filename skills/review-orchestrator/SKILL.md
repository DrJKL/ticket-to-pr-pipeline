---
name: review-orchestrator
description: 'Dispatch 13 parallel review agents, compile feedback, triage for human decision. Use after quality gates pass.'
---

# Review Orchestrator

Dispatches 13 review agents across three groups in parallel, compiles and deduplicates findings, and presents a triaged list for human decision.

**Agent catalog:** [agents/README.md](./agents/README.md)
**Output format:** [reference/output-format.md](./reference/output-format.md)
**Severity scale:** [reference/severity-definitions.md](./reference/severity-definitions.md)

## Agent Groups

| Group | Agents | Method | Details |
| ----- | ------ | ------ | ------- |
| **A: AI Reviewers** | A1 CodeRabbit, A2 Bug Hunter, A3 Security Auditor, A4 Performance Profiler, A5 Architecture Reviewer, A6 DX & Readability, A7 Test Quality, A8 Ecosystem Compat | Task subagents (primary). Optionally headless CLI via [fallback cascade](./reference/fallback-cascade.md). | Each agent has a specialized prompt in [agents/](./agents/) |
| **B: Static Analysis** | B1 SonarJS Lint, B2 Semgrep SAST, B3 Dependency & Secrets | Deterministic tools requiring local checkout | Parse JSON output into standard format |
| **C: Skill-Based** | C1 Regression Risk, C2 Pattern Compliance | Task subagents | Use git blame and AGENTS.md conventions |

## Review Modes

Detect which mode applies BEFORE dispatching agents:

### Internal Mode (local checkout)

You are in a local repository with changes to review. All 13 agents can run.

- Diff via: `git diff HEAD~1` or `git diff main...HEAD`
- B-group tools run locally
- All agents are mandatory

### External PR Mode (reviewing someone else's PR)

You are reviewing a PR via `gh pr diff`. No local worktree with the code.

- Diff via: `gh pr diff <PR_NUMBER> --repo <OWNER/REPO>`
- **B-group (B1-B3) are SKIPPED** — they require local tool execution
- **A-group and C-group still run** — they only need the diff text
- For A1: if CodeRabbit bot already commented on the PR, parse those comments instead of running CLI
- Pipeline ticket verification (step 0) is SKIPPED

## Mandatory Dispatch Checklist

**You MUST dispatch every agent listed below or explicitly log why it was skipped.** Do not silently omit agents.

| Agent | Mandatory? | Skip conditions |
| ----- | ---------- | --------------- |
| A1 CodeRabbit | Yes (internal) / Parse existing (external) | CLI not installed, rate limited, or bot already commented |
| A2 Bug Hunter | **ALWAYS** | Never skip — only needs diff |
| A3 Security Auditor | **ALWAYS** | Never skip — only needs diff |
| A4 Performance Profiler | **ALWAYS** | Never skip — only needs diff |
| A5 Architecture Reviewer | **ALWAYS** | Never skip — only needs diff |
| A6 DX & Readability | **ALWAYS** | Never skip — only needs diff |
| A7 Test Quality | **ALWAYS** | Never skip — only needs diff |
| A8 Ecosystem Compat | **ALWAYS** | Never skip — uses MCP search, only needs diff |
| B1 SonarJS Lint | Internal only | External PR mode (no local checkout) |
| B2 Semgrep SAST | Internal only | External PR mode (no local checkout) |
| B3 Dep & Secrets | Internal only | External PR mode (no local checkout) |
| C1 Regression Risk | Yes (needs git history) | External PR mode without local clone |
| C2 Pattern Compliance | **ALWAYS** | Never skip — reads diff + AGENTS.md |

**Minimum viable review:** A2-A8 + C2 must ALWAYS run. They only need a diff.

## When to Use

- Quality gates have passed (lint, typecheck, tests)
- Code changes are ready for review
- Before creating a PR
- When reviewing an external PR (via reviewing-external-prs skill)

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

For write operations: `export PIPELINE_API_KEY="..."`

## Workflow

### 0. Verify Pipeline Ticket (internal mode only)

Skip this step for external PR reviews.

```bash
curl -s "${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}/public/tickets/${TICKET_ID}" | jq .
```

If no ticket found, run `ticket-intake` first.

### 1. Detect Mode and Gather Context

Determine whether this is internal or external mode, then gather the diff:

**Internal mode:**

```bash
FILES=$(git diff --name-only HEAD~1)
git diff HEAD~1 > /tmp/review-diff.txt
```

**External PR mode:**

```bash
# Get diff from GitHub
gh pr diff <PR_NUMBER> --repo <OWNER/REPO> > /tmp/review-diff.txt
FILES=$(gh pr diff <PR_NUMBER> --repo <OWNER/REPO> --name-only)

# Get PR description for context
gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json title,body
```

Also collect ticket requirements if available (internal mode):

```bash
TICKET=$(curl -s "${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}/public/tickets/${TICKET_ID}")
```

### 2. Dispatch Agents

Dispatch ALL applicable agents in parallel using the Task tool. Each Task subagent receives:
1. The agent's review prompt (from its markdown in [agents/](./agents/))
2. The full diff text
3. The list of changed files
4. Any ticket/PR context

**You MUST dispatch all agents in a SINGLE parallel batch.** Do not dispatch them sequentially.

Read each agent's markdown file in [agents/](./agents/) to get its specific prompt, then dispatch as a Task with that prompt + the diff.

**For each agent, the Task prompt must include:**

```
Read the agent instructions at: skills/review-orchestrator/agents/{agent-id}.md
Then review the following diff using those instructions.

Changed files: {FILES}
PR/Ticket context: {CONTEXT}

Diff:
{DIFF_CONTENT}

Output your findings in the standard format documented in the agent instructions.
```

**Dispatch checklist — account for every agent:**

- [ ] A1: CodeRabbit — dispatch Task (or parse existing bot comments in external mode)
- [ ] A2: Bug Hunter — dispatch Task
- [ ] A3: Security Auditor — dispatch Task
- [ ] A4: Performance Profiler — dispatch Task
- [ ] A5: Architecture Reviewer — dispatch Task
- [ ] A6: DX & Readability — dispatch Task
- [ ] A7: Test Quality — dispatch Task
- [ ] A8: Ecosystem Compat — dispatch Task (uses mcp__comfy_codesearch__search_code)
- [ ] B1: SonarJS Lint — dispatch Task (internal only, skip in external mode)
- [ ] B2: Semgrep SAST — dispatch Task (internal only, skip in external mode)
- [ ] B3: Dep & Secrets — dispatch Task (internal only, skip in external mode)
- [ ] C1: Regression Risk — dispatch Task (needs git history)
- [ ] C2: Pattern Compliance — dispatch Task

After dispatching, log:

```
Dispatched: A2, A3, A4, A5, A6, A7, A8, C2 (8 agents)
Skipped: B1, B2, B3 (external PR mode - no local checkout), A1 (CodeRabbit bot already commented), C1 (no local git history)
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

**You MUST show ALL findings, not a condensed subset.** Present the complete compiled list:

````markdown
# Code Review Summary

## Statistics
- Mode: {internal | external PR #N}
- Agents dispatched: {count}/13 (skipped: {list with reasons})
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
Review complete. {X} findings across {Y} files from {Z}/13 agents.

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

- **Primary method:** Task subagents (always available)
- **Optional optimization:** Headless CLI via [run-headless-review.sh](./scripts/run-headless-review.sh) for model diversity. Only use if you have the CLIs installed and want different model perspectives.
- If CodeRabbit unavailable: skip A1, note reason
- If static tools missing (B-group): skip that agent, note reason
- **Minimum viable review:** A2-A8 + C2 must always run (only need diff text)

## Common Mistakes to Avoid

1. **Do NOT silently skip agents.** Every agent must be dispatched or explicitly logged as skipped with a reason.
2. **Do NOT dispatch agents sequentially.** Use a single parallel batch of Task calls.
3. **Do NOT condense the findings list.** Show ALL findings in the review summary, not just a curated subset.
4. **Do NOT skip A3 (Security) or A4 (Performance).** They only need a diff and are always relevant.
5. **Do NOT require a local checkout for A-group agents.** They work with diff text only.

## Notes

- Review orchestrator does not change ticket state — stays in IMPLEMENTATION
- Ticket context comes from the API (internal) or PR description (external)
- Review output saved locally as `review-comments.md`
- Agent prompts live in [agents/](./agents/) for easy iteration
