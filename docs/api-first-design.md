# API-First Design

This document describes the API-first development workflow for the ticket-to-PR pipeline.

## Overview

We use **contract-first API design** to prevent client/server mismatches:

1. **OpenAPI spec is the source of truth** — All API changes start in `apps/api-gateway/openapi.yaml`
2. **Types are generated** — TypeScript types are generated from the spec
3. **Validation is derived** — Zod schemas should match the OpenAPI spec
4. **Clients are kept in sync** — The `@pipeline/client` package uses the same types

## Workflow

### Adding or Modifying an Endpoint

```bash
# 1. Edit the OpenAPI spec first
vim apps/api-gateway/openapi.yaml

# 2. Validate the spec
pnpm --filter @pipeline/api-gateway openapi:validate

# 3. Generate TypeScript types
pnpm --filter @pipeline/api-gateway openapi:types

# 4. Implement the endpoint (types guide your implementation)
# 5. Update @pipeline/client to match
# 6. Run tests
pnpm nx run-many -t test --projects=api-gateway,@pipeline/client
```

### Generating Documentation

```bash
# Generate HTML API docs
pnpm --filter @pipeline/api-gateway openapi:docs

# Docs are written to apps/api-gateway/docs/api.html
```

## Project Structure

```
apps/api-gateway/
├── openapi.yaml           # OpenAPI 3.1 specification (SOURCE OF TRUTH)
├── src/
│   ├── generated/
│   │   └── api-types.ts   # Generated from openapi.yaml
│   ├── types/
│   │   └── index.ts       # Zod schemas (should match OpenAPI)
│   └── routes/
│       ├── tickets.ts     # Route handlers
│       └── sync.ts
└── docs/
    └── api.html           # Generated API documentation

packages/pipeline-client/
├── src/
│   └── client.ts          # SDK client (types should match OpenAPI)
└── README.md              # Usage documentation
```

## OpenAPI Spec Guidelines

### Schema Naming

- Use PascalCase for schema names: `CreateTicketRequest`, `TicketListResponse`
- Use snake_case for property names to match database conventions
- Suffix request bodies with `Request` and responses with `Response`

### Versioning

- The API is versioned via URL path: `/v1/tickets`
- Breaking changes require a new major version
- Add deprecation notices before removing endpoints

### Required vs Optional

- Mark fields as `required` in the schema when validation requires them
- Use `nullable: true` for fields that can be null
- Provide sensible `default` values where applicable

## Tools

| Tool                 | Purpose                         | Command                 |
| -------------------- | ------------------------------- | ----------------------- |
| `@redocly/cli`       | Lint and validate OpenAPI specs | `pnpm openapi:validate` |
| `openapi-typescript` | Generate TypeScript types       | `pnpm openapi:types`    |
| `redocly build-docs` | Generate HTML documentation     | `pnpm openapi:docs`     |

## Benefits

1. **Prevents mismatches** — Client and server agree on contract before implementation
2. **Documentation is always current** — Generated from the same spec
3. **Type safety** — Generated types catch errors at compile time
4. **Faster development** — Clear contract reduces back-and-forth
5. **Better testing** — Can validate responses against schema

## Links

- [OpenAPI Specification](https://spec.openapis.org/oas/v3.1.0)
- [Redocly CLI Docs](https://redocly.com/docs/cli/)
- [openapi-typescript](https://openapi-ts.dev/)

## Security Roadmap

### Current State

- **Internal use only** — No authentication required
- Acceptable for trusted agent-to-gateway communication within the pipeline

### Future Enhancements

- **API key authentication** — Unique keys per agent for identity and access control
- **Rate limiting** — Per-agent request limits to prevent runaway loops
- **Request signing** — HMAC signatures for webhook payloads to verify authenticity
- **Audit logging** — Track all API requests with agent identity, timestamps, and actions
