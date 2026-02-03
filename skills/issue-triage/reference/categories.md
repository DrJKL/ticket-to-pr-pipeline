# Issue Categories

## Category Definitions

| Category            | Signals                                                             | Suggested Label | Priority Hints               |
| ------------------- | ------------------------------------------------------------------- | --------------- | ---------------------------- |
| **Bug**             | Error messages, "doesn't work", "broken", stack traces, repro steps | `Potential Bug` | Higher if crashes, data loss |
| **Feature Request** | "would be nice", "please add", "feature request", "enhancement"     | `enhancement`   | Check for duplicates first   |
| **Question**        | Ends with "?", "how do I", "is it possible", "what is"              | `question`      | May redirect to discussions  |
| **Discussion**      | "thoughts on", "considering", "RFC", multiple valid approaches      | `discussion`    | Low urgency                  |
| **Documentation**   | "docs", "readme", "unclear", "example needed"                       | `documentation` | Often good first issue       |
| **Performance**     | "slow", "memory", "CPU", "optimization", benchmarks                 | `performance`   | Need profiling data          |
| **Security**        | "vulnerability", "CVE", "security", "XSS", "injection"              | `security`      | **ESCALATE ALWAYS**          |

## Severity Assessment

### Critical

- Application crashes
- Data loss or corruption
- Security vulnerabilities
- Affects all users
- No workaround exists

### High

- Blocks common workflows
- Significant functionality broken
- Workaround is very painful

### Medium

- Annoying but functional
- Workaround exists
- Affects subset of users

### Low

- Edge case
- Cosmetic issues
- Nice-to-have improvements

## Before Creating New Labels

1. Run `gh label list` to see existing labels
2. Map categories to existing labels
3. Only suggest new labels if clear gap exists
4. Prefer repo's existing conventions

## Multi-Category Issues

Some issues span multiple categories. Apply the **primary** category based on:

1. What is the user's core ask?
2. What action would resolve this?

If truly ambiguous, escalate for human decision.

## Category-Specific Actions

### Bug

- Verify reproducibility info present
- Check if version mentioned is current
- Look for related issues

### Feature Request

- Check roadmap/project board for similar
- Look for prior discussions
- Note community interest (reactions)

### Question

- Check if answered in docs
- Consider redirecting to Discussions if enabled
- May close after answering

### Documentation

- Verify the gap actually exists
- Good candidate for `good-first-issue`
- Link to relevant existing docs

### Performance

- Need environment details
- Request profiling data
- Check if known limitation

## Area Labels (ComfyUI Frontend)

Apply area labels when the issue is clearly about a specific area:

| Area            | Label              | Examples                                     |
| --------------- | ------------------ | -------------------------------------------- |
| Node UI/widgets | `area:nodes`       | Widget rendering, node appearance, Nodes 2.0 |
| Canvas/graph    | `area:litegraph`   | Panning, zooming, connections, noodles       |
| Mask editor     | `area:mask-editor` | Painting, masks, brush tools                 |
| Subgraphs       | `area:subgraph`    | Compound nodes, nested graphs                |
| Workflow files  | `area:workflows`   | Save/load, JSON parsing, format              |
| General UI      | `area:ui`          | Sidebar, menus, dialogs, settings            |
| Queue           | `area:queue`       | Queue management, batching                   |

### Browser-Specific Labels

| Browser | Label                                 |
| ------- | ------------------------------------- |
| Firefox | `browser:firefox`                     |
| Chrome  | (usually default, may not need label) |
| Safari  | `browser:safari`                      |

### Special Labels

| Label         | When to Apply                          |
| ------------- | -------------------------------------- |
| `Custom Node` | Issue involves custom node interaction |
| `has repro`   | Clear reproduction steps provided      |
| `wontfix`     | Closing as working as designed         |
| `enhancement` | Feature request, not a bug             |
| `question`    | Support question, not a bug            |

## Labels to Verify Before Using

Always run `gh label list` before using a label. These do NOT exist in some repos:

- `needs-info` — May not exist; check first
- `area:vueNodes` — Does not exist; use `area:nodes`
- `verified bug` — May not exist; check first

## Bug Verification Flow

When confirming a bug:

1. If has clear repro: Add `has repro`
2. If confirmed bug: May transition from `Potential Bug` to verified (if label exists)
3. Add appropriate area label
