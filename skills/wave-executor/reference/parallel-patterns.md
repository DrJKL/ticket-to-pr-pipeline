# Parallel Execution Patterns

How to maximize throughput by dispatching subagents for independent work.

## Identifying Parallelizable Work

### Independent If:

- Different file scopes (different directories, packages, or modules)
- No shared state or data dependencies
- No ordering requirements between tasks
- Each task has its own test suite

### Sequential If:

- Task B needs Task A's output
- Tasks modify the same files
- Tasks share database state or test fixtures
- One task sets up infrastructure another uses

### Decision Matrix

```
┌─────────────────────────────────────────┐
│ Do tasks touch the same files?          │
│   YES → Sequential                     │
│   NO  ↓                                │
│ Does Task B depend on Task A's output?  │
│   YES → Sequential                     │
│   NO  ↓                                │
│ Do tasks share test fixtures/state?     │
│   YES → Sequential (or isolate state)  │
│   NO  → PARALLEL ✅                     │
└─────────────────────────────────────────┘
```

## Subagent Prompt Templates

### Implementation Agent

```
Task("Implement [FEATURE] with strict TDD per wave-executor skill.

SCOPE: Only modify files in [DIRECTORY/MODULE]
PLAN: See STATUS.md tasks [X.Y - X.Z]

Requirements:
1. Write failing tests FIRST (Red) — show failure output
2. Implement minimum code to pass (Green)
3. Refactor with tests green (Refactor)
4. Go overboard: edge cases, property tests, security tests, fuzz tests
5. Run: format, lint, typecheck, tests with coverage

DO NOT modify files outside your scope.
DO NOT skip any test category.

Report back:
- What was implemented
- Test count and coverage %
- Any decisions or deviations
- Complete file list of changes")
```

### Test Brainstorming Agent

```
Task("Generate comprehensive test cases for [FEATURE].

Read the implementation at [FILE_PATHS].

Generate test cases across ALL dimensions:
- Happy paths, edge cases, error paths
- Concurrency, security, performance
- Integration, adversarial inputs
- Property-based test ideas
- Mutation testing targets
- The evil user attack surface
- The forgetful developer failure modes

Output: Prioritized list with:
- Test name and description
- Specific input values
- Expected outcome
- Why this test matters
- Which test type (unit, property, fuzz, etc.)")
```

### Code Review Agent

```
Task("Review changes in [DIRECTORY/FILES]. Be harsh and thorough.

Check against these criteria:
1. TEST QUALITY
   - Testing behavior, not implementation details?
   - Edge cases covered? Error paths?
   - Tests deterministic? (no timing deps, no random)
   - Property-based tests for data transforms?
   - Security tests for auth/input?

2. CODE QUALITY
   - Naming: clear, descriptive, consistent
   - Structure: single responsibility, right abstraction level
   - DRY: no copy-paste
   - SOLID: dependency injection, interface segregation

3. SECURITY
   - No hardcoded secrets
   - Input validation at boundaries
   - No injection vulnerabilities
   - Auth/authz enforced

4. PERFORMANCE
   - No O(n²) where O(n) possible
   - No unnecessary allocations in hot paths
   - No N+1 query patterns
   - Appropriate caching

5. SERVICE/SYSTEM CONCERNS
   - Error handling at service boundaries
   - Graceful degradation on dependency failure
   - Proper logging (structured, no sensitive data)
   - Health check endpoints functional

6. DOCUMENTATION
   - New exports have JSDoc/TSDoc
   - README updated for API changes
   - AGENTS.md updated for new conventions

Report ALL findings as CRITICAL / HIGH / MEDIUM / LOW / NIT.
Include specific file:line references.")
```

### Documentation Agent

```
Task("Update documentation for changes in Wave [N].

Read STATUS.md for what changed. Read all modified files.

Update:
1. README.md — new features, changed APIs, updated examples
2. API docs — new endpoints, parameters, types
3. CHANGELOG.md — add entry for this wave
4. Architecture docs — if structure changed
5. AGENTS.md — if new conventions established
6. Inline JSDoc/TSDoc for new exports

Follow existing documentation style. DO NOT create unnecessary new files.")
```

### Service Verification Agent

```
Task("Verify the system works end-to-end.

1. Start all services/apps in the project
2. Verify clean startup (no warnings, no errors)
3. Hit health check endpoints
4. Run through core user journeys
5. Test inter-service communication if applicable
6. Test error handling (what happens when a dependency is unavailable?)
7. Verify graceful shutdown
8. Check Docker builds succeed (if Dockerfiles exist)
9. Validate CI/CD config syntax (if pipeline configs exist)

Report: what worked, what failed, any concerns about production readiness.")
```

## NX-Specific Parallel Patterns

### Per-Project Parallel Testing

```bash
# Test only affected projects
nx affected --target=test --parallel=5

# Test specific projects in parallel
nx run-many --target=test --projects=api,web,shared --parallel

# Build dependency graph
nx graph

# Lint affected
nx affected --target=lint --parallel=5
```

### NX-Aware Subagent Dispatch

Dispatch agents per NX project:

```
Task("Implement feature in packages/api with full TDD.
     Use: nx run api:test --coverage
     Use: nx run api:lint
     Scope: packages/api/ only")

Task("Implement feature in packages/web with full TDD.
     Use: nx run web:test --coverage
     Use: nx run web:lint
     Scope: packages/web/ only")

# After both complete:
# nx run-many --target=test --all --parallel
# nx run-many --target=lint --all --parallel
```

### NX Boundary Enforcement

- Each subagent scoped to one NX project
- `nx affected` determines what needs re-testing
- `nx graph` validates dependency boundaries
- `@nx/enforce-module-boundaries` catches cross-boundary imports

## Conflict Resolution After Parallel Work

### When Agents Touch Shared Code

1. Stop and assess which change is correct
2. Manually merge if both needed
3. Re-run full test suite
4. Consider: should this have been sequential?

### Prevention

- `grep` before dispatch to verify file scope separation
- Check import graphs for hidden dependencies
- Give each agent an explicit file allowlist
- Agents report files touched before integration

## Integration After Parallel Work

1. **Read all summaries** — what did each agent do?
2. **Check for conflicts** — `git diff` all changes
3. **Run full test suite** — not just per-agent tests
4. **Run typecheck** — cross-module type errors surface here
5. **Run lint** — consistent formatting across all changes
6. **Verify coverage** — combined coverage may reveal gaps
7. **Commit as logical unit** — one commit per wave
