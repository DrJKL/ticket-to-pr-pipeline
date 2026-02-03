# Response Templates

Canned responses for common triage situations. Customize to match repo's tone.

## Version Verification

Use when issue is reported on an old version (>3 minor versions behind current).

### Version Check Request

```markdown
Version check: This was reported on v[OLD_VERSION]. The current version is v[CURRENT_VERSION].

Could you verify if this issue still occurs on the latest version? There have been several fixes since then that may have addressed this.
```

### Version Check with Specific PRs

```markdown
Version check: This was reported on v[OLD_VERSION].

Since then, we've merged several related fixes:

- PR #XXXX - [brief description]
- PR #YYYY - [brief description]

Could you verify if this is still an issue on v[CURRENT_VERSION]?
```

## Requesting Information

### Missing Reproduction Steps

```markdown
Thanks for reporting this! To help us investigate, could you provide:

- [ ] Steps to reproduce the issue
- [ ] Expected vs actual behavior
- [ ] Your environment (OS, browser, version)

If you've already tried, check our [troubleshooting guide](link) for common solutions.
```

### Missing Version/Environment

```markdown
What version are you using? You can find this in Settings → About.

Also, please share:

- Browser (Chrome, Firefox, Safari, etc.)
- Operating system
- Whether you're using Desktop app or web interface
```

### Unclear Expected Behavior

```markdown
Could you clarify what you expected to happen? Understanding your goal will help us determine if this is a bug or if we need to improve the documentation.
```

### Needs Minimal Reproduction

```markdown
Could you provide a minimal reproduction? This helps us isolate the issue.

Ideally:

1. A small code snippet or repo that demonstrates the problem
2. The exact commands to run
3. What you expected vs. what happened

If the issue is complex, even a failing test case helps.
```

## Stale Issue Check-in

```markdown
Hi! This issue has been quiet for a while.

Is this still relevant for you? If so, any additional context would help us prioritize it.

If this is no longer an issue, feel free to close it — or we'll close it in 30 days if there's no response.
```

## Closing Issues

### Duplicate

```markdown
Thanks for reporting! This appears to be a duplicate of #[NUMBER].

I'm closing this to consolidate discussion there. Please add any additional context to the original issue.
```

### Already Fixed

```markdown
Good news — this was fixed in #[PR_NUMBER] / [commit].

The fix is available in version X.Y.Z. Please upgrade and let us know if you're still seeing issues.
```

### Cannot Reproduce

```markdown
We weren't able to reproduce this issue with the information provided.

If you're still experiencing this:

1. Please update to the latest version
2. Provide a minimal reproduction
3. Include your full environment details

Feel free to reopen with more details!
```

### Stale - No Response

```markdown
Closing due to inactivity. If this is still an issue, please reopen with:

- Confirmation you're on the latest version
- Updated reproduction steps

Thanks for your understanding!
```

### Feature Deprecated

```markdown
The feature mentioned in this issue has been deprecated as of version X.

For migration guidance, see: [link to migration guide]

If you have questions about the new approach, please open a new issue.
```

### Out of Scope

```markdown
Thanks for the suggestion! This is outside the current scope of the project.

For context: [brief explanation]

If you'd like to discuss further, consider opening a Discussion instead.
```

### Working as Intended

```markdown
After investigation, this appears to be working as intended.

The current behavior is: [explanation]

If you believe this should work differently, we'd welcome a feature request with your use case!
```

### Closing with Workaround (Permanent)

```markdown
Closing this issue as the workaround described is the intended approach.

[Brief explanation of why this is the expected pattern]

If you have a different use case that isn't covered, please open a new issue with those details.
```

## Transfers

### Transfer Notice

```markdown
This appears to be a [backend/manager/desktop] issue rather than a frontend bug.
Transferring to [target-repo] for proper handling.
```

### Backend Transfer

```markdown
This appears to be a backend/execution issue rather than a frontend bug.
Transferring to Comfy-Org/ComfyUI for proper handling.
```

### Manager Transfer

```markdown
This appears to be related to ComfyUI-Manager (the custom node version).
Transferring to Comfy-Org/ComfyUI-Manager for proper handling.
```

### Desktop Transfer

```markdown
This appears to be a Desktop app specific issue.
Transferring to Comfy-Org/desktop for proper handling.
```

## Linking Related Issues

### Related Issues Pattern

```markdown
This appears related to:

- #XXXX - [brief description]
- #YYYY - [brief description]

[Context about pattern/common cause if known]
```

### Consolidation Notice

```markdown
This issue appears to be tracking the same underlying problem as #XXXX.

I'm closing this as a duplicate to consolidate discussion. Please add any additional context to the original issue.
```

## Categorizing

### Redirecting to Discussions

```markdown
This looks like a question/discussion rather than a bug report.

I'm transferring this to Discussions where you'll likely get faster help from the community.

[For repos with Discussions enabled]
```

### Labeling as Enhancement

```markdown
Thanks for the suggestion! I've labeled this as an enhancement for consideration.

If others are interested, please add a 👍 reaction to help us prioritize.
```

### Good First Issue

```markdown
This looks like a good first issue for new contributors!

If you're interested in contributing, check our [contributing guide](link) to get started.
```

## Tone Guidelines

- Be warm but professional
- Thank people for reporting
- Never be dismissive or condescending
- Explain the "why" when closing
- Offer alternatives when saying no
- Match existing repo communication style (check previous issues)

## Customization Checklist

Before using these templates:

- [ ] Replace `[link]` placeholders with actual links
- [ ] Add repo-specific commands for version checking
- [ ] Match tone to existing issues
- [ ] Add repo-specific troubleshooting references
- [ ] Update Discussions reference if not enabled
