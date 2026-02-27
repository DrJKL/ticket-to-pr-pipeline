# Fallback Cascade

Defines how AI multi-model reviewers (Group A, agents A2-A7) are dispatched. Each agent attempts providers in order until one succeeds.

See also: [Output Format](./output-format.md) | [Severity Definitions](./severity-definitions.md)

## Provider Order

```
codex  →  claude  →  gemini  →  qwen  →  amp (final)
```

| Priority | Provider        | CLI Command                              | Timeout |
| -------- | --------------- | ---------------------------------------- | ------- |
| 1        | OpenAI Codex    | `codex exec -q "{prompt}"`               | 120s    |
| 2        | Claude Code     | `CLAUDE_CODE_ENTRYPOINT='' claude -p "{prompt}"` | 120s    |
| 3        | Gemini CLI      | `gemini -p "{prompt}"`                   | 120s    |
| 4        | Qwen Code       | `qwen -p "{prompt}"`                     | 120s    |
| 5 (final)| Amp (self)      | Task subagent within orchestrating session | None    |

## Usage

The `run-headless-review.sh` script implements this cascade. Agent markdown files reference it via:

```bash
../scripts/run-headless-review.sh "{agent-id}" "{prompt}" "{diff_file}"
```

## How It Works

1. Script reads the prompt and diff from arguments/files
2. Tries each provider in order:
   - Pipes prompt + diff to the CLI
   - Waits up to timeout seconds
   - Checks exit code and output validity
3. On success: writes output to `{agent-id}.review.md` and exits
4. On failure: logs the error and tries next provider
5. Final fallback (amp): returns a marker indicating the orchestrator should dispatch this as a Task subagent instead

## Success Criteria

A provider attempt is considered **successful** if:

- Exit code is 0
- Output is non-empty
- Output contains `## Agent:` header (basic format validation)

## Failure Modes

| Failure              | Behavior                                    |
| -------------------- | ------------------------------------------- |
| CLI not installed    | Skip immediately, try next                  |
| Auth error           | Skip, log warning                           |
| Timeout              | Kill process, try next                      |
| Empty output         | Treat as failure, try next                  |
| Malformed output     | Accept anyway (orchestrator handles cleanup) |
| All providers fail   | Return `FALLBACK_TO_TASK` marker             |

## Environment Variables

| Variable                    | Purpose                              | Default  |
| --------------------------- | ------------------------------------ | -------- |
| `HEADLESS_TIMEOUT`          | Per-provider timeout in seconds      | `120`    |
| `HEADLESS_SKIP_PROVIDERS`   | Comma-separated providers to skip    | (none)   |
| `HEADLESS_PRIMARY_ONLY`     | Set to `1` to skip fallbacks         | `0`      |

## Model Diversity

Using different providers intentionally produces diverse review perspectives:

- **Codex** (primary): strong at code reasoning and catching logic errors
- **Claude**: excels at nuanced architectural and security analysis
- **Gemini**: good at performance analysis and broad pattern recognition
- **Qwen**: strong at code-specific analysis, alternative perspective
- **Amp** (final): guaranteed availability, uses orchestrator's own model

The orchestrator compiles all findings regardless of which provider ran. The source provider is noted in the output metadata but does not affect severity classification.
