# Development Guide

Guide for setting up local development, running tests, adding new workers, and debugging.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Local Development Setup](#local-development-setup)
- [Running Tests](#running-tests)
- [Adding New Workers](#adding-new-workers)
- [Debugging Tips](#debugging-tips)
- [Code Style & Conventions](#code-style--conventions)

---

## Prerequisites

| Tool           | Version | Installation                                                                                  |
| -------------- | ------- | --------------------------------------------------------------------------------------------- |
| Node.js        | 20+     | [nodejs.org](https://nodejs.org) or `nvm install 20`                                          |
| pnpm           | 9+      | `npm install -g pnpm@9`                                                                       |
| Docker         | 24+     | [docker.com](https://www.docker.com/get-started)                                              |
| Docker Compose | 2.20+   | Included with Docker Desktop                                                                  |
| gcloud CLI     | Latest  | [cloud.google.com/sdk](https://cloud.google.com/sdk/docs/install) (for production deployment) |
| dbmate         | Latest  | `brew install dbmate` or [github.com/amacneil/dbmate](https://github.com/amacneil/dbmate)     |

---

## Local Development Setup

### 1. Clone and Install Dependencies

```bash
git clone https://github.com/your-org/ticket-to-pr-pipeline.git
cd ticket-to-pr-pipeline
pnpm install
```

### 2. Start Infrastructure

Start PostgreSQL, Redis, and Pub/Sub emulator:

```bash
pnpm run dev:infra
# or directly:
docker compose -f docker/docker-compose.yml up -d
```

Verify containers are running:

```bash
docker ps
# Should show: pipeline-postgres, pipeline-redis, pipeline-pubsub
```

### 3. Configure Environment

```bash
cp docker/.env.example .env
```

Edit `.env` with your local settings:

```bash
DATABASE_URL=postgres://pipeline:devpassword@localhost:5432/pipeline
REDIS_URL=redis://localhost:6379
PUBSUB_EMULATOR_HOST=localhost:8085
PIPELINE_API_KEY=dev-api-key-12345
VM_ID=local-dev

# For integration tests with real APIs (optional)
NOTION_API_KEY=secret_xxx
GITHUB_TOKEN=ghp_xxx
```

### 4. Run Database Migrations

```bash
pnpm run dev:migrate
# or directly:
DATABASE_URL=postgres://pipeline:devpassword@localhost:5432/pipeline dbmate up
```

Check migration status:

```bash
DATABASE_URL=postgres://pipeline:devpassword@localhost:5432/pipeline dbmate status
```

### 5. Start Services

```bash
# Start API Gateway (main terminal)
pnpm nx serve api-gateway

# Start workers (separate terminals)
pnpm nx serve notion-sync
pnpm nx serve pr-checker
pnpm nx serve retry-worker

# Start orchestrator (shadow mode by default)
pnpm nx serve orchestrator
```

Or run all services together:

```bash
pnpm run dev
```

### 6. Verify Setup

```bash
# Check API health
curl http://localhost:8080/health/ready

# Create a test ticket
curl -X POST http://localhost:8080/v1/tickets \
  -H "Authorization: Bearer dev-api-key-12345" \
  -H "Content-Type: application/json" \
  -d '{"notionPageId": "test-123", "title": "Test ticket"}'

# Check orchestrator health (if running)
curl http://localhost:8081/health
```

---

## Running Tests

### Unit Tests

```bash
# Run all unit tests
pnpm test

# Run tests for a specific package
pnpm nx test api-gateway
pnpm nx test db
pnpm nx test shared
pnpm nx test orchestrator

# Watch mode
pnpm nx test api-gateway --watch
```

### Integration Tests

Integration tests require a running database:

```bash
# Start test infrastructure
docker compose -f docker/docker-compose.test.yml up -d

# Run integration tests
TEST_DATABASE_URL=postgres://pipeline:testpassword@localhost:5433/pipeline_test \
  pnpm run test:integration

# Clean up
docker compose -f docker/docker-compose.test.yml down -v
```

### End-to-End Tests

E2E tests require real API credentials:

```bash
# Set test credentials
export TEST_NOTION_PAGE_ID="your-test-page-id"
export NOTION_API_KEY="secret_xxx"
export GITHUB_TOKEN="ghp_xxx"

# Run E2E tests
pnpm run test:e2e
```

### Orchestrator Tests

The orchestrator has 4 separate vitest configurations:

```bash
# Unit tests (pure logic, no infrastructure)
pnpm nx test orchestrator

# Integration tests (requires postgres-test + redis-test)
docker compose -f docker/docker-compose.test.yml up -d
pnpm nx test:integration orchestrator

# End-to-end tests (requires full infrastructure + API credentials)
pnpm nx test:e2e orchestrator

# Shadow mode tests (validates decisions without executing)
pnpm nx test:shadow orchestrator
```

> **Important:** Integration and e2e tests require the `redis-test` container on port 6380 (from `docker/docker-compose.test.yml`).

### Test Coverage

```bash
pnpm test -- --coverage
```

---

## Adding New Workers

### 1. Create Worker Directory

```bash
mkdir -p apps/my-worker/src
```

### 2. Create Worker Entry Point

Create `apps/my-worker/src/index.ts`:

```typescript
import { createLogger } from '@pipeline/logger'
import { createHealthServer } from '@pipeline/shared/health'
import { TicketRepository } from '@pipeline/db'

const logger = createLogger({ service: 'my-worker' })

async function main() {
  const repo = new TicketRepository({
    databaseUrl: process.env.DATABASE_URL!,
    agentId: process.env.VM_ID || 'my-worker',
  })

  // Start health server
  const healthServer = createHealthServer({
    port: parseInt(process.env.PORT || '8080'),
    checks: {
      database: () => repo.healthCheck(),
    },
  })

  await healthServer.start()
  logger.info('Worker started')

  // Your worker logic here
}

main().catch((err) => {
  logger.error({ err }, 'Worker failed to start')
  process.exit(1)
})
```

### 3. Add Package Configuration

Create `apps/my-worker/package.json`:

```json
{
  "name": "@pipeline/my-worker",
  "version": "0.0.1",
  "private": true,
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "dev": "tsx watch src/index.ts",
    "start": "node dist/index.js",
    "test": "vitest run"
  },
  "dependencies": {
    "@pipeline/db": "workspace:*",
    "@pipeline/logger": "workspace:*",
    "@pipeline/shared": "workspace:*"
  },
  "devDependencies": {
    "tsx": "^4.7.0",
    "typescript": "^5.3.0",
    "vitest": "^1.2.0"
  }
}
```

### 4. Create Dockerfile

Create `apps/my-worker/Dockerfile`:

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
COPY apps/my-worker/package.json apps/my-worker/
COPY packages/ packages/
RUN npm install -g pnpm && pnpm install --frozen-lockfile
COPY apps/my-worker/ apps/my-worker/
RUN pnpm --filter @pipeline/my-worker build

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/apps/my-worker/dist ./dist
COPY --from=builder /app/apps/my-worker/package.json ./
COPY --from=builder /app/node_modules ./node_modules
ENV NODE_ENV=production
CMD ["node", "dist/index.js"]
```

### 5. Add Terraform Configuration

Add to `terraform/cloud-run.tf`:

```hcl
resource "google_cloud_run_v2_service" "my_worker" {
  name     = "my-worker"
  location = var.region

  template {
    service_account = google_service_account.my_worker.email

    scaling {
      min_instance_count = 0
      max_instance_count = 5
    }

    containers {
      image = "${local.artifact_registry}/my-worker:latest"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.database_url.secret_id
            version = "latest"
          }
        }
      }
    }
  }
}
```

### 6. Add to Nx Workspace

Update `nx.json` or create `apps/my-worker/project.json`:

```json
{
  "name": "my-worker",
  "targets": {
    "build": {
      "executor": "@nx/js:tsc",
      "options": {
        "outputPath": "apps/my-worker/dist",
        "tsConfig": "apps/my-worker/tsconfig.json",
        "main": "apps/my-worker/src/index.ts"
      }
    },
    "serve": {
      "executor": "@nx/js:node",
      "options": {
        "buildTarget": "my-worker:build"
      }
    }
  }
}
```

---

## Debugging Tips

### View Logs in Development

```bash
# API Gateway logs
pnpm nx serve api-gateway 2>&1 | jq

# All service logs with filtering
docker compose logs -f | grep -E "(ERROR|WARN)"
```

### Connect to Local Database

```bash
# Using psql
psql postgres://pipeline:devpassword@localhost:5432/pipeline

# Common queries
SELECT * FROM tickets ORDER BY created_at DESC LIMIT 10;
SELECT * FROM state_history WHERE ticket_id = 'xxx' ORDER BY created_at;
SELECT * FROM sync_log WHERE status = 'error' LIMIT 10;
```

### Inspect Redis

```bash
redis-cli -h localhost

# Check rate limit state
GET notion:rate_limit:tokens
TTL notion:backoff

# List all keys
KEYS *
```

### Debug Pub/Sub Emulator

```bash
# Check topics
curl http://localhost:8085/v1/projects/test-project/topics

# Pull messages from subscription
gcloud pubsub subscriptions pull test-subscription --auto-ack \
  --project=test-project
```

### Enable Debug Logging

```bash
# Set log level to debug
LOG_LEVEL=debug pnpm nx serve api-gateway
```

### Attach Debugger (VS Code)

Add to `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "launch",
      "name": "Debug API Gateway",
      "runtimeExecutable": "pnpm",
      "runtimeArgs": ["nx", "serve", "api-gateway"],
      "console": "integratedTerminal",
      "env": {
        "DATABASE_URL": "postgres://pipeline:devpassword@localhost:5432/pipeline",
        "LOG_LEVEL": "debug"
      }
    }
  ]
}
```

### Trace a Request

1. **Get request ID from logs**:

   ```bash
   grep "requestId" logs.txt | head -1
   ```

2. **Follow the request through services**:
   ```bash
   grep "abc123" api-gateway.log notion-sync.log pr-checker.log
   ```

### Common Issues

| Issue                      | Cause                  | Solution                                                            |
| -------------------------- | ---------------------- | ------------------------------------------------------------------- |
| `ECONNREFUSED` to database | Postgres not running   | `docker compose up -d postgres`                                     |
| `ECONNREFUSED` to Redis    | Redis not running      | `docker compose up -d redis`                                        |
| Migration fails            | Wrong DATABASE_URL     | Check connection string in `.env`                                   |
| 401 Unauthorized           | Wrong API key          | Check `PIPELINE_API_KEY` matches header                             |
| Pub/Sub timeout            | Emulator not running   | `docker compose up -d pubsub-emulator`                              |
| Orchestrator Redis error   | redis-test not running | `docker compose -f docker/docker-compose.test.yml up -d redis-test` |

---

## Code Style & Conventions

### TypeScript

- Strict mode enabled (`strict: true`)
- Use explicit return types for exported functions
- Prefer `interface` over `type` for object shapes
- Use `@pipeline/*` package imports

### Logging

Always use structured logging:

```typescript
// Good
logger.info({ ticketId, action: 'created' }, 'Ticket created')

// Bad
logger.info(`Ticket ${ticketId} created`)
```

### Error Handling

Wrap external API calls with error context:

```typescript
try {
  await notionClient.updatePage(pageId, properties)
} catch (err) {
  logger.error({ err, pageId }, 'Failed to update Notion page')
  throw new SyncError('NOTION_UPDATE_FAILED', { pageId, cause: err })
}
```

### Testing

- Unit tests: `*.test.ts` in `__tests__/` directories or colocated
- Integration tests: `*.integration.test.ts`
- Use `vitest` for all tests (orchestrator has 4 separate vitest configs)
- Mock external APIs in unit tests
- Orchestrator tests use mock factories from `@pipeline/shared/orchestrator-test-utils`

### Git Commits

Follow conventional commits:

```
feat: add retry logic to notion-sync
fix: handle rate limit errors gracefully
docs: update runbook with scaling guidance
chore: upgrade dependencies
```
