import { createLogger } from '@pipeline/logger'
import type { Pool } from 'pg'
import { getPool } from '@pipeline/db'

const logger = createLogger({ service: 'cost-snapshot' })

export interface CostSummary {
  gcp: { daily: number; weekly: number; monthly: number }
  amp: { daily: number; weekly: number; monthly: number; balance: number }
  dispatch: { daily: number; weekly: number; monthly: number }
  total: { daily: number; weekly: number; monthly: number }
}

export interface CostTrend {
  date: string
  gcp: number
  amp: number
  dispatch: number
  total: number
}

export interface CostSnapshot {
  id: string
  source: 'gcp' | 'amp' | 'dispatch'
  periodStart: Date
  periodEnd: Date
  amountUsd: number
  metadata: Record<string, unknown>
  createdAt: Date
}

const COST_PER_MS = 0.01 / 60000 // $0.01/min same as skill-tracker

export class CostSnapshotService {
  private pool: Pool

  constructor(pool?: Pool) {
    this.pool = pool ?? getPool()
  }

  async getSummary(): Promise<CostSummary> {
    const now = new Date()
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    const [gcpCosts, ampCosts, dispatchCosts] = await Promise.all([
      this.getCostsBySource('gcp', dayAgo, weekAgo, monthAgo),
      this.getCostsBySource('amp', dayAgo, weekAgo, monthAgo),
      this.getDispatchCosts(dayAgo, weekAgo, monthAgo),
    ])

    // Get Amp balance from latest snapshot metadata
    const balanceResult = await this.pool.query(
      `SELECT metadata FROM cost_snapshots WHERE source = 'amp' ORDER BY created_at DESC LIMIT 1`
    )
    const ampBalance = balanceResult.rows[0]?.metadata?.balance ?? 0

    return {
      gcp: gcpCosts,
      amp: { ...ampCosts, balance: Number(ampBalance) },
      dispatch: dispatchCosts,
      total: {
        daily: gcpCosts.daily + ampCosts.daily + dispatchCosts.daily,
        weekly: gcpCosts.weekly + ampCosts.weekly + dispatchCosts.weekly,
        monthly: gcpCosts.monthly + ampCosts.monthly + dispatchCosts.monthly,
      },
    }
  }

  async getTrends(days: number = 30): Promise<CostTrend[]> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

    const result = await this.pool.query(
      `SELECT 
        date_trunc('day', period_start) as date,
        source,
        SUM(amount_usd) as total
       FROM cost_snapshots 
       WHERE period_start >= $1
       GROUP BY date_trunc('day', period_start), source
       ORDER BY date`,
      [since]
    )

    const byDate = new Map<string, CostTrend>()
    for (const row of result.rows) {
      const dateStr = new Date(row.date as string).toISOString().split('T')[0]
      if (!byDate.has(dateStr)) {
        byDate.set(dateStr, { date: dateStr, gcp: 0, amp: 0, dispatch: 0, total: 0 })
      }
      const entry = byDate.get(dateStr)!
      const amount = Number(row.total)
      const source = row.source as string
      if (source === 'gcp') entry.gcp = amount
      else if (source === 'amp') entry.amp = amount
      else if (source === 'dispatch') entry.dispatch = amount
      entry.total = entry.gcp + entry.amp + entry.dispatch
    }

    return Array.from(byDate.values())
  }

  async recordSnapshot(snapshot: Omit<CostSnapshot, 'id' | 'createdAt'>): Promise<void> {
    await this.pool.query(
      `INSERT INTO cost_snapshots (source, period_start, period_end, amount_usd, metadata) VALUES ($1, $2, $3, $4, $5)`,
      [
        snapshot.source,
        snapshot.periodStart,
        snapshot.periodEnd,
        snapshot.amountUsd,
        JSON.stringify(snapshot.metadata),
      ]
    )
    logger.info({ source: snapshot.source, amount: snapshot.amountUsd }, 'Cost snapshot recorded')
  }

  private async getCostsBySource(
    source: string,
    dayAgo: Date,
    weekAgo: Date,
    monthAgo: Date
  ): Promise<{ daily: number; weekly: number; monthly: number }> {
    const result = await this.pool.query(
      `SELECT 
        COALESCE(SUM(CASE WHEN period_start >= $2 THEN amount_usd ELSE 0 END), 0) as daily,
        COALESCE(SUM(CASE WHEN period_start >= $3 THEN amount_usd ELSE 0 END), 0) as weekly,
        COALESCE(SUM(CASE WHEN period_start >= $4 THEN amount_usd ELSE 0 END), 0) as monthly
       FROM cost_snapshots WHERE source = $1`,
      [source, dayAgo, weekAgo, monthAgo]
    )
    const row = result.rows[0] ?? {}
    return {
      daily: Number(row.daily ?? 0),
      weekly: Number(row.weekly ?? 0),
      monthly: Number(row.monthly ?? 0),
    }
  }

  private async getDispatchCosts(
    dayAgo: Date,
    weekAgo: Date,
    monthAgo: Date
  ): Promise<{ daily: number; weekly: number; monthly: number }> {
    const result = await this.pool.query(
      `SELECT 
        COALESCE(SUM(CASE WHEN created_at >= $1 THEN duration_ms ELSE 0 END), 0) as daily_ms,
        COALESCE(SUM(CASE WHEN created_at >= $2 THEN duration_ms ELSE 0 END), 0) as weekly_ms,
        COALESCE(SUM(CASE WHEN created_at >= $3 THEN duration_ms ELSE 0 END), 0) as monthly_ms
       FROM skill_executions`,
      [dayAgo, weekAgo, monthAgo]
    )
    const row = result.rows[0] ?? {}
    return {
      daily: Number(row.daily_ms ?? 0) * COST_PER_MS,
      weekly: Number(row.weekly_ms ?? 0) * COST_PER_MS,
      monthly: Number(row.monthly_ms ?? 0) * COST_PER_MS,
    }
  }
}
