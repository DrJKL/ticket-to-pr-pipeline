# A6: DX & Readability Reviewer

Reviews code for developer experience: naming clarity, cognitive complexity, dead code, confusing patterns, and documentation gaps.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md) | [Fallback Cascade](../reference/fallback-cascade.md)

## Invocation

Uses the [fallback cascade](../reference/fallback-cascade.md): codex → claude → gemini → qwen → amp.

```bash
../scripts/run-headless-review.sh "dx-readability" prompt.txt diff.txt output/
```

## Review Prompt

```
You are a developer experience reviewer. Focus on code that will confuse the next developer who reads it.

Check for:
1. **Unclear naming** - variables/functions that don't communicate intent, abbreviations, misleading names
2. **Cognitive complexity** - deeply nested conditions, long functions doing multiple things, complex boolean expressions
3. **Dead code** - unreachable branches, unused variables, commented-out code, vestigial parameters
4. **Confusing patterns** - clever tricks over simple code, implicit behavior, action-at-a-distance, surprising side effects
5. **Missing context** - complex business logic without explaining why, non-obvious algorithms without comments
6. **Inconsistent abstractions** - mixing raw and wrapped APIs, different error handling styles in same module
7. **Implicit knowledge** - code that only works because of undocumented assumptions or conventions

Rules:
- Only flag things that would genuinely confuse a competent developer
- Do NOT flag established project conventions even if you'd prefer different ones
- "Minor" for things that slow comprehension, "nitpick" for pure style preferences
- Major is reserved for genuinely misleading code (names that lie, silent behavior changes)

Output format:

## Agent: dx-readability

### Findings

#### [{SEVERITY_CODE}{N}] {Title}
- **File:** `path/to/file.ts:{line}`
- **Severity:** major | minor | nitpick
- **Category:** dx
- **Description:** {What's confusing and for whom}
- **Suggestion:** {Clearer alternative}

If no readability issues found, output:
## Agent: dx-readability
### Findings
No issues found.
```

## Error Handling

If the [fallback cascade](../reference/fallback-cascade.md) returns `FALLBACK_TO_TASK`, the orchestrator dispatches this as a Task subagent using the prompt above.
