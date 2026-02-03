# Pipeline Dashboard

A Vue 3 web dashboard for visualizing ticket-to-PR pipeline status.

## Tech Stack

- **Vue 3** with Composition API
- **Vite** for build tooling
- **TypeScript** for type safety
- **Tailwind CSS** with shadcn-vue style components
- **Radix Vue** for accessible primitives
- **Lucide Vue** for icons

## Development

```bash
# From monorepo root
pnpm dev:dashboard

# Or from this directory
pnpm dev
```

The dev server runs at http://localhost:5173

## Build

```bash
pnpm build
```

Output goes to `dist/` directory.

## Deploy to Firebase

```bash
# Build first
pnpm build

# Deploy (requires firebase-tools)
npx firebase deploy --only hosting
```

## Environment Variables

| Variable       | Description          | Default                                                   |
| -------------- | -------------------- | --------------------------------------------------------- |
| `VITE_API_URL` | API Gateway base URL | `https://api-gateway-856475788601.us-central1.run.app/v1` |

## Component Structure

```
src/
├── components/
│   ├── ui/           # Base UI components (shadcn-vue style)
│   │   ├── Badge.vue
│   │   ├── Button.vue
│   │   ├── Card.vue
│   │   ├── Dialog.vue
│   │   ├── Select.vue
│   │   └── Switch.vue
│   ├── StateBadge.vue      # Ticket state indicator
│   ├── StateFilter.vue     # State dropdown filter
│   ├── StateSummary.vue    # State count cards
│   ├── TicketCard.vue      # Ticket list item
│   └── TicketDetail.vue    # Ticket detail modal
├── lib/
│   ├── api/
│   │   ├── client.ts       # API client functions
│   │   └── types.ts        # TypeScript types
│   └── utils.ts            # Utility functions
├── views/
│   └── DashboardView.vue   # Main dashboard page
├── App.vue
├── main.ts
└── router.ts
```

## Features

- Real-time ticket list with 30-second auto-refresh
- Filter by ticket state
- State summary cards with counts
- Click ticket to view details
- Direct links to Notion/GitHub/PR
- API health indicator
