import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CostSnapshotService } from './cost-snapshot.js'

const mockQuery = vi.fn()

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(() => ({
    query: mockQuery,
  })),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}))

describe('CostSnapshotService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('constructor', () => {
    it('falls back to getPool() when no pool provided', () => {
      const service = new CostSnapshotService()
      expect(service).toBeDefined()
    })

    it('uses explicit pool when provided', () => {
      const explicitPool = { query: vi.fn() } as any
      const service = new CostSnapshotService(explicitPool)
      expect(service).toBeDefined()
    })
  })

  describe('getSummary', () => {
    it('returns zero costs when no data', async () => {
      const service = new CostSnapshotService()

      // getCostsBySource for gcp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // getCostsBySource for amp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // getDispatchCosts
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily_ms: 0, weekly_ms: 0, monthly_ms: 0 }],
        rowCount: 1,
      })
      // amp balance
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const summary = await service.getSummary()

      expect(summary.gcp).toEqual({ daily: 0, weekly: 0, monthly: 0 })
      expect(summary.amp).toEqual({ daily: 0, weekly: 0, monthly: 0, balance: 0 })
      expect(summary.dispatch).toEqual({ daily: 0, weekly: 0, monthly: 0 })
      expect(summary.total).toEqual({ daily: 0, weekly: 0, monthly: 0 })
    })

    it('aggregates GCP costs by day/week/month', async () => {
      const service = new CostSnapshotService()

      // gcp
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily: 5, weekly: 30, monthly: 100 }],
        rowCount: 1,
      })
      // amp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // dispatch
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily_ms: 0, weekly_ms: 0, monthly_ms: 0 }],
        rowCount: 1,
      })
      // amp balance
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const summary = await service.getSummary()

      expect(summary.gcp).toEqual({ daily: 5, weekly: 30, monthly: 100 })
    })

    it('computes dispatch costs from skill_executions duration', async () => {
      const service = new CostSnapshotService()
      const costPerMs = 0.01 / 60000

      // gcp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // amp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // dispatch: 60000ms = 1 min = $0.01
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily_ms: 60000, weekly_ms: 420000, monthly_ms: 1800000 }],
        rowCount: 1,
      })
      // amp balance
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const summary = await service.getSummary()

      expect(summary.dispatch.daily).toBeCloseTo(60000 * costPerMs, 5)
      expect(summary.dispatch.weekly).toBeCloseTo(420000 * costPerMs, 5)
      expect(summary.dispatch.monthly).toBeCloseTo(1800000 * costPerMs, 5)
    })

    it('returns Amp balance from latest snapshot metadata', async () => {
      const service = new CostSnapshotService()

      // gcp
      mockQuery.mockResolvedValueOnce({ rows: [{ daily: 0, weekly: 0, monthly: 0 }], rowCount: 1 })
      // amp
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily: 2, weekly: 10, monthly: 40 }],
        rowCount: 1,
      })
      // dispatch
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily_ms: 0, weekly_ms: 0, monthly_ms: 0 }],
        rowCount: 1,
      })
      // amp balance
      mockQuery.mockResolvedValueOnce({
        rows: [{ metadata: { balance: 150.75 } }],
        rowCount: 1,
      })

      const summary = await service.getSummary()

      expect(summary.amp.balance).toBe(150.75)
    })

    it('computes totals across all sources', async () => {
      const service = new CostSnapshotService()
      const costPerMs = 0.01 / 60000

      // gcp
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily: 10, weekly: 50, monthly: 200 }],
        rowCount: 1,
      })
      // amp
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily: 5, weekly: 25, monthly: 100 }],
        rowCount: 1,
      })
      // dispatch: 120000ms daily
      mockQuery.mockResolvedValueOnce({
        rows: [{ daily_ms: 120000, weekly_ms: 600000, monthly_ms: 3000000 }],
        rowCount: 1,
      })
      // amp balance
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const summary = await service.getSummary()

      expect(summary.total.daily).toBeCloseTo(10 + 5 + 120000 * costPerMs, 5)
      expect(summary.total.weekly).toBeCloseTo(50 + 25 + 600000 * costPerMs, 5)
      expect(summary.total.monthly).toBeCloseTo(200 + 100 + 3000000 * costPerMs, 5)
    })

    it('handles missing rows gracefully', async () => {
      const service = new CostSnapshotService()

      // gcp - empty rows
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })
      // amp - empty rows
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })
      // dispatch - empty rows
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })
      // amp balance
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const summary = await service.getSummary()

      expect(summary.gcp).toEqual({ daily: 0, weekly: 0, monthly: 0 })
      expect(summary.amp).toEqual({ daily: 0, weekly: 0, monthly: 0, balance: 0 })
      expect(summary.dispatch).toEqual({ daily: 0, weekly: 0, monthly: 0 })
    })
  })

  describe('getTrends', () => {
    it('returns empty array when no data', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const trends = await service.getTrends()

      expect(trends).toEqual([])
    })

    it('returns daily cost breakdowns by source', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({
        rows: [
          { date: '2026-03-01T00:00:00.000Z', source: 'gcp', total: 10 },
          { date: '2026-03-01T00:00:00.000Z', source: 'amp', total: 5 },
          { date: '2026-03-02T00:00:00.000Z', source: 'gcp', total: 12 },
        ],
        rowCount: 3,
      })

      const trends = await service.getTrends(7)

      expect(trends).toHaveLength(2)
      expect(trends[0].date).toBe('2026-03-01')
      expect(trends[0].gcp).toBe(10)
      expect(trends[0].amp).toBe(5)
      expect(trends[0].total).toBe(15)
      expect(trends[1].date).toBe('2026-03-02')
      expect(trends[1].gcp).toBe(12)
      expect(trends[1].total).toBe(12)
    })

    it('groups multiple snapshots per day correctly', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({
        rows: [
          { date: '2026-03-01T00:00:00.000Z', source: 'gcp', total: 8 },
          { date: '2026-03-01T00:00:00.000Z', source: 'amp', total: 3 },
          { date: '2026-03-01T00:00:00.000Z', source: 'dispatch', total: 2 },
        ],
        rowCount: 3,
      })

      const trends = await service.getTrends()

      expect(trends).toHaveLength(1)
      expect(trends[0].gcp).toBe(8)
      expect(trends[0].amp).toBe(3)
      expect(trends[0].dispatch).toBe(2)
      expect(trends[0].total).toBe(13)
    })

    it('passes since date to query based on days parameter', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      await service.getTrends(14)

      expect(mockQuery).toHaveBeenCalledWith(expect.any(String), [expect.any(Date)])
    })
  })

  describe('recordSnapshot', () => {
    it('inserts into DB', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      const periodStart = new Date('2026-03-01T00:00:00Z')
      const periodEnd = new Date('2026-03-01T23:59:59Z')

      await service.recordSnapshot({
        source: 'gcp',
        periodStart,
        periodEnd,
        amountUsd: 12.5,
        metadata: { project: 'my-project' },
      })

      expect(mockQuery).toHaveBeenCalledWith(
        `INSERT INTO cost_snapshots (source, period_start, period_end, amount_usd, metadata) VALUES ($1, $2, $3, $4, $5)`,
        ['gcp', periodStart, periodEnd, 12.5, JSON.stringify({ project: 'my-project' })]
      )
    })

    it('records amp snapshot with balance in metadata', async () => {
      const service = new CostSnapshotService()
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await service.recordSnapshot({
        source: 'amp',
        periodStart: new Date('2026-03-01T00:00:00Z'),
        periodEnd: new Date('2026-03-01T23:59:59Z'),
        amountUsd: 8.0,
        metadata: { balance: 142.0 },
      })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['amp', 8.0, JSON.stringify({ balance: 142.0 })])
      )
    })
  })
})
