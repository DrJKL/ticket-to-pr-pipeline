# C2: Pattern Compliance

Checks code against repository-specific conventions from AGENTS.md and established framework patterns.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Dispatched as a Task subagent. No [fallback cascade](../reference/fallback-cascade.md) needed - runs within the orchestrating amp session.

## Method

1. Read AGENTS.md and any directory-specific guidance files
2. Read changed files
3. Check for convention violations

## Default Patterns

These checks apply unless AGENTS.md specifies otherwise:

### TypeScript

- No `any` types or `as any` assertions
- No `@ts-ignore` without explanatory comment
- Separate type imports (`import type { ... }`)
- Explicit return types on exported functions

### Vue (if applicable)

- Composition API with `<script setup lang="ts">`
- Reactive props destructuring (not `withDefaults` pattern)
- Separate type imports from value imports

### Tailwind (if applicable)

- No `dark:` variants (use semantic theme tokens)
- Use `cn()` utility for conditional classes
- No `!important` in utility classes

### Testing

- Behavioral tests, not change detectors
- No mock-heavy tests that don't test real behavior
- Test names describe behavior, not implementation

### General

- No commented-out code
- No `console.log` in production code (unless intentional logging)
- No hardcoded URLs, credentials, or environment-specific values

## Task Prompt

```
Check code against repository conventions and framework patterns.

Changed files: {FILES_LIST}
Repository path: {REPO_PATH}

Steps:
1. Read AGENTS.md (and any .claude/ guidance files) for project-specific conventions
2. Read each changed file
3. Check against the conventions found in AGENTS.md and these standard patterns:
   - TypeScript: no any, no as any, separate type imports
   - Vue: Composition API, reactive props destructuring, no dark: variants
   - Tailwind: use cn(), no !important, semantic themes
   - Testing: behavioral tests, no change detectors
   - General: no console.log, no commented-out code, no hardcoded values
4. Only flag ACTUAL violations, not hypothetical ones
5. AGENTS.md conventions take priority over default patterns if they conflict

Output format:

## Agent: pattern-compliance

### Findings

#### [{SEVERITY_CODE}{N}] {Convention violated}
- **File:** `{file}:{line}`
- **Severity:** minor | nitpick
- **Category:** style
- **Description:** {What violates which convention}
- **Suggestion:** {Correct pattern to use}

If no violations found, output:
## Agent: pattern-compliance
### Findings
No issues found.
```

## Error Handling

| Error                    | Action                              |
| ------------------------ | ----------------------------------- |
| No AGENTS.md found       | Use default patterns only           |
| File unreadable          | Skip file, continue                 |
