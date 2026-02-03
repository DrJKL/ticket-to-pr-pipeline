# Dashboard UI Implementation Plan

## Overview

A web-based dashboard for visualizing ticket-to-PR pipeline status. Currently, pipeline status is viewed via CLI through the `pipeline-tracker` skill. This dashboard provides a more accessible, always-on view of pipeline state for operators and stakeholders.

### Why We're Building This

- **CLI limitations:** Current pipeline-tracker skill requires active terminal session
- **Team visibility:** Non-technical stakeholders need pipeline status visibility
- **Monitoring:** Always-on dashboard for operations monitoring
- **Historical view:** Easier to see trends and patterns over time

### Scope

- Read-only dashboard (Phase 1)
- No authentication (internal tool, protected by network/IAM)
- Desktop-first, mobile-friendly

---

## User Stories

1. **As a team lead**, I want to see all active tickets at a glance so I can track team progress
2. **As an operator**, I want to see tickets grouped by state so I can identify bottlenecks
3. **As a developer**, I want to click a ticket to see its full details (PR link, Notion link, history)
4. **As an operator**, I want auto-refresh so the dashboard stays current without manual reload
5. **As a stakeholder**, I want to see pipeline health metrics (throughput, cycle time)

---

## Key Features

### 1. Ticket List View (Primary)

```
┌──────────────────────────────────────────────────────────────────┐
│  Pipeline Dashboard                          ⟳ Auto-refresh: ON │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐    │
│  │ INTAKE  │ │ RESEARCH│ │PLANNING │ │IMPLEMENT│ │   DONE  │    │
│  │    2    │ │    3    │ │    1    │ │    4    │ │   12    │    │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘    │
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ 🟢 ABC-123  Fix login timeout       IMPLEMENTING  2h ago │   │
│  │ 🟡 DEF-456  Add export feature      PR_CREATED    #789   │   │
│  │ 🔴 GHI-789  Database migration      BLOCKED       3d ago │   │
│  │ 🟢 JKL-012  Update API docs         RESEARCH      1h ago │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                  │
│  Showing 22 tickets • Last updated: 2 min ago                   │
└──────────────────────────────────────────────────────────────────┘
```

### 2. Ticket Detail Modal

- Title and description
- Current state with timestamp
- Source link (Notion page or GitHub issue)
- PR link (if created)
- State history timeline
- Metadata (agent_id, duration in current state)

### 3. Filter & Search

- Filter by state (dropdown)
- Filter by source (Notion/GitHub)
- Search by title
- Date range filter

### 4. Metrics Panel (Phase 2)

- Tickets by state (bar chart)
- Average cycle time by state
- Throughput (tickets completed per day/week)
- Bottleneck detection (states with longest dwell time)

---

## Tech Stack Recommendation

### Frontend: **Svelte + SvelteKit (Static)**

**Rationale:**

- Lightweight bundle size (important for dashboard responsiveness)
- Built-in reactivity without virtual DOM overhead
- SvelteKit static adapter for simple deployment
- TypeScript support
- Existing precedent in Sourcegraph ecosystem (Amp uses Svelte)

**Alternatives Considered:**
| Option | Pros | Cons |
|--------|------|------|
| React + Vite | Most popular, large ecosystem | Heavier bundle, more boilerplate |
| Vue 3 | Good DX, template syntax | Less team familiarity |
| Plain HTML/JS | Zero dependencies | Manual state management, no components |
| Svelte | Lightweight, reactive | ✅ Chosen |

### Styling: **Tailwind CSS**

- Utility-first for rapid prototyping
- Small production bundle with purging
- Consistent design system

### Data Fetching: **Native fetch + SvelteKit load functions**

- Generated types from OpenAPI spec
- Auto-refresh with `setInterval`
- No additional data fetching library needed

### Build: **SvelteKit Static Adapter**

- Generates static HTML/JS/CSS
- No Node.js runtime needed
- Easy deployment to any static host

---

## API Requirements

### Existing Endpoints (Sufficient for Phase 1)

| Endpoint               | Purpose          | Notes                                       |
| ---------------------- | ---------------- | ------------------------------------------- |
| `GET /v1/tickets`      | List all tickets | Supports `state`, `limit`, `offset` filters |
| `GET /v1/tickets/{id}` | Ticket details   | Full ticket object                          |
| `GET /v1/health`       | API health check | For dashboard status indicator              |

### Existing Query Parameters

```yaml
# Already available in openapi.yaml
- state: TicketState (filter by state)
- agent_id: string (filter by agent)
- limit: integer (default: 50, max: 100)
- offset: integer (pagination)
```

### New Endpoints Needed (Phase 2)

| Endpoint                       | Purpose                  | Priority |
| ------------------------------ | ------------------------ | -------- |
| `GET /v1/metrics/summary`      | Aggregate metrics        | Phase 2  |
| `GET /v1/tickets/{id}/history` | State transition history | Phase 2  |

### CORS Configuration

Add CORS headers to API Gateway for dashboard origin:

```typescript
// apps/api-gateway/src/middleware/cors.ts
const ALLOWED_ORIGINS = [
  'https://dashboard.ticket-pipeline.run.app', // Production
  'http://localhost:5173', // Local dev
]
```

---

## Deployment Architecture

### Option A: Firebase Hosting (Recommended for Phase 1)

```
┌─────────────────┐       ┌─────────────────────────────────────┐
│   Browser       │──────▶│  Firebase Hosting (Static)          │
│                 │       │  dashboard.ticket-pipeline.web.app  │
└─────────────────┘       └─────────────────────────────────────┘
                                       │
                                       │ API calls
                                       ▼
                          ┌─────────────────────────────────────┐
                          │  API Gateway (Cloud Run)            │
                          │  api-gateway-xxx.run.app            │
                          └─────────────────────────────────────┘
```

**Pros:**

- Free tier for static hosting
- Global CDN with edge caching
- Simple deployment (`firebase deploy`)
- No container management

**Setup:**

```bash
npm install -g firebase-tools
firebase init hosting
firebase deploy
```

### Option B: Cloud Run Static Site

```
┌─────────────────┐       ┌─────────────────────────────────────┐
│   Browser       │──────▶│  Cloud Run (Static Container)       │
│                 │       │  dashboard-xxx.run.app              │
└─────────────────┘       └─────────────────────────────────────┘
```

**Pros:**

- Same infrastructure as API
- Consistent deployment pipeline
- Can add SSR later if needed

**Cons:**

- Container overhead for static files
- Slightly more complex CI/CD

### Option C: Vercel

**Pros:**

- Excellent SvelteKit support
- Zero-config deployment
- Preview deployments per PR

**Cons:**

- External vendor (not GCP)
- May have cold start for edge functions

### Recommendation: **Firebase Hosting**

Best fit for static dashboard that just needs to serve files and make API calls.

---

## Project Structure

```
apps/dashboard/
├── src/
│   ├── lib/
│   │   ├── api/
│   │   │   ├── client.ts         # API client (uses generated types)
│   │   │   └── types.ts          # Re-export from @pipeline/api-types
│   │   ├── components/
│   │   │   ├── TicketCard.svelte
│   │   │   ├── TicketDetail.svelte
│   │   │   ├── StateFilter.svelte
│   │   │   ├── StateBadge.svelte
│   │   │   └── MetricsSummary.svelte
│   │   └── stores/
│   │       └── tickets.ts        # Svelte stores for state
│   ├── routes/
│   │   ├── +layout.svelte
│   │   ├── +page.svelte          # Main dashboard
│   │   └── tickets/
│   │       └── [id]/
│   │           └── +page.svelte  # Ticket detail (optional)
│   ├── app.html
│   └── app.css
├── static/
│   └── favicon.ico
├── package.json
├── svelte.config.js
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## Implementation Phases

### Phase 1: MVP Dashboard (3-4 days)

| Task | Est. | Description                                      |
| ---- | ---- | ------------------------------------------------ |
| 1.1  | 2h   | Initialize SvelteKit project with static adapter |
| 1.2  | 1h   | Configure Tailwind CSS                           |
| 1.3  | 2h   | Create API client with generated types           |
| 1.4  | 3h   | Build ticket list component                      |
| 1.5  | 2h   | Build state filter component                     |
| 1.6  | 2h   | Build ticket detail modal                        |
| 1.7  | 2h   | Add auto-refresh functionality                   |
| 1.8  | 1h   | Add CORS to API Gateway                          |
| 1.9  | 2h   | Firebase Hosting setup and deploy                |
| 1.10 | 1h   | Add to Terraform (optional)                      |

**Deliverable:** Working dashboard at `dashboard.ticket-pipeline.web.app`

### Phase 2: Enhanced UX (2-3 days)

| Task | Est. | Description                           |
| ---- | ---- | ------------------------------------- |
| 2.1  | 3h   | Add search functionality              |
| 2.2  | 2h   | Add date range filtering              |
| 2.3  | 2h   | Add state count summary cards         |
| 2.4  | 2h   | Add loading states and error handling |
| 2.5  | 2h   | Add empty states                      |
| 2.6  | 2h   | Mobile responsive layout              |
| 2.7  | 2h   | Keyboard navigation                   |

### Phase 3: Metrics & Analytics (3-4 days)

| Task | Est. | Description                               |
| ---- | ---- | ----------------------------------------- |
| 3.1  | 4h   | Add `/metrics/summary` API endpoint       |
| 3.2  | 4h   | Add `/tickets/{id}/history` API endpoint  |
| 3.3  | 3h   | Build metrics summary component           |
| 3.4  | 4h   | Add state history timeline in detail view |
| 3.5  | 3h   | Add cycle time visualization              |

### Phase 4: Polish (1-2 days)

| Task | Est. | Description                     |
| ---- | ---- | ------------------------------- |
| 4.1  | 2h   | Dark mode support               |
| 4.2  | 2h   | Toast notifications for updates |
| 4.3  | 2h   | Accessibility audit and fixes   |
| 4.4  | 2h   | Performance optimization        |
| 4.5  | 2h   | Add basic e2e tests             |

---

## Effort Summary

| Phase                | Effort   | Timeline     |
| -------------------- | -------- | ------------ |
| Phase 1: MVP         | ~18h     | 3-4 days     |
| Phase 2: Enhanced UX | ~15h     | 2-3 days     |
| Phase 3: Metrics     | ~18h     | 3-4 days     |
| Phase 4: Polish      | ~10h     | 1-2 days     |
| **Total**            | **~61h** | **~2 weeks** |

---

## Detailed Task Breakdown (Phase 1)

### Task 1.1: Initialize SvelteKit Project

**File:** `apps/dashboard/package.json` (new)

**Commands:**

```bash
cd /home/cbyrne/repos/ticket-to-pr-pipeline/apps
pnpm create svelte@latest dashboard
# Select: Skeleton project, TypeScript, ESLint, Prettier
cd dashboard
pnpm add -D @sveltejs/adapter-static
```

**Modify:** `apps/dashboard/svelte.config.js`

```javascript
import adapter from '@sveltejs/adapter-static'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({
      fallback: 'index.html', // SPA mode
    }),
  },
}
```

**Verify:** `pnpm build` produces `apps/dashboard/build/` with static files

---

### Task 1.2: Configure Tailwind CSS

**Commands:**

```bash
cd apps/dashboard
pnpm add -D tailwindcss postcss autoprefixer
npx tailwindcss init -p
```

**Create:** `apps/dashboard/tailwind.config.js`

```javascript
export default {
  content: ['./src/**/*.{html,js,svelte,ts}'],
  theme: {
    extend: {
      colors: {
        'state-intake': '#3b82f6',
        'state-research': '#8b5cf6',
        'state-planning': '#f59e0b',
        'state-implementing': '#10b981',
        'state-review': '#f97316',
        'state-done': '#22c55e',
        'state-blocked': '#ef4444',
        'state-failed': '#dc2626',
      },
    },
  },
}
```

**Create:** `apps/dashboard/src/app.css`

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

**Verify:** Tailwind classes work in components

---

### Task 1.3: Create API Client

**File:** `apps/dashboard/src/lib/api/client.ts`

```typescript
import type { components, paths } from './types'

type Ticket = components['schemas']['Ticket']
type TicketState = components['schemas']['TicketState']
type TicketListResponse = components['schemas']['TicketListResponse']

const API_BASE = import.meta.env.VITE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app/v1'

export interface ListTicketsParams {
  state?: TicketState
  agent_id?: string
  limit?: number
  offset?: number
}

export async function listTickets(params: ListTicketsParams = {}): Promise<TicketListResponse> {
  const searchParams = new URLSearchParams()
  if (params.state) searchParams.set('state', params.state)
  if (params.agent_id) searchParams.set('agent_id', params.agent_id)
  if (params.limit) searchParams.set('limit', String(params.limit))
  if (params.offset) searchParams.set('offset', String(params.offset))

  const response = await fetch(`${API_BASE}/tickets?${searchParams}`)
  if (!response.ok) {
    throw new Error(`API error: ${response.status}`)
  }
  return response.json()
}

export async function getTicket(id: string): Promise<Ticket> {
  const response = await fetch(`${API_BASE}/tickets/${id}`)
  if (!response.ok) {
    throw new Error(`API error: ${response.status}`)
  }
  return response.json()
}

export async function healthCheck(): Promise<{ status: string }> {
  const response = await fetch(`${API_BASE}/health`)
  return response.json()
}
```

**Verify:** Can import and call from Svelte component

---

### Task 1.4: Build Ticket List Component

**File:** `apps/dashboard/src/lib/components/TicketCard.svelte`

```svelte
<script lang="ts">
  import type { components } from '$lib/api/types';
  import StateBadge from './StateBadge.svelte';

  type Ticket = components['schemas']['Ticket'];
  export let ticket: Ticket;

  function formatRelativeTime(dateString: string): string {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffDays > 0) return `${diffDays}d ago`;
    if (diffHours > 0) return `${diffHours}h ago`;
    if (diffMins > 0) return `${diffMins}m ago`;
    return 'just now';
  }
</script>

<div class="bg-white border rounded-lg p-4 hover:shadow-md transition-shadow cursor-pointer">
  <div class="flex items-center justify-between">
    <div class="flex-1 min-w-0">
      <h3 class="text-sm font-medium text-gray-900 truncate">
        {ticket.title || 'Untitled'}
      </h3>
      <p class="text-xs text-gray-500 mt-1">
        {ticket.source === 'notion' ? '📓' : '🐙'} {ticket.id.slice(0, 8)}
      </p>
    </div>
    <div class="flex items-center gap-3">
      <StateBadge state={ticket.state} />
      <span class="text-xs text-gray-400">{formatRelativeTime(ticket.updated_at)}</span>
    </div>
  </div>
  {#if ticket.pr_url}
    <div class="mt-2">
      <a href={ticket.pr_url} target="_blank" class="text-xs text-blue-600 hover:underline">
        PR: {ticket.pr_url.split('/').pop()}
      </a>
    </div>
  {/if}
</div>
```

---

### Task 1.5: Build State Badge Component

**File:** `apps/dashboard/src/lib/components/StateBadge.svelte`

```svelte
<script lang="ts">
  import type { components } from '$lib/api/types';

  type TicketState = components['schemas']['TicketState'];
  export let state: TicketState;

  const stateConfig: Record<TicketState, { color: string; icon: string }> = {
    INTAKE: { color: 'bg-blue-100 text-blue-800', icon: '📥' },
    RESEARCH: { color: 'bg-purple-100 text-purple-800', icon: '🔍' },
    PLANNING: { color: 'bg-amber-100 text-amber-800', icon: '📋' },
    IMPLEMENTING: { color: 'bg-green-100 text-green-800', icon: '⚙️' },
    QUALITY_GATES: { color: 'bg-teal-100 text-teal-800', icon: '✅' },
    REVIEW: { color: 'bg-orange-100 text-orange-800', icon: '👀' },
    FINAL_QA: { color: 'bg-pink-100 text-pink-800', icon: '🧪' },
    PR_CREATED: { color: 'bg-indigo-100 text-indigo-800', icon: '🔀' },
    MERGED: { color: 'bg-green-100 text-green-800', icon: '✨' },
    DONE: { color: 'bg-green-200 text-green-900', icon: '🎉' },
    BLOCKED: { color: 'bg-red-100 text-red-800', icon: '🚫' },
    FAILED: { color: 'bg-red-200 text-red-900', icon: '❌' },
  };

  $: config = stateConfig[state] || { color: 'bg-gray-100 text-gray-800', icon: '❓' };
</script>

<span class="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium {config.color}">
  <span class="mr-1">{config.icon}</span>
  {state}
</span>
```

---

### Task 1.6: Build Main Dashboard Page

**File:** `apps/dashboard/src/routes/+page.svelte`

```svelte
<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { listTickets } from '$lib/api/client';
  import type { components } from '$lib/api/types';
  import TicketCard from '$lib/components/TicketCard.svelte';
  import StateFilter from '$lib/components/StateFilter.svelte';

  type Ticket = components['schemas']['Ticket'];
  type TicketState = components['schemas']['TicketState'];

  let tickets: Ticket[] = [];
  let total = 0;
  let loading = true;
  let error: string | null = null;
  let selectedState: TicketState | undefined = undefined;
  let autoRefresh = true;
  let lastUpdated: Date | null = null;
  let refreshInterval: ReturnType<typeof setInterval>;

  async function fetchTickets() {
    try {
      const result = await listTickets({ state: selectedState, limit: 100 });
      tickets = result.tickets;
      total = result.total;
      lastUpdated = new Date();
      error = null;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to fetch tickets';
    } finally {
      loading = false;
    }
  }

  function handleStateChange(event: CustomEvent<TicketState | undefined>) {
    selectedState = event.detail;
    fetchTickets();
  }

  onMount(() => {
    fetchTickets();
    refreshInterval = setInterval(() => {
      if (autoRefresh) fetchTickets();
    }, 30000); // 30 second refresh
  });

  onDestroy(() => {
    clearInterval(refreshInterval);
  });
</script>

<svelte:head>
  <title>Pipeline Dashboard</title>
</svelte:head>

<div class="min-h-screen bg-gray-50">
  <header class="bg-white shadow-sm">
    <div class="max-w-7xl mx-auto px-4 py-4 sm:px-6 lg:px-8">
      <div class="flex items-center justify-between">
        <h1 class="text-2xl font-bold text-gray-900">Pipeline Dashboard</h1>
        <div class="flex items-center gap-4">
          <label class="flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" bind:checked={autoRefresh} class="rounded" />
            Auto-refresh
          </label>
          <button
            on:click={fetchTickets}
            class="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700"
          >
            Refresh
          </button>
        </div>
      </div>
    </div>
  </header>

  <main class="max-w-7xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
    <StateFilter on:change={handleStateChange} />

    {#if loading}
      <div class="text-center py-12">
        <div class="animate-spin h-8 w-8 border-4 border-blue-600 border-t-transparent rounded-full mx-auto"></div>
        <p class="mt-4 text-gray-500">Loading tickets...</p>
      </div>
    {:else if error}
      <div class="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
        {error}
      </div>
    {:else if tickets.length === 0}
      <div class="text-center py-12">
        <p class="text-gray-500">No tickets found</p>
      </div>
    {:else}
      <div class="space-y-3 mt-6">
        {#each tickets as ticket (ticket.id)}
          <TicketCard {ticket} />
        {/each}
      </div>
    {/if}

    {#if lastUpdated}
      <p class="text-xs text-gray-400 mt-6 text-center">
        Showing {tickets.length} of {total} tickets • Last updated: {lastUpdated.toLocaleTimeString()}
      </p>
    {/if}
  </main>
</div>
```

---

### Task 1.7: Add CORS to API Gateway

**File:** `apps/api-gateway/src/middleware/cors.ts`

```typescript
import { Hono } from 'hono'
import { cors } from 'hono/cors'

const ALLOWED_ORIGINS = [
  'https://dashboard-ticket-pipeline.web.app',
  'https://dashboard-ticket-pipeline.firebaseapp.com',
  'http://localhost:5173',
  'http://localhost:4173',
]

export function configureCors(app: Hono) {
  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return '*'
        if (ALLOWED_ORIGINS.includes(origin)) return origin
        return null
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    })
  )
}
```

**Verify:** `curl -H "Origin: http://localhost:5173" -I https://api-gateway-xxx.run.app/v1/health` returns CORS headers

---

### Task 1.8: Firebase Hosting Setup

**Commands:**

```bash
cd apps/dashboard
pnpm add -D firebase-tools

# Initialize Firebase (select Hosting)
npx firebase init hosting
# ? Project: ticket-pipeline-486202
# ? Public directory: build
# ? Single-page app: Yes
# ? GitHub deploys: No (for now)
```

**Create:** `apps/dashboard/firebase.json`

```json
{
  "hosting": {
    "public": "build",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [
      {
        "source": "**",
        "destination": "/index.html"
      }
    ]
  }
}
```

**Deploy:**

```bash
pnpm build
npx firebase deploy --only hosting
```

**Verify:** Dashboard loads at Firebase URL

---

## Environment Variables

### Dashboard (`apps/dashboard/.env`)

```bash
VITE_API_URL=https://api-gateway-856475788601.us-central1.run.app/v1
```

### Production (Firebase)

Set via `firebase.json` headers or build-time injection.

---

## Testing Strategy

### Unit Tests (Vitest)

- API client functions
- Utility functions (formatRelativeTime, state mapping)

### Component Tests (Vitest + Testing Library)

- TicketCard renders correctly
- StateBadge shows correct colors
- StateFilter emits events

### E2E Tests (Playwright) - Phase 4

- Dashboard loads and shows tickets
- Filter changes update list
- Auto-refresh works

---

## Monitoring & Observability

- **Firebase Analytics:** Page views, user engagement
- **Error tracking:** Sentry (optional, add in Phase 4)
- **API health:** Dashboard shows API health indicator

---

## Security Considerations

- **No authentication (Phase 1):** Internal tool, protected by network
- **API Key not exposed:** Dashboard uses public endpoints only
- **CORS restricted:** Only dashboard origins allowed
- **Future:** Add Firebase Auth or IAM if needed

---

## Open Questions

1. **Domain:** Use Firebase default domain or custom subdomain?
2. **Authentication:** Need to restrict access beyond network controls?
3. **Real-time updates:** SSE or WebSocket for live updates instead of polling?
4. **Historical data:** How much history to show? Need archival view?

---

## References

- [OpenAPI Spec](../apps/api-gateway/openapi.yaml) — API contract
- [Pipeline Tracker Skill](../skills/pipeline-tracker/SKILL.md) — CLI feature parity reference
- [SvelteKit Static Adapter](https://kit.svelte.dev/docs/adapter-static)
- [Firebase Hosting](https://firebase.google.com/docs/hosting)
