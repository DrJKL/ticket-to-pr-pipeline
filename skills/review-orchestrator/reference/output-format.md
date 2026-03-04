# Standardized Output Format

All review agents must output findings in this format. The orchestrator parses this to compile, deduplicate, and triage results.

See also: [Severity Definitions](./severity-definitions.md) | [Fallback Cascade](./fallback-cascade.md)

## Format

Each agent outputs a markdown section with structured findings:

````markdown
## Agent: {agent-id}

### Findings

#### [{SEVERITY_CODE}{N}] {Title}

- **File:** `path/to/file.ts:{line}`
- **Severity:** critical | major | minor | nitpick
- **Category:** logic | security | performance | style | test | architecture | dx | dependency
- **Description:** {What the issue is and why it matters}
- **Suggestion:**

```typescript
// Suggested fix or approach
```
````

## Field Reference

| Field           | Required | Description                                                 |
| --------------- | -------- | ----------------------------------------------------------- |
| `agent-id`      | Yes      | Identifier matching the agent filename (e.g., `bug-hunter`) |
| `SEVERITY_CODE` | Yes      | `C` (critical), `M` (major), `m` (minor), `N` (nitpick)     |
| `N`             | Yes      | Sequential number within severity (e.g., `C1`, `M2`)        |
| `File`          | Yes      | File path with line number                                  |
| `Severity`      | Yes      | Full severity word                                          |
| `Category`      | Yes      | One of the allowed categories                               |
| `Description`   | Yes      | What and why - not just what                                |
| `Suggestion`    | No       | Code fix or approach. Omit if unclear                       |

## Categories

| Category       | Scope                                          |
| -------------- | ---------------------------------------------- |
| `logic`        | Correctness bugs, edge cases, off-by-ones      |
| `security`     | Vulnerabilities, secrets, auth, injection      |
| `performance`  | Complexity, memory, rendering, bundle size     |
| `style`        | Naming, formatting, readability                |
| `test`         | Test quality, coverage, mock patterns          |
| `architecture` | Coupling, SOLID, over-engineering, separation  |
| `dx`           | Developer experience, docs, confusing patterns |
| `dependency`   | Vulnerable deps, unused deps, secrets in code  |

## Example Output

````markdown
## Agent: bug-hunter

### Findings

#### [C1] Unhandled null in user lookup

- **File:** `src/services/user.ts:42`
- **Severity:** critical
- **Category:** logic
- **Description:** `findUser()` can return `null` when the user is deleted, but the caller dereferences `.name` without a null check. This will throw at runtime for deleted users.
- **Suggestion:**

```typescript
const user = await findUser(id)
if (!user) {
  throw new NotFoundError(`User ${id} not found`)
}
```

#### [m1] Unclear variable name

- **File:** `src/services/user.ts:55`
- **Severity:** minor
- **Category:** dx
- **Description:** `d` is used for the date parameter. A more descriptive name like `createdAfter` would clarify intent.
- **Suggestion:**

```typescript
function listUsers(createdAfter: Date) {
```
````

## No-Findings Output

If an agent finds nothing, output:

```markdown
## Agent: {agent-id}

### Findings

No issues found.
```

## Disk Output Contract

Agents **write findings to disk** and return only a short receipt to the parent thread. This is critical for context budget.

1. Write full findings to: `.review-orch/agents/{agent-id}.findings.md`
2. Return to parent ONLY this receipt:
   ```
   Agent: {agent-id}
   Findings: critical=0 major=1 minor=2 nitpick=0
   File: .review-orch/agents/{agent-id}.findings.md
   ```
3. **Do NOT paste findings into the chat response.** The parent thread must not receive raw findings.

## Notes for Agent Authors

1. **One finding per block** - don't combine multiple issues
2. **File paths must be relative** to the repository root
3. **Line numbers must reference the current file** (post-change), not the diff
4. **Descriptions must explain why** - not just what. "Missing null check" is insufficient; explain the consequence
5. **Suggestions are optional** - omit rather than guess if the fix is unclear
6. **Deterministic tools** (B-group) should parse tool JSON output into this format
7. **Read review bundle from disk** - changed files, diff, and context are in `.review-orch/`, not in your prompt
