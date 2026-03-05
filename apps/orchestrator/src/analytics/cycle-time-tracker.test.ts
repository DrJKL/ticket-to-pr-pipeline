import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  recordPhaseStart,
  recordPhaseEnd,
  getCycleTime,
  getAggregateStats,
} from './cycle-time-tracker.js'
import type { Phase } from './cycle-time-tracker.js'

const mockQuery = vi.fn()

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(() => ({
    query: mockQuery,
  })),
}))

describe('CycleTimeTracker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('recordPhaseStart', () => {
    it('records start timestamp for phase', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordPhaseStart('ticket-1', 'intake')

      expect(mockQuery).toHaveBeenCalledWith(
        'INSERT INTO cycle_time_phases (ticket_id, phase, started_at) VALUES ($1, $2, $3)',
        ['ticket-1', 'intake', expect.any(Date)]
      )
    })

    it('phases: intake, research, planning, implementation, review, merge', async () => {
      const phases: Phase[] = [
        'intake',
        'research',
        'planning',
        'implementation',
        'review',
        'merge',
      ]

      for (const phase of phases) {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })
        await recordPhaseStart('ticket-1', phase)
      }

      expect(mockQuery).toHaveBeenCalledTimes(phases.length)
      for (let i = 0; i < phases.length; i++) {
        expect(mockQuery).toHaveBeenNthCalledWith(
          i + 1,
          expect.any(String),
          expect.arrayContaining([phases[i]])
        )
      }
    })
  })

  describe('recordPhaseEnd', () => {
    it('records end timestamp for phase', async () => {
      const startedAt = new Date('2026-03-01T10:00:00Z')
      mockQuery
        .mockResolvedValueOnce({ rows: [{ started_at: startedAt }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordPhaseEnd('ticket-1', 'intake')

      expect(mockQuery).toHaveBeenCalledTimes(2)
      expect(mockQuery).toHaveBeenNthCalledWith(
        2,
        'UPDATE cycle_time_phases SET completed_at = $1, duration_ms = $2 WHERE ticket_id = $3 AND phase = $4',
        [expect.any(Date), expect.any(Number), 'ticket-1', 'intake']
      )
    })

    it('calculates duration in minutes', async () => {
      const startedAt = new Date('2026-03-01T10:00:00Z')

      mockQuery
        .mockResolvedValueOnce({ rows: [{ started_at: startedAt }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordPhaseEnd('ticket-1', 'intake')

      const updateCall = mockQuery.mock.calls[1]
      const durationMs = updateCall[1][1] as number
      expect(durationMs).toBeGreaterThan(0)
      const durationMinutes = durationMs / 60_000
      expect(durationMinutes).toBeGreaterThanOrEqual(0)
    })
  })

  describe('getCycleTime', () => {
    it('returns total cycle time (ticket created → PR merged)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 'ticket-1',
            phase: 'intake',
            started_at: '2026-03-01T10:00:00Z',
            completed_at: '2026-03-01T10:05:00Z',
            duration_ms: 300_000,
          },
          {
            ticket_id: 'ticket-1',
            phase: 'research',
            started_at: '2026-03-01T10:05:00Z',
            completed_at: '2026-03-01T10:20:00Z',
            duration_ms: 900_000,
          },
          {
            ticket_id: 'ticket-1',
            phase: 'merge',
            started_at: '2026-03-01T10:20:00Z',
            completed_at: '2026-03-01T10:25:00Z',
            duration_ms: 300_000,
          },
        ],
        rowCount: 3,
      })

      const result = await getCycleTime('ticket-1')

      expect(result.totalMs).toBe(1_500_000)
      expect(result.phases).toHaveLength(3)
    })

    it('returns breakdown by phase', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 'ticket-1',
            phase: 'intake',
            started_at: '2026-03-01T10:00:00Z',
            completed_at: '2026-03-01T10:05:00Z',
            duration_ms: 300_000,
          },
          {
            ticket_id: 'ticket-1',
            phase: 'implementation',
            started_at: '2026-03-01T10:05:00Z',
            completed_at: '2026-03-01T10:35:00Z',
            duration_ms: 1_800_000,
          },
        ],
        rowCount: 2,
      })

      const result = await getCycleTime('ticket-1')

      expect(result.phases[0].phase).toBe('intake')
      expect(result.phases[0].durationMs).toBe(300_000)
      expect(result.phases[1].phase).toBe('implementation')
      expect(result.phases[1].durationMs).toBe(1_800_000)
    })

    it('handles in-progress tickets (partial breakdown)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            ticket_id: 'ticket-1',
            phase: 'intake',
            started_at: '2026-03-01T10:00:00Z',
            completed_at: '2026-03-01T10:05:00Z',
            duration_ms: 300_000,
          },
          {
            ticket_id: 'ticket-1',
            phase: 'research',
            started_at: '2026-03-01T10:05:00Z',
            completed_at: null,
            duration_ms: null,
          },
        ],
        rowCount: 2,
      })

      const result = await getCycleTime('ticket-1')

      expect(result.totalMs).toBe(300_000)
      expect(result.phases).toHaveLength(2)
      expect(result.phases[1].completedAt).toBeNull()
      expect(result.phases[1].durationMs).toBeNull()
    })
  })

  describe('getAggregateStats', () => {
    it('returns average cycle time across tickets', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          { ticket_id: 'ticket-1', total_ms: 600_000 },
          { ticket_id: 'ticket-2', total_ms: 1_200_000 },
          { ticket_id: 'ticket-3', total_ms: 900_000 },
        ],
        rowCount: 3,
      })

      const stats = await getAggregateStats()

      expect(stats.averageMs).toBe(900_000)
      expect(stats.count).toBe(3)
    })

    it('returns median cycle time', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          { ticket_id: 'ticket-1', total_ms: 600_000 },
          { ticket_id: 'ticket-2', total_ms: 900_000 },
          { ticket_id: 'ticket-3', total_ms: 1_200_000 },
        ],
        rowCount: 3,
      })

      const stats = await getAggregateStats()

      expect(stats.medianMs).toBe(900_000)
    })

    it('returns p90 cycle time', async () => {
      const rows = Array.from({ length: 10 }, (_, i) => ({
        ticket_id: `ticket-${i + 1}`,
        total_ms: (i + 1) * 100_000,
      }))

      mockQuery.mockResolvedValueOnce({ rows, rowCount: 10 })

      const stats = await getAggregateStats()

      expect(stats.p90Ms).toBe(900_000)
    })

    it('filters by date range', async () => {
      const startDate = new Date('2026-03-01T00:00:00Z')
      const endDate = new Date('2026-03-31T23:59:59Z')

      mockQuery.mockResolvedValueOnce({
        rows: [{ ticket_id: 'ticket-1', total_ms: 600_000 }],
        rowCount: 1,
      })

      await getAggregateStats({ startDate, endDate })

      const queryCall = mockQuery.mock.calls[0]
      expect(queryCall[0]).toContain('started_at >= $1')
      expect(queryCall[0]).toContain('started_at <= $2')
      expect(queryCall[1]).toEqual([startDate, endDate])
    })

    it('filters by source (notion vs github)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ ticket_id: 'ticket-1', total_ms: 600_000 }],
        rowCount: 1,
      })

      await getAggregateStats({ source: 'notion' })

      const queryCall = mockQuery.mock.calls[0]
      expect(queryCall[0]).toContain('source = $1')
      expect(queryCall[1]).toEqual(['notion'])
    })
  })
})
