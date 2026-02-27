# Severity Definitions

Shared severity scale used by all review agents. See also: [Output Format](./output-format.md).

## Levels

| Severity     | Code | Description                                                | Action             | Examples                                           |
| ------------ | ---- | ---------------------------------------------------------- | ------------------ | -------------------------------------------------- |
| **Critical** | `C`  | Security holes, race conditions, data loss, breaking bugs  | Must fix before PR | XSS, SQL injection, unhandled promise, data leak   |
| **Major**    | `M`  | Logic errors, performance issues, missing error handling   | Should fix         | Off-by-one, O(n²) in hot path, swallowed errors   |
| **Minor**    | `m`  | Code style, naming, documentation gaps                     | Consider fixing    | Unclear variable name, missing JSDoc, dead code    |
| **Nitpick**  | `N`  | Formatting preferences, personal style                     | Optional           | Bracket placement, import ordering, trailing comma |

## Classification Rules

1. **Security vulnerability** → always Critical
2. **Data corruption or loss** → always Critical
3. **Race condition** → Critical (even if unlikely)
4. **Logic error that changes behavior** → Major
5. **Performance issue in hot path** → Major
6. **Performance issue in cold path** → Minor
7. **Missing test coverage** → Major (for critical paths), Minor (for edge cases)
8. **Naming/readability** → Minor or Nitpick depending on confusion risk
9. **Formatting only** → Nitpick
10. **Duplicate of existing finding** → mark as duplicate, keep highest severity

## When Agents Disagree

If two agents assign different severities to the same finding:

- Use the **higher** severity
- Note both opinions in the compiled report
- Tag with "Conflicting: {Agent1}={Severity1}, {Agent2}={Severity2}"
