# Distributed Pipeline Implementation Plan

**Version:** 2.1
**Created:** 2026-02-01
**Updated:** 2026-02-02
**Reference:** [distributed-architecture.md](./distributed-architecture.md)

This plan is organized into **independent workstreams** that can be executed in parallel by separate subagents on dedicated worktrees.

---

## Current Status (2026-02-04)

### Completed Workstreams

- ✅ WS-1: Infrastructure (Terraform, GCP) - Deployed to ticket-pipeline-486202
- ✅ WS-2: Database Schema & Migrations - Including GitHub-only ticket support
- ✅ WS-3: Local Development Environment
- ✅ WS-4: API Gateway Service - Deployed to Cloud Run with OpenAPI spec
- ✅ WS-5: PR-Checker Worker - Deployed to Cloud Run (polling-based)
- ✅ WS-6: Notion-Sync Worker - Deployed to Cloud Run
- ✅ WS-7: Retry Worker - Deployed to Cloud Run
- ✅ WS-8: Client Library Package - `@pipeline/client` published
- ✅ WS-9: Skill Updates - All 17 skills documented for API mode
- ✅ WS-10: Observability & Alerting - Structured logging, alert policies
- ✅ WS-11: Data Migration - Scripts available, production migrated
- ✅ WS-12: Runbook & Documentation - Complete

### All Core Workstreams Complete ✅

---

## Future Roadmap

### High Priority

| Item                      | Description                                                                                         | Effort | Status      |
| ------------------------- | --------------------------------------------------------------------------------------------------- | ------ | ----------- |
| **Outbox Publisher**      | Process `sync_outbox` table to trigger Notion updates reliably                                      | Medium | ✅ Deployed |
| **Pub/Sub Topics**        | `pr-check-requests`, `notion-sync-requests`, `dead-letter-queue`                                    | Low    | ✅ Deployed |
| **Slack Notifications**   | Alert on PR merge, failures, blocked tickets (outbound, not just reading threads)                   | Medium | ✅ Deployed |
| **Old Machine Migration** | Migrate remaining machines from JSON to API. See [migration-from-json.md](./migration-from-json.md) | Low    | Pending     |

### Medium Priority

| Item                    | Description                                                         | Effort | Status                                                     |
| ----------------------- | ------------------------------------------------------------------- | ------ | ---------------------------------------------------------- |
| **Metrics Persistence** | Store `metrics-history.jsonl` in Cloud Storage for trend analysis   | Low    | ✅ Deployed                                                |
| **Dashboard UI**        | Web interface for pipeline status visualization                     | High   | ✅ Deployed (https://ticket-pipeline-486202-ec4a0.web.app) |
| **Multi-Agent Locking** | Ticket assignment/locking to prevent conflicts with parallel agents | Medium | ✅ Deployed (claim_ticket, release_lock functions)         |

### Low Priority (Security)

| Item                | Description                                    | Effort | Status                                          |
| ------------------- | ---------------------------------------------- | ------ | ----------------------------------------------- |
| **API Key Auth**    | Authenticate agents via API keys               | Medium | ADR created (design only)                       |
| **Rate Limiting**   | Per-agent rate limits                          | Low    | Pending                                         |
| **Request Signing** | Webhook verification (if webhooks added later) | Low    | Pending                                         |
| **Audit Logging**   | Track all API mutations with actor/timestamp   | Medium | ✅ Deployed (migration + middleware in 7e576b6) |

### Design Considerations

| Item                       | Description                                                                                       | Status           |
| -------------------------- | ------------------------------------------------------------------------------------------------- | ---------------- |
| **Expanded State Machine** | Represent more agent phases as explicit states (e.g., `QUALITY_GATES`, `CODE_REVIEW`, `FINAL_QA`) | Under discussion |
| **Skill-to-State Mapping** | Map each skill invocation to a state transition for better observability                          | Under discussion |

---

## State Machine

Current states in the pipeline:

```
INTAKE → RESEARCH → PLANNING → IMPLEMENTATION → PR_CREATED → DONE
    ↓         ↓          ↓            ↓              ↓
  BLOCKED ←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←←
    ↓
ABANDONED / FAILED
```

**Potential expanded states** (for discussion):

| Current        | Could Split Into                                           |
| -------------- | ---------------------------------------------------------- |
| IMPLEMENTATION | `IMPLEMENTING`, `QUALITY_GATES`, `CODE_REVIEW`             |
| PR_CREATED     | `PR_CREATED`, `CI_RUNNING`, `CI_PASSED`, `AWAITING_REVIEW` |

Benefits: More granular tracking, better metrics on where tickets stall.
Tradeoff: More complexity in state machine, skills need updates

---

## Workstream Overview

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        IMPLEMENTATION WORKSTREAMS                             │
└──────────────────────────────────────────────────────────────────────────────┘

Week 1-2: Foundation (must complete before others can integrate)
├── WS-1: Infrastructure (Terraform, GCP)           ──┐
├── WS-2: Database Schema & Migrations              ──┼── Run in parallel
└── WS-3: Local Development Environment             ──┘

Week 2-3: Core Services (can run in parallel after foundation)
├── WS-4: API Gateway Service                       ──┐
├── WS-5: PR-Checker Worker                         ──┼── Run in parallel
├── WS-6: Notion-Sync Worker                        ──┼── Run in parallel
└── WS-7: Retry Worker                              ──┘

Week 3-4: Integration (can run in parallel after API Gateway)
├── WS-8: Client Library Package                    ──┐
├── WS-9: Skill Updates                             ──┼── Run in parallel
└── WS-10: Observability & Alerting                 ──┘

Week 4-5: Migration & Hardening
├── WS-11: Data Migration                           ──┐
└── WS-12: Runbook & Documentation                  ──┘
```

### Dependency Graph

```mermaid
graph TD
    subgraph Foundation
        WS1[WS-1: Infrastructure]
        WS2[WS-2: Database Schema]
        WS3[WS-3: Local Dev Env]
    end

    subgraph "Core Services"
        WS4[WS-4: API Gateway]
        WS5[WS-5: PR-Checker]
        WS6[WS-6: Notion-Sync]
        WS7[WS-7: Retry Worker]
    end

    subgraph Integration
        WS8[WS-8: Client Library]
        WS9[WS-9: Skill Updates]
        WS10[WS-10: Observability]
    end

    subgraph Migration
        WS11[WS-11: Data Migration]
        WS12[WS-12: Runbook]
    end

    WS1 --> WS4
    WS1 --> WS5
    WS1 --> WS6
    WS1 --> WS7
    WS2 --> WS4
    WS2 --> WS5
    WS2 --> WS6
    WS3 --> WS4
    WS4 --> WS8
    WS8 --> WS9
    WS4 --> WS10
    WS4 --> WS11
    WS9 --> WS12
    WS11 --> WS12
```

---

## Monorepo Structure (Nx)

The project uses Nx for monorepo management. Final structure:

```
ticket-to-pr-pipeline/
├── apps/
│   ├── api-gateway/          # WS-4: Cloud Run API Gateway
│   ├── pr-checker/           # WS-5: PR status checking worker
│   ├── notion-sync/          # WS-6: Notion sync worker
│   └── retry-worker/         # WS-7: DLQ retry worker
├── packages/
│   ├── pipeline-client/      # WS-8: Client library for skills
│   ├── db/                   # WS-2: Shared DB types, queries, migrations
│   └── shared/               # Shared types, utilities
├── terraform/                # WS-1: Infrastructure as code
├── docker/                   # WS-3: Local development
├── skills/                   # WS-9: Pipeline skills (existing)
├── docs/                     # Documentation
├── nx.json
├── package.json
└── tsconfig.base.json
```

---

## Worktree Setup

Before starting, create worktrees for each workstream:

```bash
cd ~/repos/ticket-to-pr-pipeline

# Foundation (Week 1-2)
wt-new ws1-infrastructure
wt-new ws2-database
wt-new ws3-local-dev

# Core Services (Week 2-3)
wt-new ws4-api-gateway
wt-new ws5-pr-checker
wt-new ws6-notion-sync
wt-new ws7-retry-worker

# Integration (Week 3-4)
wt-new ws8-client-library
wt-new ws9-skill-updates
wt-new ws10-observability

# Migration (Week 4-5)
wt-new ws11-data-migration
wt-new ws12-runbook
```

---

## WS-0: Nx Monorepo Initialization (Pre-requisite)

**Worktree:** Main branch (run before creating other worktrees)
**Branch:** `feat/nx-monorepo`
**Dependencies:** None
**Estimated Time:** 1-2 hours

### Overview

Initialize the Nx monorepo structure before other workstreams begin.

### Tasks

#### Task 0.1: Initialize Nx Workspace

```bash
cd ~/repos/ticket-to-pr-pipeline

# Initialize Nx in existing repo (integrated monorepo)
npx create-nx-workspace@latest --preset=ts --name=ticket-to-pr-pipeline --pm=pnpm --nxCloud=skip

# Or if you prefer to add Nx to existing project:
npx nx@latest init
```

#### Task 0.2: Create Base Configuration

**File:** `nx.json`

```json
{
  "$schema": "./node_modules/nx/schemas/nx-schema.json",
  "defaultBase": "main",
  "namedInputs": {
    "default": ["{projectRoot}/**/*", "sharedGlobals"],
    "production": [
      "default",
      "!{projectRoot}/**/*.spec.ts",
      "!{projectRoot}/**/*.test.ts",
      "!{projectRoot}/tsconfig.spec.json"
    ],
    "sharedGlobals": ["{workspaceRoot}/tsconfig.base.json"]
  },
  "targetDefaults": {
    "build": {
      "dependsOn": ["^build"],
      "inputs": ["production", "^production"],
      "cache": true
    },
    "test": {
      "inputs": ["default", "^production"],
      "cache": true
    },
    "lint": {
      "inputs": ["default"],
      "cache": true
    },
    "typecheck": {
      "dependsOn": ["^build"],
      "cache": true
    }
  },
  "plugins": [
    {
      "plugin": "@nx/js/typescript",
      "options": {
        "typecheck": {
          "targetName": "typecheck"
        },
        "build": {
          "targetName": "build",
          "configName": "tsconfig.lib.json"
        }
      }
    }
  ]
}
```

**File:** `package.json` (update root)

```json
{
  "name": "@pipeline/monorepo",
  "version": "0.0.0",
  "private": true,
  "scripts": {
    "build": "nx run-many -t build",
    "test": "nx run-many -t test",
    "lint": "nx run-many -t lint",
    "typecheck": "nx run-many -t typecheck",
    "format": "nx format:write",
    "dev:infra": "docker-compose -f docker/docker-compose.yml up -d",
    "dev:migrate": "dbmate --url $DATABASE_URL up",
    "graph": "nx graph"
  },
  "devDependencies": {
    "@nx/js": "^19.0.0",
    "@swc/core": "^1.4.0",
    "@types/node": "^20.0.0",
    "nx": "^19.0.0",
    "typescript": "^5.4.0",
    "vitest": "^1.3.0"
  },
  "workspaces": ["apps/*", "packages/*"],
  "engines": {
    "node": ">=20.0.0"
  }
}
```

**File:** `tsconfig.base.json`

```json
{
  "compileOnSave": false,
  "compilerOptions": {
    "rootDir": ".",
    "sourceMap": true,
    "declaration": true,
    "moduleResolution": "bundler",
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "importHelpers": true,
    "target": "ES2022",
    "module": "ESNext",
    "lib": ["ES2022"],
    "skipLibCheck": true,
    "skipDefaultLibCheck": true,
    "strict": true,
    "esModuleInterop": true,
    "baseUrl": ".",
    "paths": {
      "@pipeline/client": ["packages/pipeline-client/src/index.ts"],
      "@pipeline/db": ["packages/db/src/index.ts"],
      "@pipeline/shared": ["packages/shared/src/index.ts"]
    }
  },
  "exclude": ["node_modules", "tmp"]
}
```

#### Task 0.3: Create Directory Structure

```bash
mkdir -p apps/{api-gateway,pr-checker,notion-sync,retry-worker}/src
mkdir -p packages/{pipeline-client,db,shared}/src
```

#### Task 0.4: Create Package Scaffolds

**File:** `packages/shared/package.json`

```json
{
  "name": "@pipeline/shared",
  "version": "0.0.1",
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts"
}
```

**File:** `packages/shared/src/index.ts`

```typescript
export * from './types'
export * from './constants'
```

**File:** `packages/shared/src/types.ts`

```typescript
export const TICKET_STATES = [
  'INTAKE',
  'RESEARCH',
  'PLANNING',
  'IMPLEMENTATION',
  'PR_CREATED',
  'DONE',
  'BLOCKED',
  'ABANDONED',
  'FAILED',
] as const

export type TicketState = (typeof TICKET_STATES)[number]

export const VALID_TRANSITIONS: Record<TicketState, TicketState[]> = {
  INTAKE: ['RESEARCH', 'BLOCKED', 'ABANDONED'],
  RESEARCH: ['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PLANNING: ['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED'],
  IMPLEMENTATION: ['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PR_CREATED: ['DONE', 'IMPLEMENTATION', 'ABANDONED', 'FAILED'],
  DONE: [],
  BLOCKED: ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'ABANDONED'],
  ABANDONED: ['INTAKE'],
  FAILED: ['INTAKE', 'RESEARCH'],
}

export interface Ticket {
  id: string
  notion_page_id: string
  github_pr_url: string | null
  github_pr_number: number | null
  github_repo: string | null
  state: TicketState
  previous_state: TicketState | null
  state_changed_at: Date
  notion_status: string | null
  notion_synced_at: Date | null
  notion_sync_error: string | null
  title: string | null
  source: 'notion' | 'github'
  agent_vm_id: string | null
  created_at: Date
  updated_at: Date
  completed_at: Date | null
  metadata: Record<string, unknown>
}
```

**File:** `packages/shared/src/constants.ts`

```typescript
export const STATE_TO_NOTION_STATUS: Record<string, string> = {
  INTAKE: 'In Progress',
  RESEARCH: 'In Progress',
  PLANNING: 'In Progress',
  IMPLEMENTATION: 'In Progress',
  BLOCKED: 'In Progress',
  PR_CREATED: 'In Review',
  DONE: 'Done',
  ABANDONED: 'Not Started',
}
```

#### Task 0.5: Update .gitignore

```bash
cat >> .gitignore << 'EOF'

# Nx
.nx/
dist/
tmp/

# Secrets
.env.secrets
.env.local
.env.*.local

# Docker volumes
docker/data/
EOF
```

### Completion Checklist

- [ ] `pnpm install` succeeds
- [ ] `nx graph` shows workspace structure
- [ ] `nx run-many -t build` runs (even if no targets yet)
- [ ] Path aliases resolve in IDE
- [ ] Workspaces are recognized by pnpm

---

## WS-1: Infrastructure (Terraform & GCP)

**Worktree:** `ws1-infrastructure`
**Branch:** `feat/infrastructure`
**Dependencies:** None
**Estimated Time:** 4-6 hours

### Overview

Set up all GCP infrastructure using Terraform: Cloud SQL, Pub/Sub, Cloud Run, Secret Manager, Cloud Scheduler.

### Directory Structure

```
terraform/
├── main.tf                  # Provider config, locals
├── variables.tf             # Input variables
├── outputs.tf               # Output values
├── cloud-sql.tf             # Cloud SQL Postgres
├── pubsub.tf                # Topics and subscriptions
├── cloud-run.tf             # Cloud Run services (stubs)
├── scheduler.tf             # Cloud Scheduler jobs
├── secrets.tf               # Secret Manager secrets
├── iam.tf                   # Service accounts and roles
└── environments/
    ├── dev.tfvars
    └── prod.tfvars
```

### Tasks

#### Task 1.1: Project Setup and Provider Configuration

**File:** `terraform/main.tf`

```hcl
terraform {
  required_version = ">= 1.5"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }

  backend "gcs" {
    bucket = "ticket-pipeline-tfstate"
    prefix = "terraform/state"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  service_accounts = {
    api_gateway   = "pipeline-api@${var.project_id}.iam.gserviceaccount.com"
    pr_checker    = "pr-checker@${var.project_id}.iam.gserviceaccount.com"
    notion_sync   = "notion-sync@${var.project_id}.iam.gserviceaccount.com"
    retry_worker  = "retry-worker@${var.project_id}.iam.gserviceaccount.com"
  }
}
```

**File:** `terraform/variables.tf`

```hcl
variable "project_id" {
  description = "GCP Project ID"
  type        = string
}

variable "region" {
  description = "GCP region"
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Environment name (dev, prod)"
  type        = string
  default     = "dev"
}

variable "db_tier" {
  description = "Cloud SQL tier"
  type        = string
  default     = "db-f1-micro"
}
```

**Verification:**

```bash
cd terraform
terraform init
terraform validate
```

#### Task 1.2: Cloud SQL Postgres

**File:** `terraform/cloud-sql.tf`

```hcl
resource "google_sql_database_instance" "pipeline" {
  name             = "pipeline-db-${var.environment}"
  database_version = "POSTGRES_15"
  region           = var.region

  deletion_protection = var.environment == "prod"

  settings {
    tier              = var.db_tier
    availability_type = var.environment == "prod" ? "REGIONAL" : "ZONAL"

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = var.environment == "prod"
      start_time                     = "03:00"
      transaction_log_retention_days = 7
    }

    ip_configuration {
      ipv4_enabled    = true
      private_network = null  # Use public IP for now, can add VPC later

      authorized_networks {
        name  = "cloud-run"
        value = "0.0.0.0/0"  # Cloud Run uses serverless VPC connector
      }
    }

    database_flags {
      name  = "max_connections"
      value = "100"
    }
  }
}

resource "google_sql_database" "pipeline" {
  name     = "pipeline"
  instance = google_sql_database_instance.pipeline.name
}

resource "google_sql_user" "pipeline" {
  name     = "pipeline"
  instance = google_sql_database_instance.pipeline.name
  password = random_password.db_password.result
}

resource "random_password" "db_password" {
  length  = 32
  special = false
}

output "database_connection_name" {
  value = google_sql_database_instance.pipeline.connection_name
}

output "database_ip" {
  value     = google_sql_database_instance.pipeline.public_ip_address
  sensitive = false
}
```

**Verification:**

```bash
terraform plan -target=google_sql_database_instance.pipeline
```

#### Task 1.3: Pub/Sub Topics and Subscriptions

**File:** `terraform/pubsub.tf`

```hcl
# Topics
resource "google_pubsub_topic" "pr_check_requests" {
  name = "pr-check-requests"

  message_retention_duration = "604800s"  # 7 days
}

resource "google_pubsub_topic" "notion_sync_requests" {
  name = "notion-sync-requests"

  message_retention_duration = "604800s"
}

resource "google_pubsub_topic" "dead_letter_queue" {
  name = "dead-letter-queue"

  message_retention_duration = "604800s"
}

# Subscriptions (will be updated with push endpoints after Cloud Run deploys)
resource "google_pubsub_subscription" "pr_check_pull" {
  name  = "pr-check-pull"
  topic = google_pubsub_topic.pr_check_requests.name

  ack_deadline_seconds = 60

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }

  expiration_policy {
    ttl = ""  # Never expire
  }
}

resource "google_pubsub_subscription" "notion_sync_push" {
  name  = "notion-sync-push"
  topic = google_pubsub_topic.notion_sync_requests.name

  ack_deadline_seconds = 60

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter_queue.id
    max_delivery_attempts = 5
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }
}

resource "google_pubsub_subscription" "dead_letter_pull" {
  name  = "dead-letter-pull"
  topic = google_pubsub_topic.dead_letter_queue.name

  ack_deadline_seconds = 120
}
```

**Verification:**

```bash
terraform plan -target=google_pubsub_topic.pr_check_requests
```

#### Task 1.4: Secret Manager

**File:** `terraform/secrets.tf`

```hcl
resource "google_secret_manager_secret" "database_url" {
  secret_id = "database-url"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "database_url" {
  secret = google_secret_manager_secret.database_url.id
  secret_data = "postgres://pipeline:${random_password.db_password.result}@/${google_sql_database.pipeline.name}?host=/cloudsql/${google_sql_database_instance.pipeline.connection_name}"
}

resource "google_secret_manager_secret" "github_token" {
  secret_id = "github-token"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "notion_api_key" {
  secret_id = "notion-api-key"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "slack_webhook_url" {
  secret_id = "slack-webhook-url"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "pipeline_api_key" {
  secret_id = "pipeline-api-key"

  replication {
    auto {}
  }
}

resource "random_password" "api_key" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret_version" "pipeline_api_key" {
  secret      = google_secret_manager_secret.pipeline_api_key.id
  secret_data = random_password.api_key.result
}
```

**Verification:**

```bash
terraform plan -target=google_secret_manager_secret.database_url
```

#### Task 1.5: Cloud Scheduler

**File:** `terraform/scheduler.tf`

```hcl
resource "google_cloud_scheduler_job" "pr_check" {
  name        = "pr-check-scheduler"
  description = "Trigger PR status checks every 4 hours"
  schedule    = "0 */4 * * *"
  time_zone   = "America/Los_Angeles"

  pubsub_target {
    topic_name = google_pubsub_topic.pr_check_requests.id
    data       = base64encode(jsonencode({
      type         = "batch"
      triggered_by = "scheduler"
      timestamp    = "$${timestamp}"
    }))
  }

  retry_config {
    retry_count = 3
  }
}
```

#### Task 1.6: IAM and Service Accounts

**File:** `terraform/iam.tf`

```hcl
# Service Accounts
resource "google_service_account" "api_gateway" {
  account_id   = "pipeline-api"
  display_name = "Pipeline API Gateway"
}

resource "google_service_account" "pr_checker" {
  account_id   = "pr-checker"
  display_name = "PR Checker Worker"
}

resource "google_service_account" "notion_sync" {
  account_id   = "notion-sync"
  display_name = "Notion Sync Worker"
}

resource "google_service_account" "retry_worker" {
  account_id   = "retry-worker"
  display_name = "Retry Worker"
}

# Secret access
locals {
  worker_secrets = {
    api_gateway  = ["database-url", "pipeline-api-key"]
    pr_checker   = ["database-url", "github-token"]
    notion_sync  = ["database-url", "notion-api-key"]
    retry_worker = ["database-url", "slack-webhook-url"]
  }
}

resource "google_secret_manager_secret_iam_member" "api_gateway_secrets" {
  for_each  = toset(local.worker_secrets.api_gateway)
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.api_gateway.email}"
}

resource "google_secret_manager_secret_iam_member" "pr_checker_secrets" {
  for_each  = toset(local.worker_secrets.pr_checker)
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_secret_manager_secret_iam_member" "notion_sync_secrets" {
  for_each  = toset(local.worker_secrets.notion_sync)
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.notion_sync.email}"
}

resource "google_secret_manager_secret_iam_member" "retry_worker_secrets" {
  for_each  = toset(local.worker_secrets.retry_worker)
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.retry_worker.email}"
}

# Cloud SQL access
resource "google_project_iam_member" "cloudsql_client" {
  for_each = {
    api_gateway  = google_service_account.api_gateway.email
    pr_checker   = google_service_account.pr_checker.email
    notion_sync  = google_service_account.notion_sync.email
    retry_worker = google_service_account.retry_worker.email
  }

  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${each.value}"
}

# Pub/Sub publish for workers
resource "google_pubsub_topic_iam_member" "pr_checker_publish" {
  topic  = google_pubsub_topic.notion_sync_requests.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_pubsub_topic_iam_member" "retry_worker_publish" {
  for_each = toset([
    google_pubsub_topic.pr_check_requests.name,
    google_pubsub_topic.notion_sync_requests.name,
  ])

  topic  = each.value
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${google_service_account.retry_worker.email}"
}

resource "google_pubsub_topic_iam_member" "api_gateway_publish" {
  topic  = google_pubsub_topic.notion_sync_requests.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${google_service_account.api_gateway.email}"
}
```

#### Task 1.7: Outputs

**File:** `terraform/outputs.tf`

```hcl
output "database_connection_string" {
  description = "Cloud SQL connection string (use with Cloud SQL Proxy)"
  value       = google_sql_database_instance.pipeline.connection_name
  sensitive   = false
}

output "pubsub_topics" {
  value = {
    pr_check_requests    = google_pubsub_topic.pr_check_requests.name
    notion_sync_requests = google_pubsub_topic.notion_sync_requests.name
    dead_letter_queue    = google_pubsub_topic.dead_letter_queue.name
  }
}

output "service_accounts" {
  value = {
    api_gateway  = google_service_account.api_gateway.email
    pr_checker   = google_service_account.pr_checker.email
    notion_sync  = google_service_account.notion_sync.email
    retry_worker = google_service_account.retry_worker.email
  }
}
```

### Completion Checklist

- [ ] `terraform init` succeeds
- [ ] `terraform validate` passes
- [ ] `terraform plan` shows expected resources
- [ ] `terraform apply` completes (for dev environment)
- [ ] Cloud SQL instance accessible
- [ ] Pub/Sub topics created
- [ ] Secret Manager secrets created
- [ ] Service accounts with correct permissions
- [ ] Cloud Scheduler job created

---

## WS-2: Database Schema & Migrations

**Worktree:** `ws2-database`
**Branch:** `feat/database-schema`
**Dependencies:** None (can develop locally)
**Estimated Time:** 2-3 hours

### Overview

Create database migrations using dbmate for all tables, indexes, and functions.

### Directory Structure

```
db/
├── migrations/
│   ├── 20260201000001_create_tickets_table.sql
│   ├── 20260201000002_create_state_history_table.sql
│   ├── 20260201000003_create_sync_queue_table.sql
│   ├── 20260201000004_create_sync_outbox_table.sql
│   ├── 20260201000005_create_sync_log_table.sql
│   ├── 20260201000006_create_indexes.sql
│   └── 20260201000007_create_functions.sql
├── schema.sql              # Full schema dump for reference
└── seed/
    └── test_data.sql       # Test data for local dev
```

### Tasks

#### Task 2.1: Install dbmate

```bash
# Install dbmate
curl -fsSL -o /usr/local/bin/dbmate \
  https://github.com/amacneil/dbmate/releases/latest/download/dbmate-linux-amd64
chmod +x /usr/local/bin/dbmate
```

#### Task 2.2: Create Tickets Table Migration

**File:** `db/migrations/20260201000001_create_tickets_table.sql`

```sql
-- migrate:up
CREATE TABLE tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Identifiers
    notion_page_id TEXT NOT NULL UNIQUE,
    github_pr_url TEXT,
    github_pr_number INT,
    github_repo TEXT,

    -- State machine
    state TEXT NOT NULL DEFAULT 'INTAKE'
        CHECK (state IN ('INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION',
                         'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED')),
    previous_state TEXT,
    state_changed_at TIMESTAMPTZ DEFAULT NOW(),

    -- Notion sync state
    notion_status TEXT,
    notion_synced_at TIMESTAMPTZ,
    notion_sync_error TEXT,

    -- Metadata
    title TEXT,
    source TEXT DEFAULT 'notion' CHECK (source IN ('notion', 'github')),
    agent_vm_id TEXT,

    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    -- Flexible metadata
    metadata JSONB DEFAULT '{}'
);

COMMENT ON TABLE tickets IS 'Core ticket tracking with state machine';
COMMENT ON COLUMN tickets.state IS 'Current pipeline state';
COMMENT ON COLUMN tickets.agent_vm_id IS 'ID of the VM currently working on this ticket';

-- migrate:down
DROP TABLE tickets;
```

#### Task 2.3: Create State History Table Migration

**File:** `db/migrations/20260201000002_create_state_history_table.sql`

```sql
-- migrate:up
CREATE TABLE state_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,

    from_state TEXT,
    to_state TEXT NOT NULL,

    trigger TEXT,
    actor TEXT,

    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE state_history IS 'Audit trail of all state transitions';
COMMENT ON COLUMN state_history.actor IS 'Who/what caused the transition: agent:vm-1, worker:pr-checker, manual:user@email';

-- migrate:down
DROP TABLE state_history;
```

#### Task 2.4: Create Sync Queue Table Migration

**File:** `db/migrations/20260201000003_create_sync_queue_table.sql`

```sql
-- migrate:up
CREATE TABLE sync_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,

    action TEXT NOT NULL,
    payload JSONB NOT NULL,

    status TEXT DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD')),

    retry_count INT DEFAULT 0,
    max_retries INT DEFAULT 5,
    next_retry_at TIMESTAMPTZ DEFAULT NOW(),

    error_message TEXT,
    processed_by TEXT,

    created_at TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,

    idempotency_key TEXT UNIQUE
);

COMMENT ON TABLE sync_queue IS 'Reliable delivery queue for Notion updates';

-- migrate:down
DROP TABLE sync_queue;
```

#### Task 2.5: Create Sync Outbox Table Migration

**File:** `db/migrations/20260201000004_create_sync_outbox_table.sql`

```sql
-- migrate:up
CREATE TABLE sync_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,

    action TEXT NOT NULL,
    payload JSONB NOT NULL,
    idempotency_key TEXT UNIQUE,

    published BOOLEAN DEFAULT FALSE,
    published_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE sync_outbox IS 'Transactional outbox for reliable Pub/Sub publishing';

-- migrate:down
DROP TABLE sync_outbox;
```

#### Task 2.6: Create Sync Log Table Migration

**File:** `db/migrations/20260201000005_create_sync_log_table.sql`

```sql
-- migrate:up
CREATE TABLE sync_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    queue_item_id UUID REFERENCES sync_queue(id) ON DELETE SET NULL,

    action TEXT NOT NULL,
    source TEXT NOT NULL,

    request_payload JSONB,
    response_payload JSONB,

    result TEXT NOT NULL CHECK (result IN ('success', 'error', 'skipped')),
    error_details TEXT,
    duration_ms INT,

    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE sync_log IS 'Permanent log of all sync attempts';
COMMENT ON COLUMN sync_log.source IS 'Origin: agent, pr-checker, notion-sync, retry-worker';

-- migrate:down
DROP TABLE sync_log;
```

#### Task 2.7: Create Indexes Migration

**File:** `db/migrations/20260201000006_create_indexes.sql`

```sql
-- migrate:up

-- Tickets indexes
CREATE INDEX idx_tickets_state ON tickets(state);
CREATE INDEX idx_tickets_notion_page_id ON tickets(notion_page_id);
CREATE INDEX idx_tickets_github_pr ON tickets(github_repo, github_pr_number)
    WHERE github_pr_number IS NOT NULL;
CREATE INDEX idx_tickets_updated ON tickets(updated_at DESC);
CREATE INDEX idx_tickets_pr_created ON tickets(state, github_pr_number)
    WHERE state = 'PR_CREATED' AND github_pr_number IS NOT NULL;

-- State history indexes
CREATE INDEX idx_state_history_ticket ON state_history(ticket_id, created_at DESC);

-- Sync queue indexes
CREATE INDEX idx_sync_queue_pending ON sync_queue(status, next_retry_at)
    WHERE status IN ('PENDING', 'FAILED');
CREATE INDEX idx_sync_queue_processing ON sync_queue(status, started_at)
    WHERE status = 'PROCESSING';

-- Sync outbox indexes
CREATE INDEX idx_sync_outbox_pending ON sync_outbox(created_at)
    WHERE published = FALSE;

-- Sync log indexes
CREATE INDEX idx_sync_log_ticket ON sync_log(ticket_id, created_at DESC);

-- migrate:down
DROP INDEX IF EXISTS idx_tickets_state;
DROP INDEX IF EXISTS idx_tickets_notion_page_id;
DROP INDEX IF EXISTS idx_tickets_github_pr;
DROP INDEX IF EXISTS idx_tickets_updated;
DROP INDEX IF EXISTS idx_tickets_pr_created;
DROP INDEX IF EXISTS idx_state_history_ticket;
DROP INDEX IF EXISTS idx_sync_queue_pending;
DROP INDEX IF EXISTS idx_sync_queue_processing;
DROP INDEX IF EXISTS idx_sync_outbox_pending;
DROP INDEX IF EXISTS idx_sync_log_ticket;
```

#### Task 2.8: Create Functions Migration

**File:** `db/migrations/20260201000007_create_functions.sql`

```sql
-- migrate:up

-- Transition state with validation
CREATE OR REPLACE FUNCTION transition_state(
    p_ticket_id UUID,
    p_new_state TEXT,
    p_trigger TEXT,
    p_actor TEXT
) RETURNS BOOLEAN AS $$
DECLARE
    v_current_state TEXT;
    v_valid_transitions TEXT[];
BEGIN
    SELECT state INTO v_current_state FROM tickets WHERE id = p_ticket_id FOR UPDATE;

    IF v_current_state IS NULL THEN
        RAISE EXCEPTION 'Ticket not found: %', p_ticket_id;
    END IF;

    v_valid_transitions := CASE v_current_state
        WHEN 'INTAKE' THEN ARRAY['RESEARCH', 'BLOCKED', 'ABANDONED']
        WHEN 'RESEARCH' THEN ARRAY['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PLANNING' THEN ARRAY['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED']
        WHEN 'IMPLEMENTATION' THEN ARRAY['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PR_CREATED' THEN ARRAY['DONE', 'IMPLEMENTATION', 'ABANDONED', 'FAILED']
        WHEN 'BLOCKED' THEN ARRAY['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'ABANDONED']
        WHEN 'ABANDONED' THEN ARRAY['INTAKE']
        WHEN 'FAILED' THEN ARRAY['INTAKE', 'RESEARCH']
        ELSE ARRAY[]::TEXT[]
    END;

    IF NOT p_new_state = ANY(v_valid_transitions) THEN
        RAISE EXCEPTION 'Invalid transition: % -> %', v_current_state, p_new_state;
    END IF;

    UPDATE tickets SET
        previous_state = state,
        state = p_new_state,
        state_changed_at = NOW(),
        updated_at = NOW(),
        completed_at = CASE WHEN p_new_state = 'DONE' THEN NOW() ELSE completed_at END
    WHERE id = p_ticket_id;

    INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor)
    VALUES (p_ticket_id, v_current_state, p_new_state, p_trigger, p_actor);

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

-- Claim a queue item for processing (with locking)
CREATE OR REPLACE FUNCTION claim_sync_item(p_worker_id TEXT)
RETURNS UUID AS $$
DECLARE
    v_item_id UUID;
BEGIN
    SELECT id INTO v_item_id
    FROM sync_queue
    WHERE status IN ('PENDING', 'FAILED')
      AND next_retry_at <= NOW()
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED;

    IF v_item_id IS NOT NULL THEN
        UPDATE sync_queue SET
            status = 'PROCESSING',
            started_at = NOW(),
            processed_by = p_worker_id
        WHERE id = v_item_id;
    END IF;

    RETURN v_item_id;
END;
$$ LANGUAGE plpgsql;

-- Check idempotency before processing
CREATE OR REPLACE FUNCTION check_idempotency(p_key TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN NOT EXISTS (
        SELECT 1 FROM sync_queue
        WHERE idempotency_key = p_key
        AND status IN ('COMPLETED', 'PROCESSING')
    );
END;
$$ LANGUAGE plpgsql;

-- Updated at trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tickets_updated_at
    BEFORE UPDATE ON tickets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

-- migrate:down
DROP TRIGGER IF EXISTS tickets_updated_at ON tickets;
DROP FUNCTION IF EXISTS update_updated_at();
DROP FUNCTION IF EXISTS check_idempotency(TEXT);
DROP FUNCTION IF EXISTS claim_sync_item(TEXT);
DROP FUNCTION IF EXISTS transition_state(UUID, TEXT, TEXT, TEXT);
```

#### Task 2.9: Create Test Seed Data

**File:** `db/seed/test_data.sql`

```sql
-- Test tickets for local development
INSERT INTO tickets (notion_page_id, title, state, source, agent_vm_id) VALUES
    ('test-page-001', 'Test Ticket: In Intake', 'INTAKE', 'notion', 'local-dev'),
    ('test-page-002', 'Test Ticket: In Research', 'RESEARCH', 'notion', 'local-dev'),
    ('test-page-003', 'Test Ticket: PR Created', 'PR_CREATED', 'notion', 'local-dev');

-- Add PR info to the PR_CREATED ticket
UPDATE tickets SET
    github_pr_url = 'https://github.com/test/repo/pull/42',
    github_pr_number = 42,
    github_repo = 'test/repo'
WHERE notion_page_id = 'test-page-003';

-- Add state history
INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor)
SELECT id, NULL, 'INTAKE', 'created', 'seed:test'
FROM tickets WHERE notion_page_id = 'test-page-001';
```

### Completion Checklist

- [ ] All migration files created
- [ ] `dbmate status` shows pending migrations
- [ ] `dbmate up` runs successfully on local postgres
- [ ] `dbmate down && dbmate up` is idempotent
- [ ] Seed data loads without errors
- [ ] Functions work correctly (test with manual queries)
- [ ] `transition_state` validates transitions correctly
- [ ] `claim_sync_item` uses SKIP LOCKED properly

---

## WS-3: Local Development Environment

**Worktree:** `ws3-local-dev`
**Branch:** `feat/local-dev`
**Dependencies:** WS-2 (uses same migration files)
**Estimated Time:** 2 hours

### Overview

Create docker-compose setup and local development scripts.

### Directory Structure

```
docker/
├── docker-compose.yml
├── docker-compose.test.yml
└── .env.example

scripts/
├── dev-setup.sh
├── dev-start.sh
├── dev-stop.sh
├── dev-reset.sh
└── run-migrations.sh
```

### Tasks

#### Task 3.1: Docker Compose Configuration

**File:** `docker/docker-compose.yml`

```yaml
version: '3.8'

services:
  postgres:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: pipeline
      POSTGRES_PASSWORD: devpassword
      POSTGRES_DB: pipeline
    ports:
      - '5432:5432'
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U pipeline']
      interval: 5s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    ports:
      - '6379:6379'
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 5s
      timeout: 5s
      retries: 5

  pubsub-emulator:
    image: gcr.io/google.com/cloudsdktool/cloud-sdk:emulators
    command: >
      gcloud beta emulators pubsub start
      --host-port=0.0.0.0:8085
      --project=local-project
    ports:
      - '8085:8085'

volumes:
  postgres_data:
```

#### Task 3.2: Test Docker Compose

**File:** `docker/docker-compose.test.yml`

```yaml
version: '3.8'

services:
  postgres-test:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: pipeline_test
      POSTGRES_PASSWORD: testpassword
      POSTGRES_DB: pipeline_test
    ports:
      - '5433:5432'
    tmpfs:
      - /var/lib/postgresql/data
```

#### Task 3.3: Environment Example

**File:** `docker/.env.example`

```bash
# Database
DATABASE_URL=postgres://pipeline:devpassword@localhost:5432/pipeline
TEST_DATABASE_URL=postgres://pipeline_test:testpassword@localhost:5433/pipeline_test

# Redis
REDIS_URL=redis://localhost:6379

# Pub/Sub (local emulator)
PUBSUB_EMULATOR_HOST=localhost:8085
PUBSUB_PROJECT_ID=local-project

# API keys (dev only)
PIPELINE_API_KEY=dev-api-key-12345

# External APIs (use test accounts)
NOTION_API_KEY=secret_xxx
GITHUB_TOKEN=ghp_xxx

# Agent identity
VM_ID=local-dev
```

#### Task 3.4: Development Setup Script

**File:** `scripts/dev-setup.sh`

```bash
#!/bin/bash
set -euo pipefail

echo "🔧 Setting up local development environment..."

# Check prerequisites
command -v docker >/dev/null 2>&1 || { echo "❌ Docker required"; exit 1; }
command -v docker-compose >/dev/null 2>&1 || { echo "❌ docker-compose required"; exit 1; }

# Install dbmate if not present
if ! command -v dbmate &> /dev/null; then
    echo "📦 Installing dbmate..."
    curl -fsSL -o /tmp/dbmate \
        https://github.com/amacneil/dbmate/releases/latest/download/dbmate-linux-amd64
    sudo mv /tmp/dbmate /usr/local/bin/dbmate
    sudo chmod +x /usr/local/bin/dbmate
fi

# Copy env file if not exists
if [ ! -f docker/.env ]; then
    cp docker/.env.example docker/.env
    echo "📝 Created docker/.env from template - please update with your credentials"
fi

# Start containers
echo "🐳 Starting Docker containers..."
docker-compose -f docker/docker-compose.yml up -d

# Wait for postgres
echo "⏳ Waiting for Postgres..."
until docker-compose -f docker/docker-compose.yml exec -T postgres pg_isready -U pipeline; do
    sleep 1
done

# Run migrations
echo "🗃️ Running database migrations..."
source docker/.env
dbmate --url "$DATABASE_URL" up

# Optionally seed test data
if [ "${1:-}" = "--seed" ]; then
    echo "🌱 Seeding test data..."
    psql "$DATABASE_URL" -f db/seed/test_data.sql
fi

echo "✅ Local development environment ready!"
echo ""
echo "Services:"
echo "  - Postgres: localhost:5432"
echo "  - Redis: localhost:6379"
echo "  - Pub/Sub Emulator: localhost:8085"
```

#### Task 3.5: Start/Stop/Reset Scripts

**File:** `scripts/dev-start.sh`

```bash
#!/bin/bash
docker-compose -f docker/docker-compose.yml up -d
echo "✅ Development services started"
```

**File:** `scripts/dev-stop.sh`

```bash
#!/bin/bash
docker-compose -f docker/docker-compose.yml down
echo "✅ Development services stopped"
```

**File:** `scripts/dev-reset.sh`

```bash
#!/bin/bash
set -euo pipefail

echo "⚠️ This will delete all local data. Continue? (y/N)"
read -r confirm
if [ "$confirm" != "y" ]; then
    echo "Cancelled"
    exit 0
fi

docker-compose -f docker/docker-compose.yml down -v
docker-compose -f docker/docker-compose.yml up -d

# Wait and run migrations
sleep 3
source docker/.env
dbmate --url "$DATABASE_URL" up

echo "✅ Local environment reset complete"
```

### Completion Checklist

- [ ] `docker-compose up` starts all services
- [ ] Postgres is accessible on port 5432
- [ ] Redis is accessible on port 6379
- [ ] Pub/Sub emulator is accessible on port 8085
- [ ] `scripts/dev-setup.sh` runs end-to-end
- [ ] Migrations apply successfully
- [ ] Test data seeds correctly

---

## WS-4: API Gateway Service

**Worktree:** `ws4-api-gateway`
**Branch:** `feat/api-gateway`
**Dependencies:** WS-2 (database schema)
**Estimated Time:** 6-8 hours

### Overview

Build the Cloud Run API Gateway service that handles all ticket operations.

### Directory Structure

```
workers/api-gateway/
├── src/
│   ├── index.ts              # Entry point
│   ├── server.ts             # Hono app setup
│   ├── routes/
│   │   ├── tickets.ts        # Ticket CRUD routes
│   │   ├── sync.ts           # Sync queue routes
│   │   └── health.ts         # Health check routes
│   ├── middleware/
│   │   ├── auth.ts           # Authentication
│   │   ├── rate-limit.ts     # Rate limiting
│   │   └── logging.ts        # Request logging
│   ├── services/
│   │   ├── ticket-service.ts # Business logic
│   │   └── sync-service.ts   # Pub/Sub publishing
│   ├── db/
│   │   ├── pool.ts           # Connection pool
│   │   └── queries.ts        # SQL queries
│   └── types/
│       └── index.ts          # Type definitions
├── package.json
├── tsconfig.json
├── Dockerfile
└── .env.example
```

### Tasks

#### Task 4.1: Project Setup

**File:** `workers/api-gateway/package.json`

```json
{
  "name": "@pipeline/api-gateway",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "typecheck": "tsc --noEmit",
    "test": "vitest",
    "test:integration": "vitest --config vitest.integration.config.ts"
  },
  "dependencies": {
    "hono": "^4.0.0",
    "@hono/node-server": "^1.8.0",
    "pg": "^8.11.0",
    "@google-cloud/pubsub": "^4.3.0",
    "@google-cloud/secret-manager": "^5.0.0",
    "ioredis": "^5.3.0",
    "zod": "^3.22.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "@types/pg": "^8.10.0",
    "tsx": "^4.7.0",
    "typescript": "^5.3.0",
    "vitest": "^1.2.0"
  }
}
```

**File:** `workers/api-gateway/tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "esModuleInterop": true,
    "strict": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

#### Task 4.2: Database Connection Pool

**File:** `workers/api-gateway/src/db/pool.ts`

```typescript
import { Pool } from 'pg'

let pool: Pool | null = null

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    })

    pool.on('error', (err) => {
      console.error('Unexpected database pool error:', err)
    })
  }
  return pool
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end()
    pool = null
  }
}
```

#### Task 4.3: Type Definitions

**File:** `workers/api-gateway/src/types/index.ts`

```typescript
import { z } from 'zod'

export const TicketState = z.enum([
  'INTAKE',
  'RESEARCH',
  'PLANNING',
  'IMPLEMENTATION',
  'PR_CREATED',
  'DONE',
  'BLOCKED',
  'ABANDONED',
  'FAILED',
])
export type TicketState = z.infer<typeof TicketState>

export const CreateTicketSchema = z.object({
  notion_page_id: z.string().min(1),
  title: z.string().min(1),
  source: z.enum(['notion', 'github']).default('notion'),
  metadata: z.record(z.unknown()).optional(),
})
export type CreateTicketRequest = z.infer<typeof CreateTicketSchema>

export const TransitionStateSchema = z.object({
  to_state: TicketState,
  trigger: z.string().min(1),
})
export type TransitionStateRequest = z.infer<typeof TransitionStateSchema>

export const SetPRCreatedSchema = z.object({
  pr_url: z
    .string()
    .url()
    .regex(/github\.com\/[^/]+\/[^/]+\/pull\/\d+/),
})
export type SetPRCreatedRequest = z.infer<typeof SetPRCreatedSchema>

export const QueueSyncSchema = z.object({
  ticket_id: z.string().uuid(),
  action: z.enum(['update_status', 'update_pr_url', 'mark_done']),
  payload: z.record(z.unknown()),
})
export type QueueSyncRequest = z.infer<typeof QueueSyncSchema>

export interface Ticket {
  id: string
  notion_page_id: string
  github_pr_url: string | null
  github_pr_number: number | null
  github_repo: string | null
  state: TicketState
  previous_state: string | null
  state_changed_at: Date
  notion_status: string | null
  notion_synced_at: Date | null
  notion_sync_error: string | null
  title: string | null
  source: 'notion' | 'github'
  agent_vm_id: string | null
  created_at: Date
  updated_at: Date
  completed_at: Date | null
  metadata: Record<string, unknown>
}
```

#### Task 4.4: Ticket Service

**File:** `workers/api-gateway/src/services/ticket-service.ts`

```typescript
import { getPool } from '../db/pool.js'
import type { CreateTicketRequest, Ticket, TicketState } from '../types/index.js'

export class TicketService {
  private agentId: string

  constructor(agentId: string) {
    this.agentId = agentId
  }

  async create(data: CreateTicketRequest): Promise<Ticket> {
    const pool = getPool()
    const { rows } = await pool.query<Ticket>(
      `INSERT INTO tickets (notion_page_id, title, source, agent_vm_id, metadata)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (notion_page_id) DO UPDATE SET
         title = EXCLUDED.title,
         agent_vm_id = EXCLUDED.agent_vm_id,
         updated_at = NOW()
       RETURNING *`,
      [data.notion_page_id, data.title, data.source, this.agentId, data.metadata || {}]
    )
    return rows[0]
  }

  async getById(id: string): Promise<Ticket | null> {
    const pool = getPool()
    const { rows } = await pool.query<Ticket>('SELECT * FROM tickets WHERE id = $1', [id])
    return rows[0] || null
  }

  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    const pool = getPool()
    const { rows } = await pool.query<Ticket>('SELECT * FROM tickets WHERE notion_page_id = $1', [notionPageId])
    return rows[0] || null
  }

  async list(filters: { state?: TicketState; agentId?: string }): Promise<Ticket[]> {
    const pool = getPool()
    let query = 'SELECT * FROM tickets WHERE 1=1'
    const params: unknown[] = []

    if (filters.state) {
      params.push(filters.state)
      query += ` AND state = $${params.length}`
    }
    if (filters.agentId) {
      params.push(filters.agentId)
      query += ` AND agent_vm_id = $${params.length}`
    }

    query += ' ORDER BY updated_at DESC LIMIT 100'

    const { rows } = await pool.query<Ticket>(query, params)
    return rows
  }

  async transitionState(id: string, toState: TicketState, trigger: string): Promise<void> {
    const pool = getPool()
    await pool.query('SELECT transition_state($1, $2, $3, $4)', [id, toState, trigger, `api:${this.agentId}`])
  }

  async setPRCreated(id: string, prUrl: string): Promise<void> {
    const match = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/)
    if (!match) throw new Error(`Invalid PR URL: ${prUrl}`)

    const [, repo, prNumber] = match
    const pool = getPool()

    await pool.query(
      `UPDATE tickets SET
         github_pr_url = $2,
         github_pr_number = $3,
         github_repo = $4,
         updated_at = NOW()
       WHERE id = $1`,
      [id, prUrl, parseInt(prNumber), repo]
    )

    await this.transitionState(id, 'PR_CREATED', 'pr_submitted')
  }
}
```

#### Task 4.5: Sync Service

**File:** `workers/api-gateway/src/services/sync-service.ts`

```typescript
import { PubSub } from '@google-cloud/pubsub'
import { getPool } from '../db/pool.js'

const pubsub = new PubSub()

export class SyncService {
  private topic = pubsub.topic('notion-sync-requests')

  async queueSync(ticketId: string, action: string, payload: Record<string, unknown>): Promise<void> {
    const pool = getPool()

    const { rows } = await pool.query<{ notion_page_id: string }>('SELECT notion_page_id FROM tickets WHERE id = $1', [
      ticketId,
    ])

    if (!rows[0]) {
      throw new Error(`Ticket not found: ${ticketId}`)
    }

    const message = {
      ticket_id: ticketId,
      action,
      payload: { notion_page_id: rows[0].notion_page_id, ...payload },
      idempotency_key: `${action}:${ticketId}:${Date.now()}`,
      retry_count: 0,
    }

    await this.topic.publishMessage({
      data: Buffer.from(JSON.stringify(message)),
    })
  }
}
```

#### Task 4.6: Authentication Middleware

**File:** `workers/api-gateway/src/middleware/auth.ts`

```typescript
import { MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'

export interface AuthContext {
  agentId: string
}

export const authMiddleware: MiddlewareHandler<{ Variables: AuthContext }> = async (c, next) => {
  const authHeader = c.req.header('Authorization')
  const agentIdHeader = c.req.header('X-Agent-ID')

  if (!authHeader) {
    throw new HTTPException(401, { message: 'Missing Authorization header' })
  }

  const token = authHeader.replace('Bearer ', '')

  // In production, verify GCP identity token
  // For now, check against API key
  const apiKey = process.env.PIPELINE_API_KEY
  if (apiKey && token !== apiKey) {
    throw new HTTPException(401, { message: 'Invalid API key' })
  }

  c.set('agentId', agentIdHeader || 'unknown')
  await next()
}
```

#### Task 4.7: Rate Limiting Middleware

**File:** `workers/api-gateway/src/middleware/rate-limit.ts`

```typescript
import { MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import Redis from 'ioredis'

let redis: Redis | null = null

function getRedis(): Redis {
  if (!redis && process.env.REDIS_URL) {
    redis = new Redis(process.env.REDIS_URL)
  }
  return redis!
}

interface RateLimitConfig {
  window: number // seconds
  max: number
}

export function rateLimitMiddleware(config: RateLimitConfig): MiddlewareHandler {
  return async (c, next) => {
    const redisClient = getRedis()
    if (!redisClient) {
      await next()
      return
    }

    const agentId = c.get('agentId') || 'anonymous'
    const key = `ratelimit:${c.req.path}:${agentId}:${Math.floor(Date.now() / 1000 / config.window)}`

    const count = await redisClient.incr(key)
    await redisClient.expire(key, config.window)

    if (count > config.max) {
      throw new HTTPException(429, {
        message: `Rate limit exceeded. Max ${config.max} requests per ${config.window}s`,
      })
    }

    c.header('X-RateLimit-Limit', config.max.toString())
    c.header('X-RateLimit-Remaining', Math.max(0, config.max - count).toString())

    await next()
  }
}
```

#### Task 4.8: Ticket Routes

**File:** `workers/api-gateway/src/routes/tickets.ts`

```typescript
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { CreateTicketSchema, TransitionStateSchema, SetPRCreatedSchema } from '../types/index.js'
import { TicketService } from '../services/ticket-service.js'
import { SyncService } from '../services/sync-service.js'
import { rateLimitMiddleware } from '../middleware/rate-limit.js'

const tickets = new Hono()
const syncService = new SyncService()

tickets.post('/', rateLimitMiddleware({ window: 60, max: 60 }), zValidator('json', CreateTicketSchema), async (c) => {
  const data = c.req.valid('json')
  const agentId = c.get('agentId')
  const service = new TicketService(agentId)

  const ticket = await service.create(data)
  return c.json(ticket, 201)
})

tickets.get('/', async (c) => {
  const state = c.req.query('state')
  const agentId = c.req.query('agent_id')
  const service = new TicketService(c.get('agentId'))

  const tickets = await service.list({
    state: state as any,
    agentId,
  })
  return c.json(tickets)
})

tickets.get('/:id', async (c) => {
  const id = c.req.param('id')
  const service = new TicketService(c.get('agentId'))

  const ticket = await service.getById(id)
  if (!ticket) {
    return c.json({ error: 'Ticket not found' }, 404)
  }
  return c.json(ticket)
})

tickets.get('/by-notion/:notionPageId', async (c) => {
  const notionPageId = c.req.param('notionPageId')
  const service = new TicketService(c.get('agentId'))

  const ticket = await service.findByNotionId(notionPageId)
  if (!ticket) {
    return c.json({ error: 'Ticket not found' }, 404)
  }
  return c.json(ticket)
})

tickets.post(
  '/:id/transition',
  rateLimitMiddleware({ window: 60, max: 120 }),
  zValidator('json', TransitionStateSchema),
  async (c) => {
    const id = c.req.param('id')
    const data = c.req.valid('json')
    const service = new TicketService(c.get('agentId'))

    await service.transitionState(id, data.to_state, data.trigger)

    // Queue Notion sync for status update
    const notionStatus = mapStateToNotionStatus(data.to_state)
    if (notionStatus) {
      await syncService.queueSync(id, 'update_status', { status: notionStatus })
    }

    return c.json({ success: true })
  }
)

tickets.post(
  '/:id/pr',
  rateLimitMiddleware({ window: 60, max: 30 }),
  zValidator('json', SetPRCreatedSchema),
  async (c) => {
    const id = c.req.param('id')
    const data = c.req.valid('json')
    const service = new TicketService(c.get('agentId'))

    await service.setPRCreated(id, data.pr_url)

    // Queue Notion syncs
    await syncService.queueSync(id, 'update_pr_url', { pr_url: data.pr_url })
    await syncService.queueSync(id, 'update_status', { status: 'In Review' })

    return c.json({ success: true })
  }
)

function mapStateToNotionStatus(state: string): string | null {
  const mapping: Record<string, string> = {
    INTAKE: 'In Progress',
    RESEARCH: 'In Progress',
    PLANNING: 'In Progress',
    IMPLEMENTATION: 'In Progress',
    BLOCKED: 'In Progress',
    PR_CREATED: 'In Review',
    DONE: 'Done',
    ABANDONED: 'Not Started',
  }
  return mapping[state] || null
}

export default tickets
```

#### Task 4.9: Health Routes

**File:** `workers/api-gateway/src/routes/health.ts`

```typescript
import { Hono } from 'hono'
import { getPool } from '../db/pool.js'

const health = new Hono()

health.get('/', async (c) => {
  try {
    const pool = getPool()
    await pool.query('SELECT 1')
    return c.json({ status: 'healthy', timestamp: new Date().toISOString() })
  } catch (error) {
    return c.json({ status: 'unhealthy', error: String(error) }, 503)
  }
})

health.get('/ready', async (c) => {
  try {
    const pool = getPool()
    await pool.query('SELECT 1')
    return c.text('OK')
  } catch {
    return c.text('Not Ready', 503)
  }
})

export default health
```

#### Task 4.10: Server Setup

**File:** `workers/api-gateway/src/server.ts`

```typescript
import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { cors } from 'hono/cors'
import { authMiddleware } from './middleware/auth.js'
import tickets from './routes/tickets.js'
import health from './routes/health.js'

const app = new Hono()

// Global middleware
app.use('*', logger())
app.use('*', cors())

// Health checks (no auth)
app.route('/v1/health', health)

// Authenticated routes
app.use('/v1/*', authMiddleware)
app.route('/v1/tickets', tickets)

// Error handling
app.onError((err, c) => {
  console.error('Unhandled error:', err)
  return c.json({ error: err.message }, 500)
})

export default app
```

#### Task 4.11: Entry Point

**File:** `workers/api-gateway/src/index.ts`

```typescript
import { serve } from '@hono/node-server'
import app from './server.js'
import { closePool } from './db/pool.js'

const port = parseInt(process.env.PORT || '8080')

console.log(`Starting API Gateway on port ${port}`)

const server = serve({
  fetch: app.fetch,
  port,
})

// Graceful shutdown
let isShuttingDown = false

async function shutdown() {
  if (isShuttingDown) return
  isShuttingDown = true

  console.log('Shutting down gracefully...')

  server.close()
  await closePool()

  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
```

#### Task 4.12: Dockerfile

**File:** `workers/api-gateway/Dockerfile`

```dockerfile
FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine

WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "dist/index.js"]
```

### Completion Checklist

- [ ] Project structure created
- [ ] All dependencies installed
- [ ] TypeScript compiles without errors
- [ ] Health endpoints respond correctly
- [ ] Ticket CRUD operations work
- [ ] State transitions validate correctly
- [ ] Rate limiting works with Redis
- [ ] Auth middleware validates API key
- [ ] Docker image builds successfully
- [ ] Unit tests pass
- [ ] Integration tests pass with local postgres

---

## WS-5: PR-Checker Worker

**Worktree:** `ws5-pr-checker`
**Branch:** `feat/pr-checker`
**Dependencies:** WS-2 (database), WS-4 (shared types)
**Estimated Time:** 4-5 hours

### Overview

Build the worker that checks GitHub PR status and handles webhooks.

### Directory Structure

```
workers/pr-checker/
├── src/
│   ├── index.ts
│   ├── handler.ts           # Pub/Sub message handler
│   ├── webhook.ts           # GitHub webhook handler
│   ├── github.ts            # GitHub API client
│   └── outbox-publisher.ts  # Publishes from outbox table
├── package.json
├── tsconfig.json
└── Dockerfile
```

### Tasks

#### Task 5.1: GitHub API Client

**File:** `workers/pr-checker/src/github.ts`

```typescript
import { Octokit } from '@octokit/rest'

let octokit: Octokit | null = null

export function getOctokit(): Octokit {
  if (!octokit) {
    octokit = new Octokit({ auth: process.env.GITHUB_TOKEN })
  }
  return octokit
}

export interface PRStatus {
  merged: boolean
  closed: boolean
  mergedAt: Date | null
}

export async function getPRStatus(repo: string, prNumber: number): Promise<PRStatus> {
  const [owner, repoName] = repo.split('/')
  const client = getOctokit()

  const { data: pr } = await client.pulls.get({
    owner,
    repo: repoName,
    pull_number: prNumber,
  })

  return {
    merged: pr.merged,
    closed: pr.state === 'closed',
    mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
  }
}
```

#### Task 5.2: PR Check Handler

**File:** `workers/pr-checker/src/handler.ts`

```typescript
import { Pool } from 'pg'
import { getPRStatus } from './github.js'

interface PRCheckRequest {
  type: 'batch' | 'single'
  ticket_id?: string
  triggered_by: 'scheduler' | 'manual' | 'webhook'
}

interface TicketWithPR {
  id: string
  notion_page_id: string
  github_repo: string
  github_pr_number: number
}

export async function handlePRCheck(pool: Pool, message: PRCheckRequest): Promise<void> {
  let tickets: TicketWithPR[]

  if (message.type === 'single' && message.ticket_id) {
    const { rows } = await pool.query<TicketWithPR>(
      `SELECT id, notion_page_id, github_repo, github_pr_number
       FROM tickets
       WHERE id = $1 AND state = 'PR_CREATED' AND github_pr_number IS NOT NULL`,
      [message.ticket_id]
    )
    tickets = rows
  } else {
    const { rows } = await pool.query<TicketWithPR>(
      `SELECT id, notion_page_id, github_repo, github_pr_number
       FROM tickets
       WHERE state = 'PR_CREATED' AND github_pr_number IS NOT NULL`
    )
    tickets = rows
  }

  console.log(`Checking ${tickets.length} tickets for PR status`)

  for (const ticket of tickets) {
    try {
      const status = await getPRStatus(ticket.github_repo, ticket.github_pr_number)

      if (status.merged) {
        await handlePRMerged(pool, ticket)
      } else if (status.closed) {
        await handlePRClosed(pool, ticket)
      }
    } catch (error) {
      console.error(`Error checking PR for ticket ${ticket.id}:`, error)
    }
  }
}

async function handlePRMerged(pool: Pool, ticket: TicketWithPR): Promise<void> {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // Transition state
    await client.query(`SELECT transition_state($1, 'DONE', 'pr_merged', 'worker:pr-checker')`, [ticket.id])

    // Write to outbox (will be published by outbox publisher)
    await client.query(
      `INSERT INTO sync_outbox (ticket_id, action, payload, idempotency_key)
       VALUES ($1, $2, $3, $4)`,
      [
        ticket.id,
        'mark_done',
        JSON.stringify({ notion_page_id: ticket.notion_page_id, status: 'Done' }),
        `done:${ticket.id}:${Date.now()}`,
      ]
    )

    await client.query('COMMIT')
    console.log(`Ticket ${ticket.id}: PR merged, queued for Notion update`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function handlePRClosed(pool: Pool, ticket: TicketWithPR): Promise<void> {
  await pool.query(`SELECT transition_state($1, 'ABANDONED', 'pr_closed', 'worker:pr-checker')`, [ticket.id])
  console.log(`Ticket ${ticket.id}: PR closed without merge, marked as abandoned`)
}
```

#### Task 5.3: GitHub Webhook Handler

**File:** `workers/pr-checker/src/webhook.ts`

```typescript
import { Pool } from 'pg'
import { PubSub } from '@google-cloud/pubsub'

const pubsub = new PubSub()

interface GitHubWebhookPayload {
  action: string
  pull_request?: {
    html_url: string
    merged: boolean
  }
}

export async function handleGitHubWebhook(
  pool: Pool,
  payload: GitHubWebhookPayload
): Promise<{ status: number; body: string }> {
  if (payload.action !== 'closed' || !payload.pull_request?.merged) {
    return { status: 200, body: 'Ignored' }
  }

  const prUrl = payload.pull_request.html_url

  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM tickets WHERE github_pr_url = $1 AND state = 'PR_CREATED'`,
    [prUrl]
  )

  if (rows.length === 0) {
    return { status: 200, body: 'No matching ticket' }
  }

  // Trigger immediate check via Pub/Sub
  await pubsub.topic('pr-check-requests').publishMessage({
    data: Buffer.from(
      JSON.stringify({
        type: 'single',
        ticket_id: rows[0].id,
        triggered_by: 'webhook',
        timestamp: new Date().toISOString(),
      })
    ),
  })

  return { status: 200, body: 'Queued for processing' }
}
```

#### Task 5.4: Outbox Publisher

**File:** `workers/pr-checker/src/outbox-publisher.ts`

```typescript
import { Pool } from 'pg'
import { PubSub } from '@google-cloud/pubsub'

const pubsub = new PubSub()

interface OutboxItem {
  id: string
  ticket_id: string
  action: string
  payload: Record<string, unknown>
  idempotency_key: string
}

export async function publishPendingOutbox(pool: Pool): Promise<number> {
  const { rows } = await pool.query<OutboxItem>(
    `SELECT id, ticket_id, action, payload, idempotency_key
     FROM sync_outbox
     WHERE published = FALSE
     ORDER BY created_at
     LIMIT 100`
  )

  if (rows.length === 0) {
    return 0
  }

  const topic = pubsub.topic('notion-sync-requests')
  let published = 0

  for (const item of rows) {
    try {
      const message = {
        ticket_id: item.ticket_id,
        action: item.action,
        payload: item.payload,
        idempotency_key: item.idempotency_key,
        retry_count: 0,
      }

      await topic.publishMessage({
        data: Buffer.from(JSON.stringify(message)),
      })

      await pool.query(`UPDATE sync_outbox SET published = TRUE, published_at = NOW() WHERE id = $1`, [item.id])

      published++
    } catch (error) {
      console.error(`Failed to publish outbox item ${item.id}:`, error)
    }
  }

  return published
}
```

#### Task 5.5: Entry Point

**File:** `workers/pr-checker/src/index.ts`

```typescript
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { Pool } from 'pg'
import { handlePRCheck } from './handler.js'
import { handleGitHubWebhook } from './webhook.js'
import { publishPendingOutbox } from './outbox-publisher.js'

const app = new Hono()
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 15,
})

// Health check
app.get('/health', async (c) => {
  try {
    await pool.query('SELECT 1')
    return c.text('OK')
  } catch {
    return c.text('Unhealthy', 503)
  }
})

// Pub/Sub push endpoint
app.post('/', async (c) => {
  const body = await c.req.json()
  const data = JSON.parse(Buffer.from(body.message.data, 'base64').toString())

  await handlePRCheck(pool, data)

  // Also publish any pending outbox items
  await publishPendingOutbox(pool)

  return c.text('OK')
})

// GitHub webhook endpoint
app.post('/webhook/github', async (c) => {
  const payload = await c.req.json()
  const result = await handleGitHubWebhook(pool, payload)
  return c.text(result.body, result.status as any)
})

// Graceful shutdown
let isShuttingDown = false
process.on('SIGTERM', async () => {
  isShuttingDown = true
  await pool.end()
  process.exit(0)
})

const port = parseInt(process.env.PORT || '8080')
console.log(`Starting PR Checker on port ${port}`)
serve({ fetch: app.fetch, port })
```

### Completion Checklist

- [ ] GitHub API client works
- [ ] Batch PR check works
- [ ] Single PR check works
- [ ] Webhook handler triggers immediate check
- [ ] Outbox publisher works
- [ ] State transitions are transactional
- [ ] Graceful shutdown implemented
- [ ] Health check endpoint works
- [ ] Unit tests pass
- [ ] Integration tests pass

---

## WS-6: Notion-Sync Worker

**Worktree:** `ws6-notion-sync`
**Branch:** `feat/notion-sync`
**Dependencies:** WS-2 (database)
**Estimated Time:** 4-5 hours

### Overview

Build the worker that syncs ticket state to Notion with rate limiting.

### Key Implementation Points

1. Rate limiting: 3 requests/second to Notion API
2. Handle 429 with Retry-After header
3. Idempotency checking
4. Logging all sync attempts

### Tasks

#### Task 6.1-6.5: Similar structure to WS-5

See architecture doc for full implementation. Key differences:

- Uses Notion SDK instead of Octokit
- Redis-based rate limiting
- Handles Notion-specific status mapping

### Completion Checklist

- [ ] Notion API client works
- [ ] Rate limiting with Redis works
- [ ] 429 handling with backoff
- [ ] Idempotency checking
- [ ] Sync logging to sync_log table
- [ ] Status mapping works correctly
- [ ] Graceful shutdown
- [ ] Unit tests pass

---

## WS-7: Retry Worker

**Worktree:** `ws7-retry-worker`
**Branch:** `feat/retry-worker`
**Dependencies:** WS-2 (database)
**Estimated Time:** 2-3 hours

### Overview

Build the worker that handles failed messages from the dead letter queue.

### Key Implementation Points

1. Exponential backoff: base 60s × 2^retry_count
2. Max 5 retries
3. Slack alerting on max retries
4. Re-publish to original topic

### Completion Checklist

- [ ] DLQ message processing works
- [ ] Exponential backoff calculated correctly
- [ ] Slack alerting works
- [ ] Re-publish to original topic works
- [ ] Max retry handling
- [ ] Idempotency checking
- [ ] Unit tests pass

---

## WS-8: Client Library Package

**Worktree:** `ws8-client-library`
**Branch:** `feat/client-library`
**Dependencies:** WS-4 (API Gateway)
**Estimated Time:** 3-4 hours

### Overview

Create the npm package that skills use to interact with the pipeline API.

### Directory Structure

```
packages/pipeline-client/
├── src/
│   ├── index.ts
│   ├── client.ts
│   ├── types.ts
│   └── errors.ts
├── package.json
├── tsconfig.json
└── README.md
```

### Tasks

#### Task 8.1: Client Implementation

**File:** `packages/pipeline-client/src/client.ts`

```typescript
export interface PipelineClientConfig {
  apiUrl: string
  agentId: string
}

export class PipelineClient {
  private baseUrl: string
  private agentId: string

  constructor(config: PipelineClientConfig) {
    this.baseUrl = config.apiUrl
    this.agentId = config.agentId
  }

  private async getToken(): Promise<string> {
    // API key fallback for local dev
    if (process.env.PIPELINE_API_KEY) {
      return process.env.PIPELINE_API_KEY
    }

    // GCP Workload Identity
    const res = await fetch(
      `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${this.baseUrl}`,
      { headers: { 'Metadata-Flavor': 'Google' } }
    )
    return res.text()
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.getToken()

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Agent-ID': this.agentId,
      },
      body: body ? JSON.stringify(body) : undefined,
    })

    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }))
      throw new PipelineAPIError(res.status, error.message)
    }

    return res.json()
  }

  async createTicket(data: CreateTicketRequest): Promise<Ticket> {
    return this.request('POST', '/v1/tickets', data)
  }

  async getTicket(id: string): Promise<Ticket> {
    return this.request('GET', `/v1/tickets/${id}`)
  }

  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-notion/${notionPageId}`)
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 404) return null
      throw e
    }
  }

  async transitionState(id: string, toState: string, trigger: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/transition`, { to_state: toState, trigger })
  }

  async setPRCreated(id: string, prUrl: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/pr`, { pr_url: prUrl })
  }

  async queueSync(id: string, action: string, payload: Record<string, unknown>): Promise<void> {
    await this.request('POST', '/v1/sync/queue', { ticket_id: id, action, payload })
  }
}

export class PipelineAPIError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
    this.name = 'PipelineAPIError'
  }
}
```

### Completion Checklist

- [ ] Package builds correctly
- [ ] All client methods work
- [ ] Error handling works
- [ ] Auth works (API key and GCP)
- [ ] Types are exported
- [ ] README documentation
- [ ] Unit tests pass

---

## WS-9: Skill Updates

**Worktree:** `ws9-skill-updates`
**Branch:** `feat/skill-api-integration`
**Dependencies:** WS-8 (client library)
**Estimated Time:** 4-6 hours

### Overview

Update all pipeline skills to use the API client instead of local file I/O.

### Skills to Update

1. **ticket-intake** - Replace `runs/` file creation with API calls
2. **pipeline-tracker** - Query API instead of reading local files
3. **metrics-dashboard** - Use API for metrics (or add new endpoint)
4. **pr-creator** - Call `setPRCreated()` API
5. **pr-merge-watcher** - Use API to query PR_CREATED tickets

### Tasks

#### Task 9.1: Update ticket-intake

Replace file-based status tracking with API calls:

```typescript
// Before:
fs.writeFileSync(`${RUNS_DIR}/${ticketId}/status.json`, JSON.stringify(status))

// After:
import { PipelineClient } from '@pipeline/client'

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL || 'https://pipeline-api.run.app',
  agentId: process.env.VM_ID || 'local-dev',
})

const ticket = await client.createTicket({
  notion_page_id: pageId,
  title: ticketData.title,
  source: 'notion',
  metadata: ticketData,
})

await client.transitionState(ticket.id, 'RESEARCH', 'intake_complete')
```

#### Task 9.2: Update pr-creator

```typescript
// After PR is created:
await client.setPRCreated(ticketId, prUrl)
```

### Completion Checklist

- [ ] ticket-intake uses API
- [ ] pipeline-tracker uses API
- [ ] metrics-dashboard uses API
- [ ] pr-creator uses API
- [ ] pr-merge-watcher uses API (or removed, since worker handles it)
- [ ] All skills tested locally
- [ ] Backward compatibility with local mode

---

## WS-10: Observability & Alerting

**Worktree:** `ws10-observability`
**Branch:** `feat/observability`
**Dependencies:** WS-4 (API Gateway)
**Estimated Time:** 3-4 hours

### Overview

Set up Grafana Cloud dashboards and Slack alerting.

### Tasks

1. Create Grafana Cloud account (free tier)
2. Configure GCP Cloud Logging export
3. Create dashboards:
   - Request latency
   - Error rates
   - Ticket state distribution
   - Sync queue depth
4. Set up Slack incoming webhook
5. Configure alerts in Grafana

### Completion Checklist

- [ ] Grafana Cloud connected
- [ ] Request latency dashboard
- [ ] Error rate dashboard
- [ ] Ticket state distribution
- [ ] Sync queue depth
- [ ] Slack webhook configured
- [ ] Alert rules created

---

## WS-11: Data Migration

**Worktree:** `ws11-data-migration`
**Branch:** `feat/data-migration`
**Dependencies:** WS-4 (API Gateway running)
**Estimated Time:** 2-3 hours

### Overview

Migrate existing `runs/` directory data to the database.

### Tasks

1. Create migration script to read all `runs/*/status.json` and `runs/*/ticket.json`
2. Map local states to new state machine
3. Insert into database via API
4. Verify migration
5. Archive `runs/` directory

### Migration Script

**File:** `scripts/migrate-runs.ts`

```typescript
import fs from 'fs'
import path from 'path'
import { PipelineClient } from '@pipeline/client'

const RUNS_DIR = process.env.RUNS_DIR || path.join(process.env.HOME!, 'repos/ticket-to-pr-pipeline/runs')

const client = new PipelineClient({
  apiUrl: process.env.PIPELINE_API_URL!,
  agentId: 'migration-script',
})

async function migrate() {
  const runDirs = fs.readdirSync(RUNS_DIR).filter((d) => fs.statSync(path.join(RUNS_DIR, d)).isDirectory())

  console.log(`Found ${runDirs.length} runs to migrate`)

  for (const dir of runDirs) {
    const ticketPath = path.join(RUNS_DIR, dir, 'ticket.json')
    const statusPath = path.join(RUNS_DIR, dir, 'status.json')

    if (!fs.existsSync(ticketPath)) continue

    const ticket = JSON.parse(fs.readFileSync(ticketPath, 'utf-8'))
    const status = fs.existsSync(statusPath) ? JSON.parse(fs.readFileSync(statusPath, 'utf-8')) : { status: 'intake' }

    // Map old status to new state
    const state = mapStatus(status.status)

    try {
      const created = await client.createTicket({
        notion_page_id: ticket.id,
        title: ticket.title,
        source: ticket.source || 'notion',
        metadata: ticket,
      })

      if (state !== 'INTAKE') {
        await client.transitionState(created.id, state, 'migration')
      }

      console.log(`✓ Migrated ${dir} -> ${created.id}`)
    } catch (error) {
      console.error(`✗ Failed to migrate ${dir}:`, error)
    }
  }
}

function mapStatus(oldStatus: string): string {
  const mapping: Record<string, string> = {
    intake: 'INTAKE',
    research: 'RESEARCH',
    planning: 'PLANNING',
    implementing: 'IMPLEMENTATION',
    'pr-created': 'PR_CREATED',
    done: 'DONE',
    blocked: 'BLOCKED',
    failed: 'FAILED',
  }
  return mapping[oldStatus] || 'INTAKE'
}

migrate().catch(console.error)
```

### Completion Checklist

- [ ] Migration script created
- [ ] Status mapping correct
- [ ] All runs migrated
- [ ] Verification queries pass
- [ ] `runs/` archived (not deleted)

---

## WS-12: Runbook & Documentation

**Worktree:** `ws12-runbook`
**Branch:** `docs/runbook`
**Dependencies:** All workstreams complete
**Estimated Time:** 2-3 hours

### Overview

Create operational documentation.

### Documents

1. **Runbook** - Common operational tasks
   - Deploying new versions
   - Rolling back
   - Rotating secrets
   - Handling alerts
   - Database maintenance
2. **Architecture Overview** - Updated README
3. **Local Development Guide** - Getting started

### Completion Checklist

- [ ] Runbook created at `docs/runbook.md`
- [ ] README updated with architecture
- [ ] Local dev guide complete
- [ ] Secret rotation procedures documented
- [ ] Rollback procedures documented
- [ ] Alert response procedures documented

---

## Execution Summary

### Parallel Execution Matrix

| Week | Workstreams            | Subagent Assignment  |
| ---- | ---------------------- | -------------------- |
| 1    | WS-1, WS-2, WS-3       | 3 parallel subagents |
| 2    | WS-4, WS-5, WS-6, WS-7 | 4 parallel subagents |
| 3    | WS-8, WS-9, WS-10      | 3 parallel subagents |
| 4    | WS-11, WS-12           | 2 parallel subagents |

### Critical Path

```
WS-1 (Infra) ──┐
               ├──▶ WS-4 (API) ──▶ WS-8 (Client) ──▶ WS-9 (Skills) ──▶ WS-12 (Docs)
WS-2 (DB) ─────┘
```

### Total Estimated Time

- **Sequential:** ~40-50 hours
- **With parallelization:** ~15-20 hours (across 2 weeks)
