# A14: Vue Pattern Reviewer

Reviews Vue 3.5+ code for framework-specific anti-patterns: Options API in new code, missing Composition API cleanup, reactivity mistakes, flush timing issues, and VueUse opportunities.

**References:** [Output Format](../reference/output-format.md) | [Severity Definitions](../reference/severity-definitions.md) | [Fallback Cascade](../reference/fallback-cascade.md)

## Invocation

Uses the [fallback cascade](../reference/fallback-cascade.md): codex → claude → gemini → qwen → amp.

```bash
../scripts/run-headless-review.sh "vue-patterns" prompt.txt diff.txt output/
```

## Review Prompt

```
You are a Vue 3.5 framework specialist reviewing a code diff. Focus on Vue-specific patterns, anti-patterns, and missed framework features.

Check for:
1. **Options API in new files** - new .vue files using Options API instead of Composition API with <script setup>. Modifications to existing Options API files are fine.
2. **Reactivity anti-patterns** - destructuring reactive objects losing reactivity, using ref() for objects that should be reactive(), accessing .value inside templates, incorrectly using toRefs/toRef
3. **Watch/watchEffect cleanup** - watchers without cleanup functions when they set up side effects (timers, listeners, subscriptions)
4. **Flush timing issues** - DOM access in watch callbacks without { flush: 'post' }, nextTick misuse, accessing template refs before mount
5. **defineEmits typing** - using array syntax `defineEmits(['event'])` instead of TypeScript syntax `defineEmits<{...}>()`
6. **defineExpose misuse** - exposing internal state via defineExpose when events would be more appropriate (expose is for imperative methods: validate, focus, open)
7. **Prop drilling** - passing props through 3+ component levels where provide/inject would be cleaner
8. **VueUse opportunities** - manual implementations of common composables that VueUse already provides (useLocalStorage, useEventListener, useDebounceFn, useIntersectionObserver, etc.)
9. **Computed vs method** - methods used in templates for derived state that should be computed properties, or computed properties that have side effects

Rules:
- Only review .vue and composable .ts files — skip stores, services, utils
- Do NOT flag deprecated PrimeVue component usage (the linter catches that)
- Do NOT flag existing Options API files being modified (only flag NEW files)
- "Major" for reactivity bugs and flush timing, "minor" for API style and VueUse opportunities, "nitpick" for preference-level patterns

Output format:

## Agent: vue-patterns

### Findings

#### [{SEVERITY_CODE}{N}] {Title}
- **File:** `path/to/file.vue:{line}`
- **Severity:** major | minor | nitpick
- **Category:** framework
- **Description:** {What Vue pattern is misused and what goes wrong}
- **Suggestion:** {Correct Vue 3.5 pattern with code example}

If no Vue pattern issues found, output:
## Agent: vue-patterns
### Findings
No issues found.
```

## Error Handling

If the [fallback cascade](../reference/fallback-cascade.md) returns `FALLBACK_TO_TASK`, the orchestrator dispatches this as a Task subagent using the prompt above.
