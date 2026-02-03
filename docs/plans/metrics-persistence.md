# Metrics Persistence Implementation Plan

## Overview

Store pipeline metrics in Cloud Storage for cross-machine trend analysis and historical reporting.

### Value Proposition

| Current State                                  | Target State                             |
| ---------------------------------------------- | ---------------------------------------- |
| Metrics saved to local `metrics-history.jsonl` | Metrics persisted to GCS bucket          |
| Lost when machine is reimaged/changed          | Available across all agents and machines |
| No trend analysis beyond single machine        | Historical trend analysis across fleet   |
| Manual aggregation required                    | Unified metrics dashboard from any agent |

### GCP Project

- **Project ID:** `ticket-pipeline-486202`
- **Region:** `us-central1` (aligned with existing infrastructure)

---

## Current Metrics Format

From [skills/metrics-dashboard/SKILL.md](/home/cbyrne/repos/ticket-to-pr-pipeline/skills/metrics-dashboard/SKILL.md), metrics are calculated client-side and stored as:

### metrics-history.jsonl Schema

```jsonl
{
  "date": "2026-02-03",
  "metrics": {
    "generatedAt": "2026-02-03T12:00:00Z",
    "period": "30d",
    "total": 45,
    "completed": 39,
    "failed": 4,
    "inProgress": 2,
    "successRate": 90.7,
    "avgCycleTimeHours": 2.3,
    "minCycleTimeHours": 0.5,
    "maxCycleTimeHours": 8.2
  }
}
```

### Metrics Summary (metrics-summary.json)

```typescript
interface MetricsSummary {
  generatedAt: string // ISO 8601 timestamp
  period: string // e.g., "30d"
  total: number // Total tickets processed
  completed: number // Successfully completed
  failed: number // Failed tickets
  inProgress: number // Currently in progress
  successRate: number // Percentage (0-100)
  avgCycleTimeHours: number
  minCycleTimeHours: number
  maxCycleTimeHours: number
}
```

### Extended Schema for Persistence

Add agent/source metadata:

```typescript
interface PersistedMetricsEntry {
  date: string // YYYY-MM-DD
  agentId: string // Agent that generated metrics
  vmId?: string // VM identifier (for fleet tracking)
  metrics: MetricsSummary
}
```

---

## Cloud Storage Bucket Design

### Bucket Configuration

| Property          | Value                           | Rationale                      |
| ----------------- | ------------------------------- | ------------------------------ |
| **Name**          | `ticket-pipeline-metrics-{env}` | Environment-specific isolation |
| **Location**      | `us-central1`                   | Same region as Cloud Run/SQL   |
| **Storage Class** | `STANDARD`                      | Frequent reads for dashboard   |
| **Public Access** | Disabled                        | Internal use only              |
| **Uniform IAM**   | Enabled                         | Simplified access control      |

### Object Path Structure

```
gs://ticket-pipeline-metrics-{env}/
├── daily/
│   ├── 2026/
│   │   ├── 01/
│   │   │   ├── 2026-01-15-agent-001.jsonl
│   │   │   ├── 2026-01-15-agent-002.jsonl
│   │   │   └── 2026-01-15-aggregated.json
│   │   └── 02/
│   │       └── ...
├── weekly/
│   └── 2026-W05-aggregated.json
├── monthly/
│   └── 2026-01-aggregated.json
└── latest/
    ├── all-agents.jsonl          # Rolling 90-day window
    └── summary.json              # Current aggregate
```

**Path Pattern:** `daily/{YYYY}/{MM}/{YYYY-MM-DD}-{agentId}.jsonl`

---

## Data Retention Policy

| Data Type          | Retention | Storage Class | Rationale              |
| ------------------ | --------- | ------------- | ---------------------- |
| Daily raw metrics  | 90 days   | STANDARD      | Active analysis window |
| Weekly aggregates  | 1 year    | NEARLINE      | Monthly trend reports  |
| Monthly aggregates | 3 years   | COLDLINE      | Annual reviews         |

### Lifecycle Rules

```hcl
lifecycle_rule {
  condition {
    age = 90
    matches_prefix = ["daily/"]
  }
  action {
    type = "Delete"
  }
}

lifecycle_rule {
  condition {
    age = 365
    matches_prefix = ["weekly/"]
  }
  action {
    type          = "SetStorageClass"
    storage_class = "COLDLINE"
  }
}

lifecycle_rule {
  condition {
    age = 730
    matches_prefix = ["weekly/"]
  }
  action {
    type = "Delete"
  }
}

lifecycle_rule {
  condition {
    age = 1095
    matches_prefix = ["monthly/"]
  }
  action {
    type = "Delete"
  }
}
```

---

## Implementation Tasks

### Phase 1: Infrastructure (Terraform)

#### Task 1.1: Create storage.tf

**File:** `terraform/storage.tf`

```hcl
# Cloud Storage bucket for metrics persistence
resource "google_storage_bucket" "metrics" {
  name          = "ticket-pipeline-metrics-${local.env_suffix}"
  project       = var.project_id
  location      = var.region
  storage_class = "STANDARD"

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  labels = local.labels

  # Soft delete for recovery
  soft_delete_policy {
    retention_duration_seconds = 604800 # 7 days
  }

  # Daily metrics: delete after 90 days
  lifecycle_rule {
    condition {
      age            = 90
      matches_prefix = ["daily/"]
    }
    action {
      type = "Delete"
    }
  }

  # Weekly aggregates: move to COLDLINE after 1 year
  lifecycle_rule {
    condition {
      age            = 365
      matches_prefix = ["weekly/"]
    }
    action {
      type          = "SetStorageClass"
      storage_class = "COLDLINE"
    }
  }

  # Weekly aggregates: delete after 2 years
  lifecycle_rule {
    condition {
      age            = 730
      matches_prefix = ["weekly/"]
    }
    action {
      type = "Delete"
    }
  }

  # Monthly aggregates: delete after 3 years
  lifecycle_rule {
    condition {
      age            = 1095
      matches_prefix = ["monthly/"]
    }
    action {
      type = "Delete"
    }
  }
}

# Output bucket name for client configuration
output "metrics_bucket_name" {
  value       = google_storage_bucket.metrics.name
  description = "Cloud Storage bucket for metrics persistence"
}
```

#### Task 1.2: Add IAM Bindings

**File:** `terraform/iam.tf` (append)

```hcl
# Service account for metrics operations
resource "google_service_account" "metrics_writer" {
  account_id   = "metrics-writer-${local.env_suffix}"
  display_name = "Metrics Writer Service Account"
  description  = "Service account for writing metrics to Cloud Storage"
}

# Grant objectCreator to metrics writer (append-only)
resource "google_storage_bucket_iam_member" "metrics_writer" {
  bucket = google_storage_bucket.metrics.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.metrics_writer.email}"
}

# Grant objectViewer for reading metrics (dashboard)
resource "google_storage_bucket_iam_member" "metrics_reader" {
  bucket = google_storage_bucket.metrics.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.pipeline_api.email}"
}

# Pipeline API also needs to write aggregated metrics
resource "google_storage_bucket_iam_member" "pipeline_api_metrics_writer" {
  bucket = google_storage_bucket.metrics.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.pipeline_api.email}"
}
```

#### Task 1.3: Add Variables

**File:** `terraform/variables.tf` (append)

```hcl
variable "metrics_retention_days" {
  description = "Days to retain daily metrics in STANDARD storage"
  type        = number
  default     = 90
}
```

#### Task 1.4: Add Outputs

**File:** `terraform/outputs.tf` (append)

```hcl
output "metrics_bucket_url" {
  value       = "gs://${google_storage_bucket.metrics.name}"
  description = "Cloud Storage URL for metrics bucket"
}

output "metrics_writer_service_account" {
  value       = google_service_account.metrics_writer.email
  description = "Service account email for metrics writing"
}
```

---

### Phase 2: Client Library

#### Task 2.1: Add GCS Dependency

**File:** `packages/pipeline-client/package.json`

```json
{
  "dependencies": {
    "@google-cloud/storage": "^7.0.0"
  }
}
```

#### Task 2.2: Create MetricsStorage Class

**File:** `packages/pipeline-client/src/metrics-storage.ts`

```typescript
import { Storage } from '@google-cloud/storage'

export interface MetricsEntry {
  date: string
  agentId: string
  vmId?: string
  metrics: {
    generatedAt: string
    period: string
    total: number
    completed: number
    failed: number
    inProgress: number
    successRate: number
    avgCycleTimeHours: number
    minCycleTimeHours: number
    maxCycleTimeHours: number
  }
}

export interface MetricsStorageConfig {
  bucketName: string
  agentId: string
  vmId?: string
}

export class MetricsStorage {
  private storage: Storage
  private bucket: string
  private agentId: string
  private vmId?: string

  constructor(config: MetricsStorageConfig) {
    this.storage = new Storage()
    this.bucket = config.bucketName
    this.agentId = config.agentId
    this.vmId = config.vmId
  }

  /**
   * Write daily metrics to Cloud Storage
   */
  async writeDaily(metrics: MetricsEntry['metrics']): Promise<string> {
    const date = new Date().toISOString().split('T')[0]
    const [year, month] = date.split('-')

    const entry: MetricsEntry = {
      date,
      agentId: this.agentId,
      vmId: this.vmId,
      metrics,
    }

    const path = `daily/${year}/${month}/${date}-${this.agentId}.jsonl`
    const file = this.storage.bucket(this.bucket).file(path)

    // Append to existing file or create new
    const content = JSON.stringify(entry) + '\n'

    await file.save(content, {
      contentType: 'application/x-ndjson',
      metadata: {
        agentId: this.agentId,
        date,
      },
    })

    return `gs://${this.bucket}/${path}`
  }

  /**
   * Read metrics for a date range
   */
  async readRange(from: Date, to: Date): Promise<MetricsEntry[]> {
    const entries: MetricsEntry[] = []

    // List files in date range
    const [files] = await this.storage.bucket(this.bucket).getFiles({
      prefix: 'daily/',
    })

    for (const file of files) {
      const match = file.name.match(/daily\/(\d{4})\/(\d{2})\/(\d{4}-\d{2}-\d{2})/)
      if (!match) continue

      const fileDate = new Date(match[3])
      if (fileDate >= from && fileDate <= to) {
        const [content] = await file.download()
        const lines = content.toString().trim().split('\n')
        for (const line of lines) {
          if (line) entries.push(JSON.parse(line))
        }
      }
    }

    return entries
  }

  /**
   * Get latest aggregated metrics
   */
  async getLatestSummary(): Promise<MetricsEntry['metrics'] | null> {
    try {
      const file = this.storage.bucket(this.bucket).file('latest/summary.json')
      const [content] = await file.download()
      return JSON.parse(content.toString())
    } catch {
      return null
    }
  }

  /**
   * Write aggregated summary
   */
  async writeSummary(metrics: MetricsEntry['metrics']): Promise<void> {
    const file = this.storage.bucket(this.bucket).file('latest/summary.json')
    await file.save(JSON.stringify(metrics, null, 2), {
      contentType: 'application/json',
    })
  }
}
```

#### Task 2.3: Export from Package

**File:** `packages/pipeline-client/src/index.ts` (append)

```typescript
export { MetricsStorage, type MetricsEntry, type MetricsStorageConfig } from './metrics-storage'
```

---

### Phase 3: Skill Update

#### Task 3.1: Update metrics-dashboard Skill

**File:** `skills/metrics-dashboard/SKILL.md` (update Save Dashboard section)

````markdown
### 4. Save Dashboard

```typescript
import { writeFileSync, appendFileSync } from 'fs'
import { MetricsStorage } from '@pipeline/client'

// Local save (unchanged)
writeFileSync('metrics-dashboard.md', dashboardMarkdown)
writeFileSync('metrics-summary.json', JSON.stringify(summary, null, 2))
appendFileSync(
  'metrics-history.jsonl',
  JSON.stringify({
    date: new Date().toISOString().split('T')[0],
    metrics: summary,
  }) + '\n'
)

// Cloud Storage persistence (if configured)
if (process.env.METRICS_BUCKET) {
  const storage = new MetricsStorage({
    bucketName: process.env.METRICS_BUCKET,
    agentId: process.env.AGENT_ID ?? 'unknown',
    vmId: process.env.VM_ID,
  })

  await storage.writeDaily(summary)
  console.log(`Metrics persisted to gs://${process.env.METRICS_BUCKET}`)
}
```
````

### Environment Variables

| Variable         | Required | Description                              |
| ---------------- | -------- | ---------------------------------------- |
| `METRICS_BUCKET` | No       | GCS bucket name for persistence          |
| `AGENT_ID`       | No       | Agent identifier (defaults to 'unknown') |
| `VM_ID`          | No       | VM identifier for fleet tracking         |

````

---

### Phase 4: API Endpoints (Optional)

#### Task 4.1: Add Metrics Endpoints to Pipeline API

**File:** `apps/pipeline-api/src/routes/metrics.ts`

```typescript
import { Hono } from 'hono';
import { MetricsStorage } from '@pipeline/client';

const metrics = new Hono();

// GET /api/metrics/summary - Latest aggregate metrics
metrics.get('/summary', async (c) => {
  const storage = new MetricsStorage({
    bucketName: process.env.METRICS_BUCKET!,
    agentId: 'api',
  });

  const summary = await storage.getLatestSummary();
  if (!summary) {
    return c.json({ error: 'No metrics available' }, 404);
  }
  return c.json(summary);
});

// GET /api/metrics?from=YYYY-MM-DD&to=YYYY-MM-DD
metrics.get('/', async (c) => {
  const from = c.req.query('from');
  const to = c.req.query('to');

  const storage = new MetricsStorage({
    bucketName: process.env.METRICS_BUCKET!,
    agentId: 'api',
  });

  const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = to ? new Date(to) : new Date();

  const entries = await storage.readRange(fromDate, toDate);
  return c.json({ entries, count: entries.length });
});

export { metrics };
````

---

## Access Patterns

### Write Pattern (Agents)

```typescript
// Each agent writes its daily metrics
const storage = new MetricsStorage({
  bucketName: 'ticket-pipeline-metrics-prod',
  agentId: 'agent-001',
  vmId: 'vm-us-central1-a',
})

await storage.writeDaily(todayMetrics)
```

### Read Pattern (Dashboard)

```typescript
// Query metrics for trend analysis
const entries = await storage.readRange(new Date('2026-01-01'), new Date('2026-01-31'))

// Group by agent
const byAgent = entries.reduce((acc, e) => {
  acc[e.agentId] = acc[e.agentId] ?? []
  acc[e.agentId].push(e)
  return acc
}, {})
```

### Aggregation Pattern (Scheduled)

```typescript
// Weekly aggregation job (Cloud Scheduler)
const entries = await storage.readRange(weekStart, weekEnd)

const aggregate = {
  totalTickets: entries.reduce((sum, e) => sum + e.metrics.total, 0),
  avgSuccessRate: entries.reduce((sum, e) => sum + e.metrics.successRate, 0) / entries.length,
  // ... other aggregations
}

await bucket.file(`weekly/${weekId}-aggregated.json`).save(JSON.stringify(aggregate))
```

---

## Cost Considerations

### Storage Costs (us-central1)

| Storage Class | Price/GB/month | Expected Usage | Monthly Cost |
| ------------- | -------------- | -------------- | ------------ |
| STANDARD      | $0.020         | ~100 MB daily  | ~$0.002      |
| NEARLINE      | $0.010         | ~50 MB weekly  | ~$0.0005     |
| COLDLINE      | $0.004         | ~20 MB monthly | ~$0.0001     |

**Estimated Monthly Cost:** < $1/month

### Operations Costs

| Operation        | Price per 10,000 | Expected Volume | Monthly Cost |
| ---------------- | ---------------- | --------------- | ------------ |
| Class A (writes) | $0.05            | ~1,000/month    | ~$0.005      |
| Class B (reads)  | $0.004           | ~5,000/month    | ~$0.002      |

**Total Estimated Cost:** < $1/month

### Cost Optimization

1. **Lifecycle rules** auto-delete/archive old data
2. **NEARLINE** for weekly aggregates (infrequent access)
3. **COLDLINE** for monthly aggregates (rare access)
4. **Aggregation** reduces read operations on raw data

---

## Migration Path

### Step 1: Deploy Infrastructure

```bash
cd terraform
terraform plan -var-file=environments/prod.tfvars
terraform apply -var-file=environments/prod.tfvars
```

### Step 2: Update Client Library

```bash
cd packages/pipeline-client
pnpm add @google-cloud/storage
# Implement MetricsStorage class
pnpm build
```

### Step 3: Update Skills

Update `skills/metrics-dashboard/SKILL.md` with Cloud Storage integration.

### Step 4: Backfill Historical Data (Optional)

```bash
# One-time migration of existing metrics-history.jsonl
gsutil cp runs/metrics-history.jsonl gs://ticket-pipeline-metrics-prod/daily/backfill/
```

### Step 5: Verify

```bash
# Check bucket contents
gsutil ls -la gs://ticket-pipeline-metrics-prod/daily/

# Verify metrics are being written
gsutil cat gs://ticket-pipeline-metrics-prod/latest/summary.json
```

---

## Rollback Plan

1. **Terraform:** `terraform destroy -target=google_storage_bucket.metrics`
2. **Client:** Remove `@google-cloud/storage` dependency, revert skill changes
3. **Fallback:** Local `metrics-history.jsonl` continues to work independently

---

## Success Criteria

- [ ] GCS bucket created with lifecycle rules
- [ ] IAM bindings allow agents to write, API to read/write
- [ ] MetricsStorage class implemented and tested
- [ ] metrics-dashboard skill writes to GCS when configured
- [ ] Historical data queryable via API endpoints
- [ ] Cost remains under $5/month

---

## Dependencies

| Dependency             | Status      | Notes                  |
| ---------------------- | ----------- | ---------------------- |
| Terraform 1.0+         | ✅ Existing | Already in use         |
| google provider ~> 5.0 | ✅ Existing | Already configured     |
| @google-cloud/storage  | ❌ New      | Add to pipeline-client |
| Service account IAM    | ❌ New      | Create via Terraform   |

---

## Timeline Estimate

| Phase                   | Duration  | Parallelizable   |
| ----------------------- | --------- | ---------------- |
| Phase 1: Terraform      | 1-2 hours | No               |
| Phase 2: Client Library | 2-3 hours | After Phase 1    |
| Phase 3: Skill Update   | 1 hour    | After Phase 2    |
| Phase 4: API Endpoints  | 2 hours   | After Phase 2    |
| Testing & Verification  | 1 hour    | After all phases |

**Total:** 6-8 hours
