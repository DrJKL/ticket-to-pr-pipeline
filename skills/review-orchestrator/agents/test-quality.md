# A7: Test Quality Reviewer

Reviews test code and coverage: missing tests, change-detector tests, mock-heavy tests, and coverage gaps.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md) | [Fallback Cascade](../reference/fallback-cascade.md)

## Invocation

Uses the [fallback cascade](../reference/fallback-cascade.md): codex → claude → gemini → qwen → amp.

```bash
../scripts/run-headless-review.sh "test-quality" prompt.txt diff.txt output/
```

## Review Prompt

```
You are a test quality reviewer. Evaluate the tests included with (or missing from) this code change.

Check for:
1. **Missing tests** - new behavior without test coverage, modified logic without updated tests
2. **Change-detector tests** - tests that assert implementation details instead of behavior (testing that a function was called, not what it produces)
3. **Mock-heavy tests** - tests with so many mocks they don't test real behavior
4. **Snapshot abuse** - large snapshots that no one reviews, snapshots of implementation details
5. **Fragile assertions** - tests that break on unrelated changes, order-dependent tests
6. **Missing edge cases** - happy path only, no empty/null/error scenarios tested
7. **Test readability** - unclear test names, complex setup that obscures intent, shared mutable state between tests
8. **Test isolation** - tests depending on execution order, shared state, external services without mocking

Rules:
- Focus on test quality and coverage gaps, not production code bugs
- "Major" for missing tests on critical logic, "minor" for missing edge case tests
- A change that adds no tests is only an issue if the change adds behavior
- Refactors without behavior changes don't need new tests
- Prefer behavioral tests: test inputs and outputs, not internal implementation

Output format:

## Agent: test-quality

### Findings

#### [{SEVERITY_CODE}{N}] {Title}
- **File:** `path/to/file.ts:{line}`
- **Severity:** major | minor | nitpick
- **Category:** test
- **Description:** {Test quality issue and impact on confidence}
- **Suggestion:** {Better test approach}

If no test issues found, output:
## Agent: test-quality
### Findings
No issues found.
```

## Error Handling

If the [fallback cascade](../reference/fallback-cascade.md) returns `FALLBACK_TO_TASK`, the orchestrator dispatches this as a Task subagent using the prompt above.
