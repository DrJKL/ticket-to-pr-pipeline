# A8: Ecosystem Compatibility Reviewer

Checks whether PR changes break public APIs or code used by ComfyUI custom nodes and extensions. Uses the ComfyUI code search MCP to find real-world usage across the ecosystem.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md)

## Invocation

Dispatched as a Task subagent. Uses the `mcp__comfy_codesearch__search_code` tool to search across all custom node repositories.

## Trigger

This agent runs when the PR touches any code that could be considered a public API surface. Since ComfyUI_frontend has no formally defined public API, treat all exports besides Vue components and stores as potentially consumed by extensions.

**Always check:**

- Renamed or removed exported functions/classes/types
- Changed function signatures (parameters added/removed/reordered)
- Changed return types
- Removed or renamed CSS classes used for selectors
- Changed event names or event payload shapes
- Modified LiteGraph integration points
- Changed global registrations or extension hooks

## Method

1. Get the list of changed files and their diffs
2. Identify any renamed, removed, or signature-changed exports
3. For each potentially breaking change, search the ecosystem:
   ```
   mcp__comfy_codesearch__search_code({query: "{function_or_class_name}"})
   ```
4. If custom nodes reference the changed API, flag as a breaking change

## Task Prompt

```
Check whether this PR introduces breaking changes for ComfyUI custom nodes and extensions.

Changed files: {FILES_LIST}
Diff: {DIFF}

Steps:
1. Read the diff and identify any changes to exported symbols:
   - Renamed exports
   - Removed exports
   - Changed function signatures (params added/removed/reordered)
   - Changed return types
   - Removed/renamed CSS classes
   - Changed event names or payloads
   - Modified LiteGraph registration or extension hook interfaces

2. For each potentially breaking change, use the mcp__comfy_codesearch__search_code tool to check if custom nodes use it:
   mcp__comfy_codesearch__search_code({query: "{symbol_name}"})

3. If results show custom nodes using the changed API, report it as a finding.

4. For any breaking change found, include this standard review comment in the suggestion:
   "issue: this changes a symbol that is used by custom nodes in the ecosystem ({list_repos}). Since we don't have a formally defined public API, changes to widely-used exports should be considered breaking. Consider: (a) keeping the old signature and adding the new one alongside it, (b) adding a deprecation period, or (c) documenting this as an intentional breaking change in the PR description."

Output format:

## Agent: ecosystem-compat

### Findings

#### [{SEVERITY_CODE}{N}] Breaking change: {symbol_name}
- **File:** `{file}:{line}`
- **Severity:** critical (if widely used) | major (if few users)
- **Category:** architecture
- **Description:** `{symbol_name}` was {renamed/removed/signature changed}. Found {N} custom node repositories using this symbol: {repo_list}
- **Suggestion:** issue: this changes a symbol that is used by custom nodes in the ecosystem ({repo_list}). Since we don't have a formally defined public API, changes to widely-used exports should be considered breaking. Consider: (a) keeping the old signature and adding the new one alongside it, (b) adding a deprecation period, or (c) documenting this as an intentional breaking change in the PR description.

If no breaking changes found, output:
## Agent: ecosystem-compat
### Findings
No issues found.
```

## What Counts as "Widely Used"

| Ecosystem Usage | Severity | Threshold                  |
| --------------- | -------- | -------------------------- |
| 5+ repos        | critical | Must address before merge  |
| 2-4 repos       | major    | Should address or document |
| 1 repo          | minor    | Note in PR, author decides |
| 0 repos         | (skip)   | No finding needed          |

## Standard Review Comment

When a breaking change is found, the compiled review should include this conventional comment for posting on the PR:

```
issue: this changes `{symbol}` which is used by {N} custom node repos ({repo_list}). We don't have a formally defined public API, so changes to widely-used exports should be treated as breaking. Consider: (a) keeping the old export alongside the new one, (b) adding a deprecation wrapper, or (c) explicitly noting this as a breaking change in the PR description so extension authors can update.
```

## Error Handling

| Error                        | Action                            |
| ---------------------------- | --------------------------------- |
| MCP tool unavailable         | Skip, note in summary             |
| Search returns too many hits | Sample first 20, note total count |
| No exports changed           | Skip early, "No issues found"     |
