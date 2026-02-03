import { Storage, type Bucket } from '@google-cloud/storage'

export interface MetricsSummary {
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

export interface PersistedMetricsEntry {
  date: string
  agentId: string
  vmId?: string
  metrics: MetricsSummary
}

export interface MetricsStorageConfig {
  bucketName: string
  agentId: string
  vmId?: string
  storage?: Storage
}

export class MetricsStorage {
  private _bucket: Bucket
  private agentId: string
  private vmId?: string

  constructor(config: MetricsStorageConfig) {
    const storage = config.storage ?? new Storage()
    this._bucket = storage.bucket(config.bucketName)
    this.agentId = config.agentId
    this.vmId = config.vmId
  }

  private get bucket() {
    return this._bucket
  }

  private formatDate(date: Date): string {
    return date.toISOString().split('T')[0]
  }

  private getDailyPath(date: Date): string {
    const dateStr = this.formatDate(date)
    const [year, month] = dateStr.split('-')
    return `daily/${year}/${month}/${dateStr}-${this.agentId}.jsonl`
  }

  async writeDaily(metrics: MetricsSummary): Promise<void> {
    const date = new Date()
    const path = this.getDailyPath(date)

    const entry: PersistedMetricsEntry = {
      date: this.formatDate(date),
      agentId: this.agentId,
      vmId: this.vmId,
      metrics,
    }

    const file = this.bucket.file(path)
    const content = JSON.stringify(entry) + '\n'

    await file.save(content, {
      contentType: 'application/x-ndjson',
      resumable: false,
    })
  }

  async readRange(from: Date, to: Date): Promise<PersistedMetricsEntry[]> {
    const entries: PersistedMetricsEntry[] = []
    const current = new Date(from)

    while (current <= to) {
      const dateStr = this.formatDate(current)
      const [year, month] = dateStr.split('-')
      const prefix = `daily/${year}/${month}/${dateStr}-`

      const [files] = await this.bucket.getFiles({ prefix })

      for (const file of files) {
        try {
          const [content] = await file.download()
          const lines = content.toString().trim().split('\n')
          for (const line of lines) {
            if (line) {
              entries.push(JSON.parse(line) as PersistedMetricsEntry)
            }
          }
        } catch {
          // File may not exist or be unreadable, skip
        }
      }

      current.setDate(current.getDate() + 1)
    }

    return entries
  }

  async getLatestSummary(): Promise<PersistedMetricsEntry | null> {
    const file = this.bucket.file('latest/summary.json')

    try {
      const [exists] = await file.exists()
      if (!exists) {
        return null
      }

      const [content] = await file.download()
      return JSON.parse(content.toString()) as PersistedMetricsEntry
    } catch {
      return null
    }
  }

  async writeLatestSummary(metrics: MetricsSummary): Promise<void> {
    const file = this.bucket.file('latest/summary.json')

    const entry: PersistedMetricsEntry = {
      date: this.formatDate(new Date()),
      agentId: this.agentId,
      vmId: this.vmId,
      metrics,
    }

    await file.save(JSON.stringify(entry, null, 2), {
      contentType: 'application/json',
      resumable: false,
    })
  }
}
