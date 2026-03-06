# D4 Remaining Tasks — Implementation Plan

## Overview

Three tasks remain to complete Wave D4 (Gradual Rollout):

1. **API-Gateway proxy routes** — forward `/v1/orchestrator/*` to the orchestrator Cloud Run service
2. **Switch to live mode** — flip `ORCHESTRATOR_MODE=live` for code reviews + newly assigned tickets
3. **Monitor for 48h** — verify decisions, no code changes needed

This plan covers tasks 1 and 2 (task 3 is an operational monitoring step).

## Prerequisites

- [x] Orchestrator API endpoints exist (`/api/status`, `/api/pause`, `/api/resume`, `/api/costs`, `/api/alerts`, `/api/alerts/:id/acknowledge`)
- [x] Dashboard API client (`apps/dashboard/src/lib/api/orchestrator.ts`) targets `${gateway}/v1/orchestrator/*`
- [x] Orchestrator is deployed to Cloud Run in shadow mode
- [x] `deps.ts` wires up real clients for live mode
- [x] 962 tests passing, 100% coverage

---

## Task 1: Create orchestrator proxy route file

**File**: `apps/api-gateway/src/routes/orchestrator.ts` (new)

**Action**: Create a Hono route group that proxies all `/orchestrator/*` requests to the orchestrator Cloud Run service. Use `fetch` to forward requests, passing through method, headers, and body.

**Code**:

```typescript
import { Hono } from 'hono'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'api-gateway' })

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_INTERNAL_URL || 'http://orchestrator:8080'

const orchestrator = new Hono()

orchestrator.all('/*', async (c) => {
  const path = c.req.path.replace(/^\/orchestrator/, '') || '/'
  const target = `${ORCHESTRATOR_URL}/api${path}`

  const headers = new Headers(c.req.raw.headers)
  headers.delete('host')

  try {
    const upstream = await fetch(target, {
      method: c.req.method,
      headers,
      body: ['GET', 'HEAD'].includes(c.req.method) ? undefined : c.req.raw.body,
      // @ts-expect-error duplex needed for streaming body
      duplex: 'half',
    })

    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
      },
    })
  } catch (err) {
    logger.error({ err, path: target }, 'Orchestrator proxy error')
    return c.json({ error: 'Orchestrator unavailable' }, 502)
  }
})

export { orchestrator }
```

**Verify**: File exists, `npx tsc --noEmit` passes for api-gateway

---

## Task 2: Create orchestrator proxy route tests

**File**: `apps/api-gateway/src/routes/orchestrator.test.ts` (new)

**Action**: Test the proxy route — mock `fetch`, verify GET/POST forwarding, error handling, path rewriting.

**Tests to cover**:

1. GET `/orchestrator/status` → proxies to `ORCHESTRATOR_URL/api/status`
2. POST `/orchestrator/pause` → proxies with body
3. Upstream error → returns 502
4. Passes through response status and content-type
5. Strips host header before proxying

**Verify**: `npx vitest run apps/api-gateway/src/routes/orchestrator.test.ts` — all pass

---

## Task 3: Register orchestrator routes in api-gateway server.ts

**File**: `apps/api-gateway/src/server.ts` (edit)

**Action**: Import the orchestrator route and mount it under the authenticated `v1` router at `/orchestrator`.

**Change**:

```diff
+ import { orchestrator } from './routes/orchestrator.js'

  v1.route('/tickets', claim)
  v1.route('/sync', sync)
+ v1.route('/orchestrator', orchestrator)
```

**Verify**: `npx vitest run apps/api-gateway/src/http.integration.test.ts` — existing tests still pass

---

## Task 4: Add orchestrator proxy integration tests to http.integration.test.ts

**File**: `apps/api-gateway/src/http.integration.test.ts` (edit)

**Action**: Add tests that verify:

1. `/v1/orchestrator/status` returns 401 without auth
2. `/v1/orchestrator/status` with auth → proxies to orchestrator (mock fetch)

**Verify**: `npx vitest run apps/api-gateway/src/http.integration.test.ts` — all pass

---

## Task 5: Add ORCHESTRATOR_INTERNAL_URL env var to Terraform

**File**: `terraform/cloud-run.tf` (edit)

**Action**: Add the orchestrator internal URL env var to the api-gateway container so it knows where to proxy.

**Change** (in the api_gateway resource, after the NODE_ENV env block at line 53):

```hcl
      env {
        name  = "ORCHESTRATOR_INTERNAL_URL"
        value = google_cloud_run_v2_service.orchestrator.uri
      }
```

**Verify**: `terraform validate` passes (or manual review)

---

## Task 6: Add public orchestrator status endpoint

**File**: `apps/api-gateway/src/routes/public.ts` (edit)

**Action**: Add a read-only `/orchestrator/status` route to the public routes for unauthenticated health/mode checks (used by monitoring/status pages).

**Change**:

```diff
+ publicRoutes.get('/orchestrator/status', async (c) => {
+   const url = process.env.ORCHESTRATOR_INTERNAL_URL || 'http://orchestrator:8080'
+   try {
+     const upstream = await fetch(`${url}/health`)
+     const body = await upstream.text()
+     return new Response(body, {
+       status: upstream.status,
+       headers: { 'content-type': 'application/json' },
+     })
+   } catch {
+     return c.json({ status: 'unavailable' }, 502)
+   }
+ })
```

**Verify**: `npx vitest run` — all tests pass

---

## Task 7: Switch ORCHESTRATOR_MODE to live in Terraform

**File**: `terraform/cloud-run.tf` (edit)

**Action**: Change the orchestrator mode from `shadow` to `live`.

**Change** (line 406):

```diff
-        value = "shadow"
+        value = "live"
```

**Verify**: `terraform plan` shows only the env var change

---

## Task 8: Wire up full Orchestrator DI in index.ts for live mode

**File**: `apps/orchestrator/src/index.ts` (edit)

**Action**: In the `if (config.mode === 'live')` block, actually instantiate the Orchestrator with `createOrchestratorDeps` and call `start()`. The current code only logs a message.

**Change**:

```diff
+ import { createOrchestratorDeps } from './deps.js'
+ import { Octokit } from '@octokit/rest'
+ import { Client as NotionClient } from '@notionhq/client'
+ import { WebClient as SlackClient } from '@slack/web-api'
+ import Redis from 'ioredis'

- const orchestrator: Orchestrator | null = null
+ let orchestrator: Orchestrator | null = null

  if (config.mode === 'live') {
-   logger.info({}, 'Live mode — orchestrator DI wiring deferred until external clients available')
+   const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN })
+   const notionClient = new NotionClient({ auth: process.env.NOTION_API_KEY })
+   const slackClient = new SlackClient(process.env.SLACK_BOT_TOKEN)
+   const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')
+
+   const deps = createOrchestratorDeps(config, { octokit, notionClient, slackClient, redis })
+   orchestrator = new Orchestrator(config, deps)
+
+   orchestrator.start().catch((err) => {
+     logger.error({ err }, 'Failed to start orchestrator')
+   })
+
+   logger.info({}, 'Live mode — orchestrator started with full DI')
  }
```

**Verify**: `npx tsc --noEmit` passes, manual review of import resolution

---

## Task 9: Run full test suite and verify coverage

**Action**: Run all tests to confirm 100% coverage is maintained.

**Command**:

```bash
cd apps/orchestrator && npx vitest run --coverage
cd apps/api-gateway && npx vitest run --coverage
cd apps/dashboard && npx vitest run
```

**Expected**: All 962+ tests pass, 100% statement/function/line coverage

---

## Execution Order

1. Tasks 1–2 (proxy route + tests) — can be done together
2. Task 3 (register route in server.ts)
3. Task 4 (integration test updates)
4. Task 6 (public status endpoint)
5. Task 9 (verify full suite)
6. **Commit & deploy the gateway changes**
7. Task 5 (Terraform env var — separate commit for infra)
8. Task 8 (live mode DI wiring)
9. Task 7 (flip to live — **last step, after gateway is deployed**)

## Rollback

- **Instant kill switch**: `POST /v1/orchestrator/pause` with `{ "workflow": "all" }` via dashboard
- **Env var rollback**: `gcloud run services update orchestrator --set-env-vars ORCHESTRATOR_MODE=shadow`
- **Revision rollback**: `gcloud run services update-traffic orchestrator --to-revisions=<previous>=100`
