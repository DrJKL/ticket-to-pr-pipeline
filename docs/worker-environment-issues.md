# Worker Environment Issues Report

Issues observed across 5+ review-orchestrator runs on Amp workers. These prevent agents from running at full capacity — currently only 16-17/22 agents succeed in a typical external PR review.

## Quick Diagnostic

Run from any worker to see current state:

```bash
bash skills/review-orchestrator/scripts/setup-tools.sh --check-only
```

---

## P0: Blocks Core Workflow

### 1. SSH Authentication Fails

**Symptom:** `gh repo clone <OWNER/REPO>` fails with `Permission denied (publickey)`.

**Impact:** Checkout step fails entirely, blocking the full review workflow. We work around this by using HTTPS URLs (`gh repo clone "https://github.com/OWNER/REPO.git"`), but the default SSH behavior causes a wasted failure + retry on every run.

**Fix:** Either:

- Configure SSH keys on workers, OR
- Set `gh config set git_protocol https --host github.com` so `gh` defaults to HTTPS

**Seen in:** Thread T-019c9d07 (PR #9149)

### 2. `gh pr checkout` Fails for Fork PRs

**Symptom:** `gh pr checkout <N>` returns `fatal: cannot set up tracking information; starting point 'origin/<branch>' is not a branch`.

**Impact:** Happens on nearly every fork PR. We work around this with `git fetch origin pull/<N>/head:pr-<N>`, but the failed attempt wastes time and confuses the agent.

**Root cause:** `gh pr checkout` tries to set up a tracking branch using the fork's remote ref, which isn't available in a fresh clone. This is a known `gh` limitation with fork PRs.

**Fix:** This may not be fixable on the worker side — it's a `gh` CLI behavior. Documenting here for awareness. Our skill already works around it.

**Seen in:** Thread T-019c9d07 (PR #9149), Thread T-019c9d06 (PR #9176)

---

## P1: Blocks Agent Groups

### 3. Headless AI CLIs Not Installed

The review-orchestrator's fallback cascade tries 4 AI CLI providers before falling back to Task subagents. None are currently available on workers.

| CLI         | Command  | Status           | Install                                      |
| ----------- | -------- | ---------------- | -------------------------------------------- |
| Codex       | `codex`  | ❌ Not installed | `npm i -g @openai/codex`                     |
| Claude Code | `claude` | ❌ Not installed | See [claude.ai/code](https://claude.ai/code) |
| Gemini CLI  | `gemini` | ❌ Not installed | `npm i -g @anthropic-ai/gemini-cli`          |
| Qwen CLI    | `qwen`   | ❌ Not installed | `pip install qwen-agent`                     |

**Impact:** Every A-group agent falls through the entire cascade to the final "Task subagent" fallback. This works but sacrifices model diversity — all agents run on the same model instead of getting different perspectives from different providers.

**Priority:** Medium. The Task fallback works, so this degrades quality slightly but doesn't block reviews. Install any one of these to get partial benefit.

### 4. CodeRabbit CLI Not Installed

| CLI        | Command      | Status           | Install                                         |
| ---------- | ------------ | ---------------- | ----------------------------------------------- |
| CodeRabbit | `coderabbit` | ❌ Not installed | `npm i -g coderabbit` + `coderabbit auth login` |

**Impact:** A1 agent always skipped. CodeRabbit provides AST-aware analysis that other agents can't replicate. On external PRs where the CodeRabbit bot has already commented, we parse those instead — but on PRs without bot comments, we get nothing.

**Seen in:** Thread T-019c9d06 (PR #9176) — skipped because CLI missing AND no bot comments

### 5. Static Analysis Tools Not Installed

| Tool               | Command     | Used by           | Status           | Install                                                                        |
| ------------------ | ----------- | ----------------- | ---------------- | ------------------------------------------------------------------------------ |
| Semgrep            | `semgrep`   | B2 (SAST)         | ❌ Not installed | `pip3 install semgrep` or `pipx install semgrep`                               |
| Gitleaks           | `gitleaks`  | B3 (Secrets)      | ❌ Not installed | `brew install gitleaks` or `go install github.com/gitleaks/gitleaks/v8@latest` |
| dependency-cruiser | `depcruise` | B4 (Import Graph) | ❌ Not installed | `npm i -g dependency-cruiser`                                                  |

**Impact:** B2 and B3 agents always skipped. These are deterministic security scanners — they catch things AI reviewers miss (hardcoded secrets, known vulnerability patterns).

**Note:** B1 (SonarJS) runs via `npx` and only needs Node.js + npm, which should already be present. However, it needs `node_modules` installed in the repo being reviewed to resolve plugins — so it will always fail in `/tmp` clones unless we run `npm install` first (which we currently don't, by design).

**Seen in:** Thread T-019c9d06 (PR #9176) — all B-group skipped

### 6. `wt-continue` Not Available

| Tool           | Command       | Status                           |
| -------------- | ------------- | -------------------------------- |
| worktree-utils | `wt-continue` | ❌ Not installed on some workers |

**Impact:** Preferred checkout method (Method 1) fails silently. We fall back to cloning into `/tmp`, which works but produces a shallow clone with limited blame history.

**Install:** See [worktree-utils skill](../skills/worktree-utils/) for setup.

**Seen in:** Thread T-019c9cfd (PR #9269)

---

## P2: Quality / Performance Degradation

### 7. Shallow Clone Limits Git Blame

**Symptom:** When cloning to `/tmp` with `--depth=100`, `git blame` can't see commits beyond ~100 in history.

**Impact:** C1 (Regression Risk) agent produces false positives or misses real regressions because it can't trace line history far enough. In thread T-019c9d06, C1 produced 4 findings that were all false positives — they blamed the PR's own commits instead of the actual upstream bugfixes.

**Fix options:**

- Install `wt-continue` so we use full worktrees instead of shallow clones (preferred)
- Increase clone depth from 100 to 500+ (tradeoff: slower clones for large repos)
- Accept this limitation — we've added false-positive filtering to the C1 agent prompt

### 8. No `node_modules` in Temp Clones

**Symptom:** Any tool that needs project dependencies (eslint plugins, vitest, etc.) fails in `/tmp/review-*` directories.

**Impact:** B1 (SonarJS Lint) can never run in external PR reviews. Agents sometimes waste time trying to run tests.

**Fix:** This is by design — we don't install deps in temp clones for speed/security. If B1 is important, consider adding an optional `pnpm install --frozen-lockfile` step for trusted repos.

---

## Summary: Current Agent Success Rate

| Agent                                | Internal Review           | External PR Review (temp clone)   |
| ------------------------------------ | ------------------------- | --------------------------------- |
| A1 CodeRabbit                        | ❌ CLI missing            | ❌ CLI missing                    |
| A2-A9 AI Reviewers                   | ✅ via Task fallback      | ✅ via Task fallback              |
| A10-A11 Error Handling, API Contract | ✅ via Task fallback      | ✅ via Task fallback              |
| A12 Accessibility                    | ✅ (if .vue/.tsx in diff) | ✅ (if .vue/.tsx in diff)         |
| A13 Memory Leak                      | ✅ via Task fallback      | ✅ via Task fallback              |
| A14 Vue Patterns                     | ✅ (if .vue in diff)      | ✅ (if .vue in diff)              |
| A15-A16 Doc Freshness, Complexity    | ✅ via Task fallback      | ✅ via Task fallback              |
| B1 SonarJS Lint                      | ⚠️ needs node_modules     | ❌ no node_modules                |
| B2 Semgrep SAST                      | ❌ not installed          | ❌ not installed                  |
| B3 Dep & Secrets                     | ❌ not installed          | ❌ not installed                  |
| B4 Import Graph                      | ❌ not installed          | ❌ not installed                  |
| C1 Regression Risk                   | ✅                        | ⚠️ shallow clone, false positives |
| C2 Pattern Compliance                | ✅                        | ✅                                |

**Current effective rate:** 17/22 agents (internal), 16-17/22 agents (external)
**With fixes:** 22/22 agents possible

---

## Recommended Install Script

If the worker maintainer wants to bring everything up, this covers items 3-6:

```bash
# SSH → HTTPS default (fix #1)
gh config set git_protocol https --host github.com

# Headless AI CLIs (fix #3) — install whichever are available
npm i -g @openai/codex 2>/dev/null || true
# Claude Code: manual install from https://claude.ai/code
# Gemini/Qwen: follow respective docs

# CodeRabbit (fix #4)
npm i -g coderabbit
coderabbit auth login

# Static analysis (fix #5)
pip3 install semgrep
go install github.com/gitleaks/gitleaks/v8@latest
npm i -g dependency-cruiser

# Worktree utils (fix #6)
# Follow setup in skills/worktree-utils/
```

After installing, verify with:

```bash
bash skills/review-orchestrator/scripts/setup-tools.sh --check-only
```
