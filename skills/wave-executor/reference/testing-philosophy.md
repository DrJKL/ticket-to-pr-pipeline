# Testing Philosophy Reference

Comprehensive testing strategy for wave-executor. The goal is 100% coverage and catching every possible defect before it reaches production. This is not aspirational — it is the standard.

## Test Pyramid (Extended)

```
                    ┌─────────┐
                    │  E2E /  │  Few, slow, high confidence
                    │  Smoke  │  Critical user journeys only
                   ┌┴─────────┴┐
                   │ Integration│  Service boundaries, API contracts
                   │   Tests    │  Database queries, external services
                  ┌┴────────────┴┐
                  │  Component /  │  React/Vue components with mocks
                  │  Module Tests │  Module-level behavior
                 ┌┴──────────────┴┐
                 │   Unit Tests    │  Many, fast, isolated
                 │  (Foundation)   │  Pure functions, business logic
                 └────────────────┘
```

Plus lateral test types that cut across the pyramid:

- **Property-based tests** — at unit/integration level
- **Contract tests** — at integration level
- **Mutation tests** — validate test quality itself
- **Fuzz tests** — at unit level for parsers/input handlers
- **Snapshot tests** — at component level
- **Performance tests** — at unit/integration level
- **Security tests** — at all levels
- **Accessibility tests** — at component/E2E level
- **Chaos tests** — at system level (service failure, network partition)

---

## Test Type Guide

### Unit Tests

**When**: Every function, every method, every branch
**What to test**:

- Happy path (expected inputs → expected outputs)
- Edge cases (empty, null, undefined, zero, negative, MAX_INT, NaN, Infinity)
- Error paths (invalid inputs, missing deps, thrown exceptions)
- Boundary conditions (off-by-one, exactly-at-limit, one-past-limit)
- Type coercion traps (0 vs false vs null vs undefined vs "")
- Unicode and special characters (emoji, RTL text, zero-width chars)
- Large inputs (what happens with 1M items?)
- Concurrent access (if applicable)

```typescript
describe('calculateDiscount', () => {
  // Happy path
  it('applies 10% discount for orders over $100', () => { ... });

  // Edge cases
  it('returns 0 discount for $0 order', () => { ... });
  it('handles negative amounts gracefully', () => { ... });
  it('handles Number.MAX_SAFE_INTEGER without overflow', () => { ... });
  it('handles floating point precision ($99.999...)', () => { ... });
  it('handles NaN input', () => { ... });
  it('handles Infinity input', () => { ... });

  // Boundary
  it('no discount at exactly $99.99', () => { ... });
  it('applies discount at exactly $100.00', () => { ... });
  it('applies discount at $100.01', () => { ... });

  // Error paths
  it('throws for non-numeric input', () => { ... });
  it('throws for string that looks like a number', () => { ... });
});
```

### Property-Based Tests

**When**: Data transformations, serialization, algorithms, mathematical operations
**What to test**: Invariants that hold for ALL valid inputs

```typescript
import { fc } from '@fast-check/vitest'

// Roundtrip: serialize then deserialize = identity
fc.assert(
  fc.property(fc.anything(), (data) => {
    expect(deserialize(serialize(data))).toEqual(data)
  })
)

// Monotonicity: if input grows, output doesn't shrink
fc.assert(
  fc.property(fc.nat(), fc.nat(), (a, b) => {
    if (a <= b) expect(calculate(a)).toBeLessThanOrEqual(calculate(b))
  })
)

// Idempotency: applying twice = applying once
fc.assert(
  fc.property(fc.string(), (s) => {
    expect(normalize(normalize(s))).toEqual(normalize(s))
  })
)

// Commutativity: order doesn't matter
fc.assert(
  fc.property(fc.integer(), fc.integer(), (a, b) => {
    expect(add(a, b)).toEqual(add(b, a))
  })
)
```

### Contract Tests

**When**: Service boundaries, API consumers/producers, microservice communication
**What to test**: The agreement between consumer expectations and provider capabilities

```typescript
describe('UserService contract', () => {
  it('GET /users/:id returns expected schema', () => {
    const user = userService.getById('123')
    expect(user).toMatchSchema({
      id: expect.any(String),
      name: expect.any(String),
      email: expect.stringMatching(/@/),
    })
  })

  it('POST /users validates required fields', () => {
    expect(() => userService.create({})).toThrow(/email is required/)
  })
})
```

### Mutation Testing

**When**: After achieving high coverage, to validate test quality
**Purpose**: Intentionally break code and verify tests catch it

```bash
# JS/TS
npx stryker init && npx stryker run

# Rust
cargo install cargo-mutants && cargo mutants

# Python
pip install mutmut && mutmut run
```

**Target**: ≥90% mutation score. Common surviving mutants:

- Boundary changes (`<` → `<=`) — need boundary tests
- Negation (`true` → `false`) — need boolean path tests
- Return value changes — need output assertion tests
- Removed side effects — need side effect verification tests

### Fuzz Testing

**When**: Parsers, deserializers, validators, input handlers, CLI args

```typescript
fc.assert(
  fc.property(fc.string(), (input) => {
    // Should never throw unhandled exception
    expect(() => parseConfig(input)).not.toThrow(TypeError)
  })
)

fc.assert(
  fc.property(fc.uint8Array(), (bytes) => {
    // Binary parser handles any input without crashing
    const result = parseBinaryFormat(bytes)
    expect(result).toBeDefined()
  })
)
```

### Snapshot Tests

**When**: UI components, serialized outputs, generated code, API responses

```typescript
it('renders user profile correctly', () => {
  const component = render(<UserProfile user={mockUser} />);
  expect(component).toMatchSnapshot();
});
```

### Performance Tests

**When**: Hot paths, algorithms, database queries, API endpoints

```typescript
it('processes 10k records in under 100ms', () => {
  const records = generateRecords(10_000)
  const start = performance.now()
  processRecords(records)
  expect(performance.now() - start).toBeLessThan(100)
})
```

### Security-Focused Tests

**When**: Auth, input handling, data access, API endpoints

```typescript
describe('security', () => {
  it('prevents SQL injection in search', () => { ... });
  it('prevents XSS in user-generated content', () => { ... });
  it('prevents path traversal in file operations', () => { ... });
  it('enforces auth on all protected endpoints', () => { ... });
  it('rate limits login attempts', () => { ... });
  it('sanitizes error messages (no stack traces in prod)', () => { ... });
  it('validates JWT expiry and signature', () => { ... });
  it('prevents IDOR (user A cannot access user B data)', () => { ... });
  it('rejects oversized request bodies', () => { ... });
  it('handles malformed Content-Type headers', () => { ... });
});
```

### Accessibility Tests

**When**: UI components, pages, forms

```typescript
import { axe } from 'jest-axe';

it('has no accessibility violations', async () => {
  const { container } = render(<LoginForm />);
  expect(await axe(container)).toHaveNoViolations();
});
it('supports keyboard navigation', () => { ... });
it('has proper ARIA labels on interactive elements', () => { ... });
```

### Smoke Tests

**When**: After all code is written, verify the system works as a whole

```typescript
describe('smoke tests', () => {
  it('application starts without errors', () => { ... });
  it('health endpoint returns 200', () => { ... });
  it('can complete core user journey', () => { ... });
  it('handles graceful shutdown', () => { ... });
});
```

---

## Creative Edge Case Generation

### Subagent Prompt for Test Brainstorming

Dispatch this when implementing any feature:

```
Task("You are an adversarial QA engineer. Your ONLY job is to generate
test case ideas for the following feature:

[FEATURE DESCRIPTION]

Generate test cases across ALL of these dimensions:
1. Happy paths (3-5 cases)
2. Edge cases (10+ cases) — empty, null, boundary, overflow, unicode, emoji
3. Error paths (5+ cases) — what goes wrong?
4. Concurrency (3+ cases) — race conditions, parallel access, deadlocks
5. Security (5+ cases) — injection, auth bypass, data leakage, IDOR, XSS
6. Performance (3+ cases) — large inputs, many iterations, memory pressure
7. Integration (3+ cases) — how does this interact with other features?
8. Adversarial (5+ cases) — if trying to BREAK this, what would you try?
9. State transitions (3+ cases) — invalid state sequences, double operations
10. Recovery (3+ cases) — crash recovery, partial failure, retry behavior

Be creative. Think of cases the developer would NEVER think of.
Include specific input values and expected outcomes for each case.
Format as a prioritized checklist.")
```

### The "Evil User" Technique

For each feature, ask: "If I were a malicious user, what would I try?"

- Send 10MB request body
- Unicode control characters in text fields
- Missing required headers
- Replay old auth tokens
- Concurrent identical requests
- Emoji in every field 🎉
- JSON nested 1000 levels deep
- Negative quantities in e-commerce
- Year 2038, year 9999, year 0001 in date fields
- Content-Type mismatch (send XML with JSON header)
- Request body with null bytes
- Username that looks like SQL: `admin'--`
- File upload with `.exe` extension renamed to `.jpg`

### The "Forgetful Developer" Technique

For each feature, ask: "What breaks if someone changes this code without reading tests?"

- Removing a validation check
- Changing a default value
- Reordering function parameters
- Changing `<` to `<=`
- Removing an `await`
- Changing a timeout from 5s to 500ms
- Swapping function arguments

### The "Different Test Philosophy" Technique

Explore multiple testing approaches for the same feature:

- **Behavior-Driven**: Given/When/Then — focus on user-visible behavior
- **Example-Based**: Concrete input/output pairs
- **Property-Based**: Invariants that hold for all valid inputs
- **Mutation-Based**: What code changes would my tests miss?
- **Chaos-Based**: What happens when dependencies fail?
- **Contract-Based**: Does this meet the consumer's expectations?

---

## Coverage Measurement

### Getting to 100%

```bash
# Detailed coverage report
pnpm test:unit --coverage --coverageReporters=text-summary --coverageReporters=lcov

# Identify uncovered lines
pnpm test:unit --coverage | grep -E "^(Stmts|Branch|Funcs|Lines)"
```

### Gap Analysis Process

1. Run coverage report
2. Sort files by coverage (lowest first)
3. For each uncovered line:
   - Is it reachable code? → Write a test
   - Is it dead code? → Delete it
4. For each uncovered branch:
   - Identify the condition → Write test for untaken branch
5. Re-run coverage
6. Repeat until ≥98% (target 100%)

### What 100% Coverage Actually Means

Line coverage alone is insufficient. Pursue ALL four:

- **Line/statement coverage** (floor)
- **Branch coverage** (every if/else path)
- **Condition coverage** (every boolean sub-expression)
- **Mutation coverage** (tests catch code changes)

Line coverage is the floor, not the ceiling.
