# Dashboard UI

## Overview

A web interface for visualizing pipeline status, replacing CLI-based status checks. Styled after Vercel's "New York" template aesthetic — clean, minimal, monospace accents.

## User Stories

1. **As a team lead**, I want to see all active tickets at a glance
2. **As an operator**, I want to identify stuck tickets quickly
3. **As a developer**, I want to check my ticket's status without CLI

## Tech Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Framework | Vue 3 + Vite | Familiar, fast builds, excellent DX |
| Components | Reka UI (headless) | Accessible primitives, no styling opinions |
| Styling | shadcn-vue + Tailwind | Vercel NY aesthetic, copy-paste components |
| Deployment | Firebase Hosting | Free tier, CDN, simple deploy |
| Data | Pipeline API | Existing endpoints at api-gateway |

### Why Vue over alternatives?

| Option | Pros | Cons |
|--------|------|------|
| **Vue 3** ✓ | Familiar, Composition API, great ecosystem | - |
| React | Large ecosystem | More boilerplate, hooks complexity |
| Svelte | Minimal bundle | Less familiar, smaller ecosystem |
| Plain JS | No build step | Manual state management, no components |

## Design Aesthetic

**Vercel "New York" style:**
- Clean white/dark backgrounds
- Monospace font for data (Geist Mono)
- Sans-serif for UI (Geist Sans)
- Minimal color — gray scale with accent color for status
- Subtle borders, no heavy shadows
- Data-dense tables with proper spacing

## API Requirements

### Existing Endpoints (Sufficient for Phase 1)

| Endpoint | Purpose |
|----------|---------|
| `GET /v1/tickets` | List all tickets with filters |
| `GET /v1/tickets/:id` | Get ticket details |
| `GET /v1/tickets/:id/history` | State transition history |

### New Endpoints Needed (Phase 2+)

| Endpoint | Purpose |
|----------|---------|
| `GET /v1/metrics/summary` | Aggregated metrics for dashboard |
| `GET /v1/metrics/history` | Historical metrics for charts |

## Key Features

### Phase 1: Core Dashboard

- Ticket list view with state badges
- Filter by state, agent, date
- Ticket detail modal
- Auto-refresh (polling)

### Phase 2: Metrics

- Summary cards (total, in-progress, done today)
- State distribution chart
- Average cycle time

### Phase 3: Actions

- Transition state from UI
- Queue sync action
- Archive ticket

## Mockups

### Ticket List View

```
┌─────────────────────────────────────────────────────────────────────┐
│  Pipeline Dashboard                                    [Refresh] ⟳  │
├─────────────────────────────────────────────────────────────────────┤
│  ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐                               │
│  │  12  │ │   4  │ │   2  │ │   6  │                               │
│  │Total │ │Active│ │Review│ │ Done │                               │
│  └──────┘ └──────┘ └──────┘ └──────┘                               │
├─────────────────────────────────────────────────────────────────────┤
│  Filter: [All States ▾] [All Agents ▾]  Search: [____________]     │
├─────────────────────────────────────────────────────────────────────┤
│  TITLE                      STATE           UPDATED      PR        │
│  ─────────────────────────────────────────────────────────────────  │
│  Fix button alignment       ● RESEARCH      2h ago       —         │
│  Add dark mode support      ● IMPLEMENTATION 30m ago     —         │
│  Refactor auth module       ● PR_CREATED    1d ago       #234      │
│  Update dependencies        ● DONE          3d ago       #231      │
└─────────────────────────────────────────────────────────────────────┘
```

### Ticket Detail Modal

```
┌─────────────────────────────────────────────────────────────────────┐
│  Fix button alignment                                         [×]  │
├─────────────────────────────────────────────────────────────────────┤
│  State: ● RESEARCH                                                 │
│  Agent: desktop-01                                                 │
│  Created: 2026-02-03 10:30                                         │
│  Updated: 2026-02-03 14:22                                         │
│                                                                     │
│  Source: https://notion.so/...                                     │
│  PR: —                                                              │
│                                                                     │
│  ── State History ──────────────────────────────────────────────── │
│  INTAKE → RESEARCH    2h ago    ticket-intake                      │
│  (created)            3h ago    ticket-intake                      │
└─────────────────────────────────────────────────────────────────────┘
```

## Project Structure

```
apps/dashboard/
├── index.html
├── vite.config.ts
├── package.json
├── src/
│   ├── main.ts
│   ├── App.vue
│   ├── api/
│   │   └── client.ts           # API wrapper
│   ├── components/
│   │   ├── ui/                  # shadcn-vue components
│   │   │   ├── button/
│   │   │   ├── table/
│   │   │   ├── badge/
│   │   │   └── dialog/
│   │   ├── TicketList.vue
│   │   ├── TicketRow.vue
│   │   ├── TicketDetail.vue
│   │   ├── StateBadge.vue
│   │   └── SummaryCards.vue
│   ├── composables/
│   │   ├── useTickets.ts
│   │   └── usePolling.ts
│   ├── lib/
│   │   └── utils.ts             # cn() helper
│   └── styles/
│       └── globals.css          # Tailwind + custom
├── firebase.json
└── .firebaserc
```

## Implementation Phases

### Phase 1: Core Dashboard (~16h)

#### 1.1 Project Setup (2h)

```bash
cd apps
pnpm create vite dashboard --template vue-ts
cd dashboard
pnpm add -D tailwindcss postcss autoprefixer
pnpm add @vueuse/core reka-ui class-variance-authority clsx tailwind-merge
npx tailwindcss init -p
```

**tailwind.config.js:**
```javascript
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{vue,js,ts}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Geist', 'sans-serif'],
        mono: ['Geist Mono', 'monospace'],
      },
    },
  },
}
```

#### 1.2 API Client (2h)

**src/api/client.ts:**
```typescript
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000'

export interface Ticket {
  id: string
  title: string
  state: string
  agent_id: string | null
  pr_url: string | null
  created_at: string
  updated_at: string
}

export async function listTickets(params?: {
  state?: string
  agent_id?: string
}): Promise<{ tickets: Ticket[]; total: number }> {
  const url = new URL(`${API_URL}/v1/tickets`)
  if (params?.state) url.searchParams.set('state', params.state)
  if (params?.agent_id) url.searchParams.set('agent_id', params.agent_id)
  
  const res = await fetch(url)
  if (!res.ok) throw new Error(`API error: ${res.status}`)
  return res.json()
}

export async function getTicket(id: string): Promise<Ticket> {
  const res = await fetch(`${API_URL}/v1/tickets/${id}`)
  if (!res.ok) throw new Error(`API error: ${res.status}`)
  return res.json()
}
```

#### 1.3 Components (8h)

**src/components/StateBadge.vue:**
```vue
<script setup lang="ts">
import { computed } from 'vue'
import { Badge } from '@/components/ui/badge'

const props = defineProps<{ state: string }>()

const variant = computed(() => {
  switch (props.state) {
    case 'DONE': return 'success'
    case 'PR_CREATED': return 'warning'
    case 'BLOCKED': case 'FAILED': return 'destructive'
    default: return 'default'
  }
})
</script>

<template>
  <Badge :variant="variant" class="font-mono text-xs">
    {{ state }}
  </Badge>
</template>
```

**src/components/TicketList.vue:**
```vue
<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useIntervalFn } from '@vueuse/core'
import { listTickets, type Ticket } from '@/api/client'
import TicketRow from './TicketRow.vue'
import { Table, TableHeader, TableBody, TableRow, TableHead } from '@/components/ui/table'

const tickets = ref<Ticket[]>([])
const loading = ref(true)

async function refresh() {
  const { tickets: data } = await listTickets()
  tickets.value = data
  loading.value = false
}

onMounted(refresh)
useIntervalFn(refresh, 30000) // Auto-refresh every 30s
</script>

<template>
  <Table>
    <TableHeader>
      <TableRow>
        <TableHead>Title</TableHead>
        <TableHead>State</TableHead>
        <TableHead>Updated</TableHead>
        <TableHead>PR</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <TicketRow v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" />
    </TableBody>
  </Table>
</template>
```

#### 1.4 Deployment Setup (2h)

```bash
pnpm add -D firebase-tools

# firebase.json
{
  "hosting": {
    "public": "dist",
    "ignore": ["firebase.json", "**/.*"],
    "rewrites": [{ "source": "**", "destination": "/index.html" }]
  }
}
```

**Deploy script in package.json:**
```json
{
  "scripts": {
    "deploy": "vite build && firebase deploy --only hosting"
  }
}
```

#### 1.5 Nx Integration (2h)

Add to `apps/dashboard/project.json`:
```json
{
  "name": "dashboard",
  "targets": {
    "build": { "command": "vite build", "cwd": "apps/dashboard" },
    "dev": { "command": "vite", "cwd": "apps/dashboard" },
    "deploy": { "command": "pnpm deploy", "cwd": "apps/dashboard" }
  }
}
```

### Phase 2: Metrics & Charts (~8h)

- Add summary cards component
- Create `/v1/metrics/summary` endpoint in api-gateway
- Add simple bar chart for state distribution
- Historical trend line (requires metrics persistence)

### Phase 3: Actions (~8h)

- Add state transition buttons
- Add "Queue Sync" action
- Add confirmation dialogs
- Error handling and toast notifications

### Phase 4: Polish (~4h)

- Dark mode toggle
- Mobile responsive layout
- Loading skeletons
- Error boundaries

## Effort Estimate

| Phase | Hours | Dependencies |
|-------|-------|--------------|
| Phase 1: Core | 16h | None |
| Phase 2: Metrics | 8h | Metrics API endpoint |
| Phase 3: Actions | 8h | None |
| Phase 4: Polish | 4h | None |
| **Total** | **36h** | |

## Deployment

### Firebase Hosting Setup

```bash
# One-time setup
firebase login
firebase init hosting  # Select ticket-pipeline-486202 project

# Deploy
pnpm --filter dashboard build
firebase deploy --only hosting
```

### Environment Variables

```bash
# .env.production
VITE_API_URL=https://api-gateway-856475788601.us-central1.run.app
```

## Related Documents

- [API Gateway OpenAPI Spec](../../apps/api-gateway/openapi.yaml)
- [Metrics Persistence Plan](./metrics-persistence.md)
