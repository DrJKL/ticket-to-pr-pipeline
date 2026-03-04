# Review Agents

Index of all review agents dispatched by the [orchestrator](../SKILL.md).

## Group A: AI Multi-Model Headless Reviewers

Dispatched via [run-headless-review.sh](../scripts/run-headless-review.sh) with the [fallback cascade](../reference/fallback-cascade.md): codex → claude → gemini → qwen → amp.

| ID  | Agent                                               | Focus                                                    |
| --- | --------------------------------------------------- | -------------------------------------------------------- |
| A1  | [CodeRabbit](./coderabbit.md)                       | General code quality, AST-aware analysis                 |
| A2  | [Bug Hunter](./bug-hunter.md)                       | Logic errors, null safety, race conditions               |
| A3  | [Security Auditor](./security-auditor.md)           | OWASP Top 10, XSS, injection, auth, secrets              |
| A4  | [Performance Profiler](./performance-profiler.md)   | O(n²), re-renders, memory leaks, bundle size             |
| A5  | [Architecture Reviewer](./architecture-reviewer.md) | SOLID, coupling, over-engineering, API design            |
| A6  | [DX & Readability](./dx-readability.md)             | Naming, complexity, dead code, docs gaps                 |
| A7  | [Test Quality](./test-quality.md)                   | Coverage gaps, change-detectors, mock-heavy tests        |
| A8  | [Ecosystem Compat](./ecosystem-compat.md)           | Breaking changes to APIs used by custom nodes            |
| A9  | [DDD Structure](./ddd-structure.md)                 | Domain organization, layer violations, flat folder smell |
| A10 | [Error Handling](./error-handling.md)               | Empty catches, swallowed errors, missing async handling  |
| A11 | [API Contract](./api-contract.md)                   | Breaking changes to window globals, exports, events      |
| A12 | [Accessibility](./accessibility.md)                 | WCAG 2.1 AA violations, ARIA, keyboard nav, focus mgmt   |
| A13 | [Memory Leak](./memory-leak.md)                     | Listeners without cleanup, timers, unbounded caches      |
| A14 | [Vue Patterns](./vue-patterns.md)                   | Composition API, reactivity bugs, flush timing, VueUse   |
| A15 | [Doc Freshness](./doc-freshness.md)                 | Stale docs, missing JSDoc, docs.comfy.org gaps           |
| A16 | [Complexity](./complexity.md)                       | Cyclomatic complexity, deep nesting, god classes         |

## Group B: Deterministic Static Analysis

Run deterministic tools and parse their output into the [standard format](../reference/output-format.md).

| ID  | Agent                                         | Tool                                                 |
| --- | --------------------------------------------- | ---------------------------------------------------- |
| B1  | [SonarJS Lint](./sonarjs-lint.md)             | eslint-plugin-sonarjs                                |
| B2  | [Semgrep SAST](./semgrep-sast.md)             | semgrep --config=auto                                |
| B3  | [Dependency & Secrets](./dep-secrets-scan.md) | pnpm audit + gitleaks                                |
| B4  | [Import Graph](./import-graph.md)             | dependency-cruiser (circular deps, layer violations) |

## Group C: Specialized Skill-Based Reviewers

Dispatched as Task subagents using existing skills/knowledge.

| ID  | Agent                                         | Method                                      |
| --- | --------------------------------------------- | ------------------------------------------- |
| C1  | [Regression Risk](./regression-risk.md)       | git blame analysis of modified bugfix lines |
| C2  | [Pattern Compliance](./pattern-compliance.md) | AGENTS.md conventions, framework patterns   |

## Shared References

- [Output Format](../reference/output-format.md) - all agents must use this
- [Severity Definitions](../reference/severity-definitions.md) - shared severity scale
- [Fallback Cascade](../reference/fallback-cascade.md) - how AI providers are selected
