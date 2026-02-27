---
name: review-orchestrator
description: 'Dispatch 12 parallel review agents, compile feedback, triage for human decision. Use after quality gates pass.'
---

# Review Orchestrator

Dispatches 12 review agents across three groups in parallel, compiles and deduplicates findings, and presents a triaged list for human decision.

**Agent catalog:** [agents/README.md](./agents/README.md)
**Output format:** [reference/output-format.md](./reference/output-format.md)
**Severity scale:** [reference/severity-definitions.md](./reference/severity-definitions.md)

## Agent Groups

| Group | Agents | Method | Details |
| ----- | ------ | ------ | ------- |
| **A: AI Multi-Model** | A1 CodeRabbit, A2 Bug Hunter, A3 Security Auditor, A4 Performance Profiler, A5 Architecture Reviewer, A6 DX & Readability, A7 Test Quality, A8 Ecosystem Compat | Headless CLI via [fallback cascade](./reference/fallback-cascade.md) (codex → claude → gemini → qwen → amp). A8 uses ComfyUI code search MCP. | Each agent has a specialized prompt in [agents/](./agents/) |
| **B: Static Analysis** | B1 SonarJS Lint, B2 Semgrep SAST, B3 Dependency & Secrets | Deterministic tools (npx/CLI) | Parse JSON output into standard format |
| **C: Skill-Based** | C1 Regression Risk, C2 Pattern Compliance | Task subagents | Use git blame and AGENTS.md conventions |

## When to Use

- Quality gates have passed (lint, typecheck, tests)
- Code changes are ready for review
- Before creating a PR

## Configuration

Uses the **production API** by default. No configuration needed for read operations.

- API URL: `https://api-gateway-856475788601.us-central1.run.app`
- Read-only endpoints at `/public/*` require no authentication

For write operations: `export PIPELINE_API_KEY="..."`

## Workflow

### 0. Verify Pipeline Ticket

```bash
# Confirm ticket exists in pipeline API
curl -s "${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}/public/tickets/${TICKET_ID}" | jq .
```

If no ticket found, run `ticket-intake` first.

### 1. Verify Readiness

```bash
# Check for changes to review
git status --porcelain
git diff --name-only HEAD~1  # or vs base branch

# Check tool availability (optional)
bash skills/review-orchestrator/scripts/setup-tools.sh --check-only
```

### 2. Gather Context

```bash
# Changed files list
FILES=$(git diff --name-only HEAD~1)

# Full diff for AI reviewers
git diff HEAD~1 > /tmp/review-diff.txt

# Ticket requirements (if available)
TICKET=$(curl -s "${PIPELINE_API_URL:-https://api-gateway-856475788601.us-central1.run.app}/public/tickets/${TICKET_ID}")
```

### 3. Dispatch All 12 Agents in Parallel

Use the Task tool to dispatch all agents simultaneously. Each agent follows its own markdown in [agents/](./agents/) and outputs in the [standard format](./reference/output-format.md).

**Group A dispatch (7 agents):**

For A1 (CodeRabbit), dispatch a Task with the prompt from [agents/coderabbit.md](./agents/coderabbit.md).

For A2-A7, use [scripts/run-headless-review.sh](./scripts/run-headless-review.sh) within each Task. Write the agent's prompt (from its markdown) to a temp file, then run:

```bash
bash skills/review-orchestrator/scripts/run-headless-review.sh "{agent-id}" /tmp/{agent-id}-prompt.txt /tmp/review-diff.txt /tmp/review-output/
```

If the script returns `FALLBACK_TO_TASK`, the Task subagent runs the review itself using the prompt directly.

**Group B dispatch (3 agents):**

Each Task runs the deterministic tool and parses output:

- B1: `npx eslint` with [configs/eslint.strict.config.js](./configs/eslint.strict.config.js) - see [agents/sonarjs-lint.md](./agents/sonarjs-lint.md)
- B2: `semgrep --config=auto --json` - see [agents/semgrep-sast.md](./agents/semgrep-sast.md)
- B3: `pnpm audit --json` + `gitleaks detect` - see [agents/dep-secrets-scan.md](./agents/dep-secrets-scan.md)

**A8 (Ecosystem Compat):** Dispatched as a Task subagent. Uses `mcp__comfy_codesearch__search_code` to check if changed exports are used by custom nodes. See [agents/ecosystem-compat.md](./agents/ecosystem-compat.md).

**Group C dispatch (2 agents):**

- C1: Task subagent with git blame analysis - see [agents/regression-risk.md](./agents/regression-risk.md)
- C2: Task subagent checking AGENTS.md conventions - see [agents/pattern-compliance.md](./agents/pattern-compliance.md)

### 4. Compile and Deduplicate

After all agents complete:

1. **Collect** all `## Agent: {id}` sections from agent outputs
2. **Merge** findings into a single list
3. **Deduplicate**: same file:line + similar description = one finding with "Found by: {agent1}, {agent2}"
4. **Resolve conflicts**: different severities for same issue → use higher severity, note both opinions
5. **Group by file** for readability
6. **Sort by severity**: Critical → Major → Minor → Nitpick

### 5. Generate Review Summary

````markdown
# Code Review Summary

## Statistics
- Agents run: {count}/12 (skipped: {list})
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
- **Issue:** {description}

## Nitpicks (Optional)

- [N1] `file.ts:10` - {description}

## Conflicting Opinions

### {Topic}
- **{Agent1} says:** {opinion} (severity: {level})
- **{Agent2} says:** {opinion} (severity: {level})
- **Recommendation:** {which to follow and why}

## Skipped Agents
- {agent}: {reason}
````

### 6. Present Triage Interface

```
Review complete. {X} findings across {Y} files from {Z}/12 agents.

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

### 7. Save Review Locally

Save to `review-comments.md`:

```markdown
# Code Review - {date}

{full review summary from step 5}

## Triage Decisions
- Selected: ["C1", "M1", "M2"]
- Skipped: ["N1", "N2"]
- Timestamp: {ISO timestamp}
```

### 8. Handle Implementation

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

- If CodeRabbit is unavailable: skip A1, note reason
- If headless CLIs all fail: agents fall back to Task subagents (guaranteed via amp)
- If static tools missing: skip that agent, note reason
- Minimum viable review: at least the Task-based agents (C1, C2) always run

## Notes

- Review orchestrator does not change ticket state - stays in IMPLEMENTATION
- Ticket context comes from the API
- Review output saved locally as `review-comments.md`
- Agent prompts live in [agents/](./agents/) for easy iteration
