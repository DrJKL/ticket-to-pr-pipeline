# Ticket-to-PR Pipeline

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Skills](https://img.shields.io/badge/skills-17-green.svg)](#skill-loading-order)
[![Amp](https://img.shields.io/badge/Amp-compatible-purple.svg)](https://ampcode.com)

A distributed, AI-powered pipeline that transforms tickets into production-ready pull requests. Agent skills interact with a central API to track state, while background workers handle Notion synchronization and PR monitoring.

**Supports both Notion tickets and GitHub Issues** as input sources.

---

## Quick Links

| Resource                     | URL                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Dashboard**                | <https://ticket-pipeline-dashboard.web.app>                                                                      |
| **API Gateway (Production)** | <https://api-gateway-856475788601.us-central1.run.app>                                                           |
| **GCP Console**              | [Cloud Run Services](https://console.cloud.google.com/run?project=ticket-pipeline-486202)                        |
| **Cloud SQL**                | [pipeline-db-dev](https://console.cloud.google.com/sql/instances/pipeline-db-dev?project=ticket-pipeline-486202) |
| **Cloud Logging**            | [Logs Explorer](https://console.cloud.google.com/logs/query?project=ticket-pipeline-486202)                      |
| **Pub/Sub Topics**           | [Topics](https://console.cloud.google.com/cloudpubsub/topic/list?project=ticket-pipeline-486202)                 |
| **Secret Manager**           | [Secrets](https://console.cloud.google.com/security/secret-manager?project=ticket-pipeline-486202)               |

### Client SDK

```bash
# Install the pipeline client
pnpm add @pipeline/client
```

See [packages/pipeline-client/README.md](packages/pipeline-client/README.md) for full API reference.

### API Endpoints

| Method | Endpoint                    | Description                              |
| ------ | --------------------------- | ---------------------------------------- |
| `GET`  | `/tickets`                  | List all tickets (with optional filters) |
| `GET`  | `/tickets/:id`              | Get ticket by ID                         |
| `GET`  | `/tickets/notion/:notionId` | Find ticket by Notion page ID            |
| `POST` | `/tickets`                  | Create a new ticket                      |
| `POST` | `/tickets/:id/transition`   | Transition ticket state                  |
| `POST` | `/tickets/:id/pr`           | Set PR URL on ticket                     |
| `POST` | `/sync/queue`               | Queue a sync request (Notion/GitHub)     |

---

## Architecture

```mermaid
flowchart TB
    subgraph Agents["Agent VMs"]
        A1[Amp Agent VM 1]
        A2[Amp Agent VM 2]
        AN[Amp Agent VM N]
    end

    subgraph Skills["Pipeline Skills"]
        S1[ticket-intake]
        S2[research-orchestrator]
        S3[plan-generator]
        S4[pr-creator]
        S5[pipeline-tracker]
    end

    subgraph GCP["Google Cloud Platform"]
        subgraph API["API Layer"]
            GW[API Gateway<br/>Cloud Run]
        end

        subgraph Data["Data Layer"]
            DB[(Cloud SQL<br/>PostgreSQL)]
            Redis[(Redis<br/>Memorystore)]
        end

        subgraph PubSub["Message Layer"]
            PS1[pr-check-requests]
            PS2[notion-sync-requests]
            DLQ[dead-letter-queue]
        end

        subgraph Workers["Worker Layer"]
            W1[pr-checker<br/>Cloud Run]
            W2[notion-sync<br/>Cloud Run]
            W3[retry-worker<br/>Cloud Run]
        end
    end

    subgraph UI["Dashboard"]
        Dashboard[Vue 3 Dashboard<br/>Firebase Hosting]
    end

    subgraph External["External APIs"]
        Notion[Notion API]
        GitHub[GitHub API]
    end

    A1 & A2 & AN --> S1 & S2 & S3 & S4 & S5
    S1 & S2 & S3 & S4 & S5 -->|state updates| GW
    Dashboard -->|read state| GW
    GW --> DB
    GW --> Redis
    GW --> PS1 & PS2
    PS1 --> W1
    PS2 --> W2
    DLQ --> W3
    W1 --> GitHub
    W2 --> Notion
    W3 --> PS1 & PS2
```

### Key Components

| Component        | Purpose                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| **Dashboard**    | Vue 3 web UI for visualizing pipeline state ([live](https://ticket-pipeline-dashboard.web.app)) |
| **API Gateway**  | REST API for agents to read/write ticket state (with audit logging)                             |
| **Cloud SQL**    | PostgreSQL database for tickets, state history, sync queues, audits                             |
| **Redis**        | Distributed locks, rate limiting, caching                                                       |
| **pr-checker**   | Polls GitHub for PR merge status, queues Notion updates                                         |
| **notion-sync**  | Updates Notion pages with pipeline state                                                        |
| **retry-worker** | Handles failed messages with exponential backoff                                                |

---

## Quick Start

### Prerequisites

- Node.js 20+
- pnpm 9+
- Docker & Docker Compose
- GCP CLI (`gcloud`) for production deployment

### Local Development

```bash
# Clone and install dependencies
git clone https://github.com/christian-byrne/ticket-to-pr-pipeline.git
cd ticket-to-pr-pipeline
pnpm install

# Start local infrastructure (Postgres, Redis, Pub/Sub emulator)
pnpm run dev:infra

# Copy environment file and configure
cp docker/.env.example .env

# Run database migrations
pnpm run dev:migrate

# Start API gateway in development mode
pnpm nx serve api-gateway

# In another terminal, start workers
pnpm nx serve notion-sync
pnpm nx serve pr-checker
```

### Installing Skills

```bash
# Install pipeline skills to ~/.claude/skills
./setup.sh
```

---

## Project Structure

```
ticket-to-pr-pipeline/
├── apps/                      # Deployable services
│   ├── api-gateway/           # REST API for agent state management
│   ├── dashboard/             # Vue 3 pipeline dashboard (Firebase Hosting)
│   ├── notion-sync/           # Notion synchronization worker
│   ├── pr-checker/            # GitHub PR status checker
│   └── retry-worker/          # Dead letter queue processor
│
├── packages/                  # Shared libraries
│   ├── db/                    # Database client and repositories
│   ├── pipeline-client/       # TypeScript client for skills
│   └── shared/                # Common types and utilities
│
├── terraform/                 # Infrastructure as code
│   ├── environments/          # Per-environment configs
│   ├── main.tf                # Cloud Run, Pub/Sub, IAM
│   ├── cloud-sql.tf           # Database configuration
│   └── secrets.tf             # Secret Manager resources
│
├── db/                        # Database assets
│   ├── migrations/            # dbmate migration files
│   └── seed/                  # Development seed data
│
├── docker/                    # Container configuration
│   ├── docker-compose.yml     # Local development stack
│   └── docker-compose.test.yml # Test environment
│
├── skills/                    # 17 agent skills
│   ├── ticket-intake/         # Parse tickets (Notion or GitHub)
│   ├── research-orchestrator/ # Dispatch research subagents
│   ├── plan-generator/        # Create implementation plans
│   └── ...                    # See full list below
│
├── scripts/                   # Helper scripts
├── docs/                      # Documentation
│   ├── runbook.md             # Operations runbook
│   ├── distributed-architecture.md
│   └── adr/                   # Architecture decision records
│
└── prompts/research/          # Research subagent prompts
```

---

## Environment Variables

### Required for Local Development

| Variable           | Description                      | Example                                                   |
| ------------------ | -------------------------------- | --------------------------------------------------------- |
| `DATABASE_URL`     | PostgreSQL connection string     | `postgres://pipeline:devpassword@localhost:5432/pipeline` |
| `REDIS_URL`        | Redis connection string          | `redis://localhost:6379`                                  |
| `PIPELINE_API_KEY` | API key for agent authentication | `dev-api-key-12345`                                       |
| `NOTION_API_KEY`   | Notion integration secret        | `secret_xxx`                                              |
| `GITHUB_TOKEN`     | GitHub personal access token     | `ghp_xxx`                                                 |
| `VM_ID`            | Unique identifier for this agent | `local-dev`                                               |

### Production (GCP)

| Variable            | Description             | Source         |
| ------------------- | ----------------------- | -------------- |
| `DATABASE_URL`      | Cloud SQL connection    | Secret Manager |
| `REDIS_URL`         | Memorystore connection  | Secret Manager |
| `PIPELINE_API_KEY`  | API authentication      | Secret Manager |
| `NOTION_API_KEY`    | Notion API key          | Secret Manager |
| `GITHUB_TOKEN`      | GitHub token            | Secret Manager |
| `PUBSUB_PROJECT_ID` | GCP project for Pub/Sub | Environment    |

### Optional

| Variable               | Description                    | Default |
| ---------------------- | ------------------------------ | ------- |
| `PUBSUB_EMULATOR_HOST` | Pub/Sub emulator for local dev | Not set |
| `LOG_LEVEL`            | Logging verbosity              | `info`  |
| `PORT`                 | HTTP server port               | `8080`  |

---

## Skill Loading Order

The pipeline executes skills sequentially with human checkpoints (🔵) between phases:

| Step | Skill                   | Purpose                             | Human Checkpoint       |
| ---- | ----------------------- | ----------------------------------- | ---------------------- |
| 1    | `ticket-intake`         | Parse ticket URL (Notion or GitHub) | Review ticket summary  |
| 2    | `slack-context-fetcher` | Fetch Slack thread content          | —                      |
| 3    | `research-orchestrator` | Dispatch research subagents         | Review research report |
| 4    | `plan-generator`        | Create implementation plan          | Approve plan           |
| 5    | `pr-split-advisor`      | Recommend PR splitting strategy     | Choose split strategy  |
| 6    | `tdd-assessor`          | Evaluate TDD benefit                | Approve TDD approach   |
| 7    | `quality-gates-runner`  | Run lint, typecheck, tests          | —                      |
| 8    | `review-orchestrator`   | Dispatch reviewers                  | Triage comments        |
| 9    | `final-qa-launcher`     | Start dev server, QA checklist      | Manual verification    |
| 10   | `pr-creator`            | Generate description, create PR     | —                      |
| 11   | `ci-checker`            | Monitor CI, guide fixes             | —                      |
| —    | `pipeline-tracker`      | Sync status throughout              | —                      |
| —    | `pr-merge-watcher`      | Update Notion when merged           | —                      |

---

## Documentation

- [Dashboard](https://ticket-pipeline-dashboard.web.app) — Live pipeline dashboard (ticket states, progress tracking)
- [Dashboard README](apps/dashboard/README.md) — Dashboard development and deployment guide
- [API-First Design](docs/api-first-design.md) — Contract-first workflow, OpenAPI spec, type generation
- [OpenAPI Spec](apps/api-gateway/openapi.yaml) — Full API specification (source of truth)
- [Client SDK Reference](packages/pipeline-client/README.md) — TypeScript client usage
- [Operations Runbook](docs/runbook.md) — Deployment, rollback, alerts, maintenance, scaling
- [Architecture Design](docs/distributed-architecture.md) — Full system design, state machine, monitoring
- [Development Guide](docs/development.md) — Local setup, running tests, adding workers, debugging
- [Monitoring & Alerting](docs/monitoring.md) — GCP Cloud Monitoring and Grafana integration
- [Notion Write Safety](docs/notion-write-safety.md) — Rules for writing to Notion (field whitelist, transitions, logging)
- [ADR 001: Distributed Architecture](docs/adr/001-distributed-architecture.md) — Why we chose this approach
- [ADR 002: API Key Authentication](docs/adr/002-api-key-authentication.md) — Proposed auth design
- [Contributing](CONTRIBUTING.md) — Development workflow and guidelines

---

## License

[MIT](LICENSE)
