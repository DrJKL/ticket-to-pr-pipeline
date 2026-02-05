# Security & API Access Audit

**Date:** 2026-02-05
**Triggered by:** Dashboard auth failure (fixed in 9f7427b)

## Issues Found

### 1. ✅ FIXED: Dashboard calling authenticated endpoint

**Severity:** High (caused runtime failure)
**Status:** Fixed in 9f7427b

The dashboard was calling `/v1/tickets` which requires Bearer token auth, but the dashboard is a public web app with no API key.

**Fix:** Added `/public/tickets` and `/public/tickets/:id` routes without auth.

---

### 2. ⚠️ CORS allows any \*.web.app origin

**Severity:** Low
**File:** `apps/api-gateway/src/middleware/cors.ts` (line 16-17)

```typescript
if (origin.endsWith('.web.app') || origin.endsWith('.firebaseapp.com')) {
  return origin
}
```

**Risk:** Any Firebase-hosted app can make requests to the API. This is intentional for flexibility but worth noting.

**Recommendation:** Consider restricting to `ticket-pipeline-*.web.app` pattern if security is a concern.

---

### 3. ✅ FIXED: GitHub webhook has no signature verification

**Severity:** Medium
**Status:** Fixed - verification added, enabled when `GITHUB_WEBHOOK_SECRET` is set
**Files:** `apps/pr-checker/src/webhook.ts`, `apps/pr-checker/src/index.ts`

The `/webhook/github` endpoint now verifies the `X-Hub-Signature-256` header when `GITHUB_WEBHOOK_SECRET` is configured.

**To enable:** Add `GITHUB_WEBHOOK_SECRET` to Secret Manager and configure in Cloud Run.

---

### 4. ✅ OK: Worker services use direct DB access (no API auth needed)

**Status:** Not an issue

The pr-checker, notion-sync, and retry-worker services connect directly to the database via `DATABASE_URL`, not through the API Gateway. This is intentional and correct - they're internal services.

---

### 5. ✅ OK: Pipeline client handles auth correctly

**Status:** Not an issue
**File:** `packages/pipeline-client/src/client.ts`

The client:

- Uses `PIPELINE_API_KEY` env var if set
- Falls back to GCP metadata service for Cloud Run identity tokens
- Always sends Bearer token to `/v1/*` routes

Skills use this client, so they get proper auth automatically.

---

### 6. ⚠️ Skills documentation shows localhost as default

**Severity:** Informational
**Files:** All skill SKILL.md files

Skills show `PIPELINE_API_URL="http://localhost:3000"` as the example. This is fine for docs but users must override it.

**Status:** Working as intended - the client falls back to env vars at runtime.

---

### 7. ✅ FIXED: Health endpoint accessible without auth under /v1

**Severity:** Low
**Status:** Fixed - removed redundant `/v1/health` mount

Health checks are now only available at `/health/*` (public, no auth required).

---

### 8. ✅ OK: Public routes are read-only

**Status:** By design
**File:** `apps/api-gateway/src/routes/public.ts`

The `/public/*` routes only expose GET endpoints:

- `GET /public/tickets` - list
- `GET /public/tickets/:id` - get by ID

No mutation endpoints are exposed publicly.

---

## Action Items

| Priority | Issue                             | Action                                              | Status     |
| -------- | --------------------------------- | --------------------------------------------------- | ---------- |
| Medium   | GitHub webhook unverified (#3)    | Implement signature verification                    | ✅ Fixed   |
| Low      | Redundant /v1/health mount (#7)   | Remove v1.route('/health', health)                  | ✅ Fixed   |
| Low      | CORS wildcard for \*.web.app (#2) | Decide if this is acceptable or needs tightening    | Acceptable |
| None     | Skills localhost docs (#6)        | Working as intended - env vars override at runtime  | N/A        |
| None     | Workers direct DB access (#4)     | Correct architecture - internal services bypass API | N/A        |

## Conclusion

The main issue (dashboard auth) has been fixed. The remaining items are low-to-medium severity hardening opportunities, not critical issues.
