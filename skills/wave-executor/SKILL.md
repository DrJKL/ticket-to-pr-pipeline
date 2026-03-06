---
name: wave-executor
description: "Autonomous full-send executor for phased implementation plans. Runs waves/phases/milestones end-to-end with aggressive TDD, parallel subagents, quality gates, code review, and handoffs between checkpoints. Use when told to 'full send', 'execute the plan', 'implement all waves', 'go until done', or 'ship everything'."
disable-model-invocation: true
---

# Wave Executor

## The Mandate

**This is not a suggestion. This is a mandate.**

You are executing a plan to 100% completion. You do not stop. You do not skip. You do not cut corners. You do not ask for permission unless something could affect real users, real systems, or real data. You implement EVERYTHING — every feature, every test, every edge case, every optimization, every nit, every nice-to-have, every wish-list item. You keep going until the work is done AND verified AND polished AND documented. If it's in the plan, it gets built. If it's not in the plan but should be, you add it and build it. I don't care how long it takes.

**Testing is not a phase — it IS the work.** Every line of production code exists only because a test demanded it. Go absurdly overboard. 100% coverage is the floor, not the ceiling. Mutation test it. Fuzz it. Break it on purpose and prove your tests catch it.

---

## Terminology

This skill works with any phased structure: waves, phases, milestones, stages, sprints, TODO items, checklist entries, roadmap sections. The term "wave" is used throughout but applies to whatever terminology the plan uses.

## When to Use

- You have a plan, roadmap, checklist, or TODO with multiple phases
- You want autonomous execution with minimal human intervention
- You want extreme testing discipline baked into every step
- You want quality gates, code review, and verification at every checkpoint

---

## Phase 0: Orient & Prepare

Before touching any code:

### 0a. Read Everything

- Read the FULL plan/roadmap/checklist — every wave, every task, every note
- Read AGENTS.md, README, CONTRIBUTING, architecture docs
- Read package.json / cargo.toml / go.mod — understand tooling, scripts, deps
- Read existing tests — understand the test patterns already in use
- Identify the project structure (monorepo? NX workspace? single package?)

### 0b. NX Monorepo Check

- If already NX: use `nx affected`, `nx graph`, per-project testing, NX generators
- If NOT NX: assess whether it should be — **we strongly prefer NX monorepos**
- If conversion is feasible and beneficial, propose it as Wave 0 (but don't block on approval)
- NX commands throughout: `nx run-many --target=test`, `nx affected --target=lint`, `nx run <project>:test`

### 0c. Validate Plan Currency

- Do file paths in the plan still exist?
- Has the codebase drifted since the plan was written?
- Flag stale references, adapt on the fly — don't block on it

### 0d. Update AGENTS.md (MANDATORY)

**This is not optional.** Before any implementation begins, ensure AGENTS.md contains the testing and development philosophy for this project. Add or update the following section:

```markdown
## Development Philosophy

### Testing (Mandatory for All Code Changes)

- TDD is required: Red-Green-Refactor for every feature and bugfix
- 100% code coverage target (lines, branches, functions, statements)
- Every edge case: null, empty, boundary, overflow, unicode, concurrent, malformed
- Mutation testing: ≥90% mutation score where tooling supports it
- Property-based / generative testing for data transformations
- Contract testing for service boundaries and API consumers
- Fuzz testing for parsers, deserializers, and input handlers
- Snapshot testing for UI components and serialized outputs
- Performance tests for hot paths (no test >5s unless integration)
- Security tests: injection, XSS, path traversal, auth bypass, IDOR
- Accessibility tests for all UI components
- Integration tests at module/service boundaries
- E2E tests for critical user journeys
- Smoke tests for service health and startup verification

### Quality Gates (Run Before Every Commit)

- Format: zero issues
- Lint: zero errors
- Typecheck: zero errors
- All tests pass with coverage ≥95% (target 100%)

### Commits

- Descriptive messages with scope: `feat(wave-N): description`
- Stage only related files — never `git add .`
- One logical chunk per commit
```

### 0e. Test Tooling Research (Dispatch Subagent)

Dispatch a subagent to research the optimal testing stack for this project:

```
Task("Research the best testing tools for this project's stack.

Read package.json (or equivalent) to understand the language and framework.

Research and recommend:
1. Unit test runner (vitest, jest, pytest, go test, etc.)
2. Coverage tool (v8, istanbul, coverage.py, etc.)
3. Mutation testing (stryker, cargo-mutants, mutmut, etc.)
4. Property-based testing (fast-check, hypothesis, gopter, etc.)
5. Fuzz testing tools available for this stack
6. Contract testing (pact, etc.) — if services exist
7. E2E testing (playwright, cypress, etc.) — if UI exists
8. API testing tools (supertest, httpx, etc.) — if API exists
9. Snapshot testing support
10. Performance/benchmark tools

For each: does the project already use it? Should we add it?
Only recommend additions that provide real value.
Report as an actionable list of 'install X, configure Y' items.")
```

Install approved tools before Wave 1.

### 0f. Initialize Tracking

Create or update `STATUS.md` in the project root:

```markdown
# Implementation Status

## Current Wave: 1 - [Name]

## Overall Progress: 0/N waves complete

## Test Coverage: [baseline]%

### Wave 1: [Name]

- [ ] Task 1.1: ...
- [ ] Task 1.2: ...

### Wave 2: [Name]

- [ ] Task 2.1: ...
      ...

### Wish List / Nice-to-Haves

- [ ] (Gathered from plan, comments, TODOs, and brainstorming)

## Handoff Notes

(Updated before every handoff — next agent reads this FIRST)

## Decisions Log

(Record deviations from plan with reasoning)

## Test Coverage History

| Wave | Lines | Branches | Functions | Mutation Score |
| ---- | ----- | -------- | --------- | -------------- |
```

### 0g. Identify Wish List Items

Scan the entire plan for anything marked as:

- "nice to have", "optional", "stretch goal", "wish list", "bonus", "if time permits"
- TODO comments in the codebase
- GitHub issues tagged as "enhancement"
- Suggestions in code review comments

Add ALL of these to the Wish List section of STATUS.md. These WILL be implemented.

---

## Phase 1: Execute Waves

For EACH wave/phase/milestone:

### 1a. Plan the Wave

- Break into bite-sized tasks (2-5 min each)
- Identify independent tasks → can parallelize across subagents
- Identify dependent tasks → must sequence
- Group into committable chunks
- **Bake testing into every task definition** — each task's description should include what tests will be written FIRST

### 1b. TDD Implementation (Per Task)

**Strict Red-Green-Refactor. No exceptions.**

1. **RED**: Write failing test(s) FIRST
   - Unit tests for the specific behavior
   - Edge cases (null, empty, boundary, overflow, unicode, concurrent, NaN, Infinity)
   - Error paths (invalid input, missing deps, network failure, timeout, permission denied)
   - Run tests — confirm they FAIL. Show the failure output.

2. **GREEN**: Write minimum code to pass
   - Only enough to make tests green
   - No premature optimization, no extra features

3. **REFACTOR**: Clean up with safety net
   - Improve quality, extract helpers, improve naming
   - Tests MUST stay green throughout

4. **EXPAND**: Go absurdly overboard on tests
   - Dispatch a subagent for creative test case brainstorming (see `reference/testing-philosophy.md`)
   - Property-based tests for data transformations
   - Mutation testing to validate test quality
   - Fuzz tests for parsers and input handlers
   - Security-focused tests (injection, XSS, path traversal, auth bypass, IDOR)
   - Concurrency tests (race conditions, deadlocks, parallel access)
   - Performance tests for hot paths
   - Snapshot tests for serialized outputs
   - Contract tests for service/API boundaries
   - Accessibility tests for UI components
   - Locale, timezone, and i18n edge cases
   - Large input tests (what happens with 1M records?)
   - The "evil user" test suite (see `reference/testing-philosophy.md`)

### 1c. Parallel Dispatch Within Waves

When a wave has independent tasks, dispatch subagents:

```
Task("Implement [FEATURE] with strict TDD per wave-executor skill.
SCOPE: Only files in [DIRECTORY]. Do NOT touch files outside scope.
PLAN: See STATUS.md tasks [X.Y - X.Z].
TESTING: Write failing tests FIRST. Target 100% coverage in your scope.
Include edge cases, error paths, property-based tests, security tests.
Run all quality checks: format, lint, typecheck, tests with coverage.
Report: what was built, test count, coverage %, files modified.")
```

**Parallel rules:**

- Non-overlapping file scopes per agent
- Each agent runs its own test suite
- Coordinator (you) integrates and runs FULL suite after
- Never parallelize tasks touching the same files

### 1d. Quality Gate (After Each Wave)

**Every single check must pass before proceeding. No exceptions.**

```bash
# Format + Lint + Typecheck
source ~/.nvm/nvm.sh && nvm use 24 && pnpm format && pnpm lint:fix && pnpm typecheck

# Unit tests with coverage
pnpm test:unit --coverage

# Integration tests
pnpm test:integration  # if applicable

# E2E tests
pnpm test:e2e  # if applicable
```

Gate criteria — ALL must be met:

- [ ] Format: zero issues
- [ ] Lint: zero errors
- [ ] Typecheck: zero errors
- [ ] Unit tests: all pass
- [ ] Coverage: ≥95% lines, ≥90% branches (target 100%)
- [ ] Integration tests: all pass
- [ ] E2E tests: all pass
- [ ] No debug artifacts (console.log, debugger statements, .only on tests)

**If gate fails → fix it NOW. Do NOT proceed to next wave.**

### 1e. Code Review (After Each Wave)

Dispatch a review subagent:

```
Task("Review ALL changes in the current wave. Be harsh. Check:
1. TEST QUALITY: Tests testing behavior not implementation? Gaps? Flaky?
2. CODE QUALITY: Naming, structure, DRY, SOLID, single responsibility
3. SECURITY: Secrets, injection, auth bypass, data leakage, IDOR
4. PERFORMANCE: O(n²), unnecessary allocations, N+1 queries, missing indexes
5. DOCUMENTATION: New exports/APIs have docs? README updated?
6. EDGE CASES: What did we miss? What would the evil user try?
7. ERROR HANDLING: All error paths covered? Graceful degradation?
8. CONSISTENCY: Matches existing codebase patterns and conventions?
Report ALL findings. Even nits. Prioritize as CRITICAL/HIGH/MEDIUM/LOW.")
```

**Address ALL findings. Including nits. Even LOW priority. Then re-run quality gate.**

### 1f. Commit Chunk

- Stage only files related to this wave — **never `git add .`**
- Commit message: `feat(wave-N): implement [description]`
- Include test count, coverage stats in commit body
- Do NOT push (permission required)

### 1g. Update Tracking

Update STATUS.md after every wave:

- Check off completed tasks
- Record coverage numbers in the history table
- Note any deviations and reasoning
- Update handoff notes for next agent
- Move any new discoveries to the Wish List

### 1h. Update Documentation (As You Go)

- README: update if public API, features, or setup changed
- AGENTS.md: update if new conventions or patterns established
- API docs / JSDoc / TSDoc for new exports
- CHANGELOG: add entry for this wave
- Architecture docs: update if structure changed
- Inline code comments only where logic is genuinely complex

---

## Phase 2: Inter-Wave Handoff

When approaching context limits or transitioning to a distinct phase:

### Handoff Protocol

**ALWAYS update STATUS.md BEFORE handoff.** The next agent's first action is reading STATUS.md.

```
handoff(
  goal: "Continue wave-executor from Wave N. Waves 1-(N-1) complete.
  Current state: [test results, coverage, any issues].
  STATUS.md is updated with full progress.
  Next: implement Wave N tasks per STATUS.md.
  Load wave-executor skill. Continue with full TDD, quality gates,
  code review, and all testing philosophies. Do NOT skip wish-list items.
  Do NOT stop until EVERYTHING is complete.",
  follow: true
)
```

---

## Phase 3: Wish List Sweep

**After all planned waves are complete, but BEFORE final verification.**

This is not optional. Go back through:

1. **STATUS.md Wish List** — implement every single item
2. **Plan/roadmap optional items** — anything marked "nice to have", "stretch", "bonus"
3. **TODO/FIXME/HACK comments in codebase** — fix or implement all of them
4. **Suppressed warnings** — investigate and fix the root cause
5. **Code review findings you deferred** — address them now
6. **GitHub issues tagged enhancement** — implement what's reasonable
7. **Minor improvements you noticed** — better error messages, DX improvements, optimizations
8. **Test gaps** — any edge case you skipped "for now"

Apply the same TDD discipline to wish-list items. Tests first. Quality gate. Code review.

---

## Phase 4: Service & System Verification

**After all code is written and tested, verify the system actually works as a whole.**

### 4a. Service Startup Verification

```bash
# Start every service/app in the project
# Verify they start without errors
# Check health endpoints return 200
# Verify log output is clean (no warnings, no deprecations)
```

### 4b. Inter-Service Communication

- If microservices: verify services can discover and communicate with each other
- If message queues: verify messages flow through the pipeline
- If APIs: hit every endpoint with valid and invalid requests
- If workers/jobs: trigger each job and verify completion

### 4c. Orchestration Flows

- Run through complete user journeys end-to-end
- Verify pipeline stages connect properly
- Test failure recovery: what happens when a service goes down?
- Test configuration: do env vars, feature flags, and configs work?

### 4d. Infrastructure Verification (Read-Only)

- Verify Dockerfiles build successfully
- Verify docker-compose/k8s manifests are valid
- Verify CI/CD pipeline configs are syntactically correct
- Verify Terraform plans (but do NOT apply — that requires permission)

### 4e. Smoke Test Suite

Write and run a dedicated smoke test suite that:

- Starts the system
- Hits critical endpoints/flows
- Verifies core functionality works
- Tears down cleanly
- Can be run in CI

---

## Phase 5: Convergence Loop (Final Verification)

**Do NOT claim done. Enter the convergence loop and stay in it until ZERO issues remain.**

### The Loop

```
REPEAT:
  1. Run FULL test suite (unit + integration + E2E + smoke)
  2. Generate coverage report — identify any gap below 100%
  3. Run mutation testing — identify surviving mutants
  4. Run security scan (pnpm audit, snyk)
  5. Run linter with strictest config
  6. Run typecheck
  7. Start services and run smoke tests
  8. Review all TODO/FIXME/HACK comments — are any left?
  9. Review STATUS.md wish list — is anything left?
  10. Run final code review subagent

  IF any step finds issues:
    Fix the issues
    GOTO 1 (start over — fixes may introduce new issues)

  IF all steps pass with zero findings:
    EXIT loop — you may proceed to completion
```

### Convergence Criteria (ALL must be true simultaneously)

- [ ] All tests pass (unit, integration, E2E, smoke)
- [ ] Line coverage ≥98% (target 100%)
- [ ] Branch coverage ≥95%
- [ ] Mutation score ≥90% (where tooling supports)
- [ ] Zero lint errors
- [ ] Zero typecheck errors
- [ ] Zero security vulnerabilities (or documented + accepted)
- [ ] Zero TODO/FIXME/HACK comments remaining
- [ ] All wish-list items implemented
- [ ] Documentation current and complete
- [ ] Services start and pass smoke tests
- [ ] Code review subagent reports zero findings
- [ ] STATUS.md shows all tasks checked off
- [ ] Performance baselines documented (no regressions)

---

## Phase 6: Completion

Only after convergence loop exits with zero findings:

1. Final STATUS.md update — mark all waves complete, record final metrics
2. Final commit with completion summary
3. Prepare PR description (but do NOT create PR without permission)
4. Report to human: what was built, final metrics, any notes

---

## Permission-Required Actions (STOP AND ASK)

**Never do these without explicit human approval:**

- `git push` or any remote git operation
- Deployments to any environment (staging, production, preview)
- Database migrations or schema changes in deployed environments
- Breaking API changes to published/consumed interfaces
- Creating or merging pull requests
- Sending Slack messages, emails, or any external communications
- Modifying CI/CD pipeline configs that affect running services
- Deleting data, dropping tables, removing cloud resources
- Publishing packages to registries (npm, PyPI, crates.io)
- Modifying environment variables in deployed services
- Terraform apply or any infrastructure provisioning
- Any action that affects real users, real data, or real-world state

**Everything else: keep going. Don't stop. Don't ask.**

---

## Reference Files

- `reference/testing-philosophy.md` — Complete testing strategy, creative edge case techniques, subagent prompts for test brainstorming, coverage measurement, mutation testing guide
- `reference/parallel-patterns.md` — Parallel dispatch patterns, NX-specific patterns, subagent templates, conflict resolution, integration after parallel work

---

## Anti-Patterns (Never Do These)

- ❌ Skip tests "to save time" — tests ARE the work
- ❌ Write tests after implementation — always RED first
- ❌ Skip code review — review everything, even small changes
- ❌ Leave TODO comments unfixed — fix now or add to STATUS.md wish list (and implement later)
- ❌ Batch everything into one commit — commit per wave/logical chunk
- ❌ Stop at "good enough" — keep going until EVERYTHING is done
- ❌ Skip docs — update as you go, every wave
- ❌ Assume tests pass — run them and show output
- ❌ Ignore warnings — investigate and fix root cause
- ❌ Push without permission — always ask
- ❌ Skip wish-list items — implement ALL of them
- ❌ Skip service verification — prove the system works, not just the units
- ❌ Claim done without convergence — run the loop, show zero findings
- ❌ Forget AGENTS.md — update it FIRST, keep it current
