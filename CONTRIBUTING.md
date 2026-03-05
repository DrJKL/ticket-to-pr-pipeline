# Contributing

Thanks for your interest in contributing to the Ticket-to-PR Pipeline.

## Development Setup

### Prerequisites

- Node.js 20+
- pnpm 9+
- Docker & Docker Compose
- dbmate (for migrations): `brew install dbmate`
- shellcheck (for shell linting): `brew install shellcheck` or `sudo apt install shellcheck`
- terraform (for infrastructure): [Install Terraform](https://developer.hashicorp.com/terraform/downloads)

### Getting Started

```bash
# Install dependencies (also sets up pre-commit hooks via husky)
pnpm install

# Start local infrastructure
pnpm run dev:infra

# Copy and configure environment
cp docker/.env.example .env
# Edit .env with your API keys

# Run database migrations
pnpm run dev:migrate

# Start services in development mode
pnpm nx serve api-gateway
```

## Development Workflow with Nx

This is an Nx monorepo with apps in `apps/` and shared packages in `packages/`.

### Common Commands

```bash
# Build all projects
pnpm run build

# Run all tests
pnpm run test

# Lint all projects
pnpm run lint

# Type check all projects
pnpm run typecheck

# Format code
pnpm run format

# Run all quality checks (format, lint, typecheck)
pnpm run check:all

# View dependency graph
pnpm run graph
```

### Linting Commands

| Command                   | Description                        |
| ------------------------- | ---------------------------------- |
| `pnpm lint`               | Run ESLint on TypeScript/Vue files |
| `pnpm lint:fix`           | Run ESLint with auto-fix           |
| `pnpm lint:css`           | Run Stylelint on CSS files         |
| `pnpm lint:css:fix`       | Run Stylelint with auto-fix        |
| `pnpm lint:shell`         | Run shellcheck on shell scripts    |
| `pnpm lint:json`          | Validate JSON files                |
| `pnpm lint:sql`           | Check SQL file formatting          |
| `pnpm lint:sql:fix`       | Auto-format SQL files              |
| `pnpm lint:terraform`     | Check Terraform formatting         |
| `pnpm lint:terraform:fix` | Auto-format Terraform files        |
| `pnpm format`             | Format all files with Prettier     |
| `pnpm format:check`       | Check formatting without writing   |
| `pnpm check:all`          | Run all checks (CI equivalent)     |

### Working with Specific Projects

```bash
# Build a single app
pnpm nx build api-gateway

# Run tests for a package
pnpm nx test db

# Serve an app in dev mode
pnpm nx serve notion-sync

# Start the orchestrator (shadow mode by default)
pnpm nx serve orchestrator

# Run affected commands (only changed projects)
pnpm nx affected -t test
pnpm nx affected -t build
```

## Running Tests

### Unit Tests

```bash
# Run all unit tests
pnpm run test

# Run tests for a specific project
pnpm nx test api-gateway

# Run tests in watch mode
pnpm nx test api-gateway --watch

# Run with coverage
pnpm nx test api-gateway --coverage
```

### Integration Tests

Integration tests require running infrastructure:

```bash
# Start test infrastructure
docker-compose -f docker/docker-compose.test.yml up -d

# Run integration tests
TEST_DATABASE_URL="postgres://pipeline:devpassword@localhost:5433/pipeline_test" \
  pnpm nx test:integration api-gateway
```

### Orchestrator Tests

The orchestrator has 4 test tiers with separate vitest configs:

```bash
# Unit tests (no infrastructure required)
pnpm nx test orchestrator

# Integration tests (requires postgres-test + redis-test)
docker compose -f docker/docker-compose.test.yml up -d
pnpm nx test:integration orchestrator

# End-to-end tests (requires full infrastructure + API credentials)
pnpm nx test:e2e orchestrator

# Shadow mode tests (validates orchestrator decisions without executing)
pnpm nx test:shadow orchestrator
```

> **Note:** Orchestrator integration tests require the `redis-test` service running on port 6380 (defined in `docker/docker-compose.test.yml`).

#### Shared Test Utilities

Use the mock factories in `packages/shared/src/orchestrator-test-utils.ts` for orchestrator tests:

```typescript
import {
  createMockEvent,
  createMockPipelineRun,
  createMockCheckpoint,
  createMockWorker,
} from '@pipeline/shared/orchestrator-test-utils'

// Creates a fully-typed mock with sensible defaults
const event = createMockEvent({ type: 'NEW_TASK' })
const run = createMockPipelineRun({ state: 'PLANNING' })
```

17 mock factories are available for all orchestrator entity types.

## Adding New Workers

1. **Create the app directory**:

```bash
mkdir -p apps/my-worker/src
```

2. **Add project configuration** (`apps/my-worker/project.json`):

```json
{
  "name": "my-worker",
  "projectType": "application",
  "sourceRoot": "apps/my-worker/src",
  "targets": {
    "build": {
      "executor": "@nx/js:tsc",
      "options": {
        "outputPath": "dist/apps/my-worker",
        "main": "apps/my-worker/src/main.ts",
        "tsConfig": "apps/my-worker/tsconfig.app.json"
      }
    },
    "serve": {
      "executor": "@nx/js:node",
      "options": {
        "buildTarget": "my-worker:build"
      }
    },
    "test": {
      "executor": "@nx/vite:test"
    }
  }
}
```

3. **Add TypeScript config** (`apps/my-worker/tsconfig.json`):

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext"
  },
  "include": ["src/**/*.ts"]
}
```

4. **Create main entry point** (`apps/my-worker/src/main.ts`):

```typescript
import { createHealthServer } from '@pipeline/shared'

const server = createHealthServer()

server.listen(process.env.PORT || 8080, () => {
  console.log('my-worker started')
})
```

5. **Add Dockerfile** (`apps/my-worker/Dockerfile`):

```dockerfile
FROM node:20-slim AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm && pnpm install --frozen-lockfile
COPY . .
RUN pnpm nx build my-worker

FROM node:20-slim
WORKDIR /app
COPY --from=builder /app/dist/apps/my-worker ./
CMD ["node", "main.js"]
```

6. **Add Terraform resources** (in `terraform/`):

```hcl
# Add to main.tf or create my-worker.tf
resource "google_cloud_run_service" "my_worker" {
  name     = "my-worker-${var.environment}"
  location = var.region

  template {
    spec {
      containers {
        image = "gcr.io/${var.project_id}/my-worker:latest"
      }
    }
  }
}
```

## Terraform Changes

### Making Infrastructure Changes

1. **Edit Terraform files** in `terraform/`

2. **Plan changes**:

```bash
cd terraform
terraform plan -var-file=environments/prod.tfvars
```

3. **Apply changes** (after review):

```bash
terraform apply -var-file=environments/prod.tfvars
```

### Adding New Secrets

1. Add the secret resource in `terraform/secrets.tf`:

```hcl
resource "google_secret_manager_secret" "new_secret" {
  secret_id = "new-secret"
  replication {
    automatic = true
  }
}
```

2. Reference in Cloud Run service configuration:

```hcl
containers {
  env {
    name = "NEW_SECRET"
    value_from {
      secret_key_ref {
        name = google_secret_manager_secret.new_secret.secret_id
        key  = "latest"
      }
    }
  }
}
```

3. Apply changes and populate secret value:

```bash
echo -n "secret-value" | gcloud secrets versions add new-secret --data-file=-
```

## Adding New Skills

1. Create a new directory under `skills/` with a `SKILL.md` file
2. Follow the skill structure from the [Amp Skills documentation](https://ampcode.com/skills)
3. Add the skill to the loading order table in README.md if it's part of the main pipeline
4. Run `./setup.sh` to install the new skill

### Skill Structure

```
skills/my-skill/
├── SKILL.md           # Required: Main skill file with frontmatter
├── scripts/           # Optional: Helper scripts
└── reference/         # Optional: Additional documentation
```

## Code Style

- Use TypeScript for all code (ESM modules with `.ts` extension)
- Follow existing patterns in the codebase
- Pre-commit hooks will automatically run linters and formatters
- Keep SKILL.md files under 500 lines
- Include clear trigger phrases in skill descriptions
- Orchestrator modules use Hono for HTTP and Zod for validation (not Express/OpenAPI)
- Use mock factories from `@pipeline/shared/orchestrator-test-utils` for orchestrator tests

### Pre-commit Hooks

This project uses [Husky](https://typicode.github.io/husky/) and [lint-staged](https://github.com/lint-staged/lint-staged) to run quality checks before each commit:

- **TypeScript/Vue files**: ESLint + Prettier
- **CSS files**: Stylelint + Prettier
- **JSON/Markdown/YAML**: Prettier
- **Shell scripts**: shellcheck
- **SQL files**: sql-formatter check
- **Terraform files**: terraform fmt check

Pre-commit hooks are automatically installed when you run `pnpm install`.

If you need to bypass hooks temporarily (not recommended):

```bash
git commit --no-verify -m "your message"
```

## CI Requirements

All PRs must pass the following CI checks:

1. **Lint & Format** - ESLint, Prettier, Stylelint, JSON validation
2. **Shellcheck** - Shell script validation
3. **Terraform** - Format check and validation
4. **Typecheck** - TypeScript type checking
5. **Unit Tests** - All unit tests pass
6. **Integration Tests** - All integration tests pass
7. **Orchestrator Tests** - Unit, integration, e2e, and shadow mode tests pass

Run `pnpm check:all` locally to verify before pushing.

## Pull Requests

- Create feature branches from `main`
- Use conventional commit messages (`feat:`, `fix:`, `docs:`, etc.)
- Ensure all tests pass: `pnpm run test`
- Ensure linting passes: `pnpm run lint`
- Ensure types check: `pnpm run typecheck`
- Run `pnpm check:all` to verify all CI checks pass locally
- Link to any relevant tickets in PR description
- Request review from codeowners
