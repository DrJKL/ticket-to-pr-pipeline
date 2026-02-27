# Review Agents

Index of all review agents dispatched by the [orchestrator](../SKILL.md).

## Group A: AI Multi-Model Headless Reviewers

Dispatched via [run-headless-review.sh](../scripts/run-headless-review.sh) with the [fallback cascade](../reference/fallback-cascade.md): codex → claude → gemini → qwen → amp.

| ID  | Agent                                          | Focus                                               |
| --- | ---------------------------------------------- | --------------------------------------------------- |
| A1  | [CodeRabbit](./coderabbit.md)                  | General code quality, AST-aware analysis             |
| A2  | [Bug Hunter](./bug-hunter.md)                  | Logic errors, null safety, race conditions           |
| A3  | [Security Auditor](./security-auditor.md)      | OWASP Top 10, XSS, injection, auth, secrets          |
| A4  | [Performance Profiler](./performance-profiler.md) | O(n²), re-renders, memory leaks, bundle size       |
| A5  | [Architecture Reviewer](./architecture-reviewer.md) | SOLID, coupling, over-engineering, API design    |
| A6  | [DX & Readability](./dx-readability.md)        | Naming, complexity, dead code, docs gaps             |
| A7  | [Test Quality](./test-quality.md)              | Coverage gaps, change-detectors, mock-heavy tests    |
| A8  | [Ecosystem Compat](./ecosystem-compat.md)      | Breaking changes to APIs used by custom nodes        |

## Group B: Deterministic Static Analysis

Run deterministic tools and parse their output into the [standard format](../reference/output-format.md).

| ID  | Agent                                          | Tool                                                |
| --- | ---------------------------------------------- | --------------------------------------------------- |
| B1  | [SonarJS Lint](./sonarjs-lint.md)              | eslint-plugin-sonarjs                                |
| B2  | [Semgrep SAST](./semgrep-sast.md)              | semgrep --config=auto                                |
| B3  | [Dependency & Secrets](./dep-secrets-scan.md)  | pnpm audit + gitleaks                                |

## Group C: Specialized Skill-Based Reviewers

Dispatched as Task subagents using existing skills/knowledge.

| ID  | Agent                                          | Method                                              |
| --- | ---------------------------------------------- | --------------------------------------------------- |
| C1  | [Regression Risk](./regression-risk.md)        | git blame analysis of modified bugfix lines          |
| C2  | [Pattern Compliance](./pattern-compliance.md)  | AGENTS.md conventions, framework patterns            |

## Shared References

- [Output Format](../reference/output-format.md) - all agents must use this
- [Severity Definitions](../reference/severity-definitions.md) - shared severity scale
- [Fallback Cascade](../reference/fallback-cascade.md) - how AI providers are selected
