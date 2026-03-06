import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  recordSkillExecution,
  getSkillStats,
  getFailurePatterns,
  getCostData,
} from './skill-tracker.js'

const mockQuery = vi.fn()

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(() => ({
    query: mockQuery,
  })),
}))

describe('SkillTracker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('recordSkillExecution', () => {
    it('records skill name, duration, success/failure', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordSkillExecution({
        skillName: 'lint-fix',
        ticketId: 'ticket-1',
        durationMs: 45_000,
        success: true,
        escalated: false,
        retryCount: 0,
        errorType: null,
      })

      expect(mockQuery).toHaveBeenCalledWith(
        'INSERT INTO skill_executions (skill_name, ticket_id, duration_ms, success, escalated, retry_count, error_type) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        ['lint-fix', 'ticket-1', 45_000, true, false, 0, null]
      )
    })

    it('records escalation events', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordSkillExecution({
        skillName: 'rebase',
        ticketId: 'ticket-2',
        durationMs: 120_000,
        success: false,
        escalated: true,
        retryCount: 2,
        errorType: 'merge_conflict',
      })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([true]) // escalated = true
      )
    })

    it('records retry count', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordSkillExecution({
        skillName: 'ci-fix',
        ticketId: 'ticket-3',
        durationMs: 180_000,
        success: true,
        escalated: false,
        retryCount: 3,
        errorType: null,
      })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([3]) // retryCount = 3
      )
    })
  })

  describe('getSkillStats', () => {
    it('returns success rate per skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'lint-fix',
            total: '10',
            avg_duration: '30000',
            successes: '8',
            escalations: '1',
            total_retries: '5',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].successRate).toBe(0.8)
    })

    it('returns average duration per skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'lint-fix',
            total: '10',
            avg_duration: '45000',
            successes: '10',
            escalations: '0',
            total_retries: '0',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].avgDurationMs).toBe(45_000)
    })

    it('returns escalation rate per skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'rebase',
            total: '20',
            avg_duration: '60000',
            successes: '15',
            escalations: '4',
            total_retries: '6',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].escalationRate).toBe(0.2)
    })

    it('returns retry rate per skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'ci-fix',
            total: '10',
            avg_duration: '90000',
            successes: '7',
            escalations: '2',
            total_retries: '15',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].retryRate).toBe(1.5)
    })

    it('filters by date range', async () => {
      const startDate = new Date('2026-03-01T00:00:00Z')
      const endDate = new Date('2026-03-31T23:59:59Z')

      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      await getSkillStats({ startDate, endDate })

      const queryCall = mockQuery.mock.calls[0]
      expect(queryCall[0]).toContain('created_at >= $1')
      expect(queryCall[0]).toContain('created_at <= $2')
      expect(queryCall[1]).toEqual([startDate, endDate])
    })
  })

  describe('getFailurePatterns', () => {
    it('groups failures by error type', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              error_type: 'lint_error',
              count: '8',
              affected_skills: ['lint-fix', 'ci-fix'],
            },
            {
              error_type: 'merge_conflict',
              count: '5',
              affected_skills: ['rebase'],
            },
          ],
          rowCount: 2,
        })
        .mockResolvedValueOnce({ rows: [{ total: '20' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns).toHaveLength(2)
      expect(patterns[0].errorType).toBe('lint_error')
      expect(patterns[1].errorType).toBe('merge_conflict')
    })

    it('returns top N failure patterns', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            { error_type: 'lint_error', count: '10', affected_skills: ['lint-fix'] },
            { error_type: 'timeout', count: '5', affected_skills: ['ci-fix'] },
          ],
          rowCount: 2,
        })
        .mockResolvedValueOnce({ rows: [{ total: '20' }], rowCount: 1 })

      const patterns = await getFailurePatterns({ topN: 2 })

      expect(patterns).toHaveLength(2)
      const queryCall = mockQuery.mock.calls[0]
      expect(queryCall[0]).toContain('LIMIT')
    })

    it('"CI fails on lint 40% of the time" pattern detection', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              error_type: 'lint_error',
              count: '8',
              affected_skills: ['ci-fix', 'lint-fix'],
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ total: '20' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns[0].errorType).toBe('lint_error')
      expect(patterns[0].percentage).toBe(0.4)
      expect(patterns[0].affectedSkills).toContain('ci-fix')
    })

    it('"rebase fails on repo X" pattern detection', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            {
              error_type: 'merge_conflict',
              count: '6',
              affected_skills: ['rebase'],
            },
          ],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ total: '12' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns[0].errorType).toBe('merge_conflict')
      expect(patterns[0].percentage).toBe(0.5)
      expect(patterns[0].affectedSkills).toContain('rebase')
    })

    it('filters by startDate when provided', async () => {
      const startDate = new Date('2026-01-01')
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ error_type: 'TIMEOUT', count: '5', affected_skills: ['lint-fix'] }],
        })
        .mockResolvedValueOnce({ rows: [{ total: '10' }] })

      await getFailurePatterns({ startDate })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('created_at >= $1'),
        expect.arrayContaining([startDate])
      )
    })

    it('filters by endDate when provided', async () => {
      const endDate = new Date('2026-03-01')
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ error_type: 'CRASH', count: '3', affected_skills: ['rebase'] }],
        })
        .mockResolvedValueOnce({ rows: [{ total: '8' }] })

      await getFailurePatterns({ endDate })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('created_at <= $1'),
        expect.arrayContaining([endDate])
      )
    })

    it('applies both startDate and endDate filters', async () => {
      const startDate = new Date('2026-01-01')
      const endDate = new Date('2026-03-01')
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ error_type: 'TIMEOUT', count: '2', affected_skills: ['research'] }],
        })
        .mockResolvedValueOnce({ rows: [{ total: '5' }] })

      await getFailurePatterns({ startDate, endDate })

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('created_at >= $1'),
        expect.arrayContaining([startDate, endDate])
      )
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('created_at <= $2'),
        expect.arrayContaining([startDate, endDate])
      )
    })
  })

  describe('getCostData', () => {
    it('estimates token usage per skill execution', async () => {
      const durationMs = 600_000 // 10 minutes
      const expectedCost = 0.1 // $0.01 * 10 minutes

      mockQuery
        .mockResolvedValueOnce({
          rows: [{ ticket_id: 'ticket-1', total_duration: durationMs.toString() }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ period: '2026-03-01T00:00:00Z', total_duration: durationMs.toString() }],
          rowCount: 1,
        })

      const costData = await getCostData()

      expect(costData.costPerTicket[0].cost).toBeCloseTo(expectedCost, 5)
    })

    it('aggregates cost per ticket', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            { ticket_id: 'ticket-1', total_duration: '600000' },
            { ticket_id: 'ticket-2', total_duration: '300000' },
          ],
          rowCount: 2,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const costData = await getCostData()

      expect(costData.costPerTicket).toHaveLength(2)
      expect(costData.costPerTicket[0].ticketId).toBe('ticket-1')
      expect(costData.costPerTicket[0].cost).toBeCloseTo(0.1, 5)
      expect(costData.costPerTicket[1].ticketId).toBe('ticket-2')
      expect(costData.costPerTicket[1].cost).toBeCloseTo(0.05, 5)
      expect(costData.totalCost).toBeCloseTo(0.15, 5)
    })

    it('aggregates cost per time period', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({
        rows: [
          { period: '2026-03-01T00:00:00Z', total_duration: '600000' },
          { period: '2026-03-02T00:00:00Z', total_duration: '1200000' },
        ],
        rowCount: 2,
      })

      const costData = await getCostData({ periodGrouping: 'day' })

      expect(costData.costPerPeriod).toHaveLength(2)
      expect(costData.costPerPeriod[0].cost).toBeCloseTo(0.1, 5)
      expect(costData.costPerPeriod[1].cost).toBeCloseTo(0.2, 5)
    })
  })

  describe('edge cases and boundary conditions', () => {
    it('records skill execution with 0ms duration', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordSkillExecution({
        skillName: 'no-op',
        ticketId: 'ticket-1',
        durationMs: 0,
        success: true,
        escalated: false,
        retryCount: 0,
        errorType: null,
      })

      expect(mockQuery).toHaveBeenCalledWith(expect.any(String), [
        'no-op',
        'ticket-1',
        0,
        true,
        false,
        0,
        null,
      ])
    })

    it('records skill execution with failure and error type', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 })

      await recordSkillExecution({
        skillName: 'ci-fix',
        ticketId: 'ticket-1',
        durationMs: 60_000,
        success: false,
        escalated: false,
        retryCount: 1,
        errorType: 'timeout',
      })

      expect(mockQuery).toHaveBeenCalledWith(expect.any(String), [
        'ci-fix',
        'ticket-1',
        60_000,
        false,
        false,
        1,
        'timeout',
      ])
    })

    it('getSkillStats returns empty array when no executions exist', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const stats = await getSkillStats()

      expect(stats).toEqual([])
    })

    it('getSkillStats tracks multiple skills simultaneously', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'lint-fix',
            total: '5',
            avg_duration: '30000',
            successes: '5',
            escalations: '0',
            total_retries: '0',
          },
          {
            skill_name: 'ci-fix',
            total: '10',
            avg_duration: '60000',
            successes: '7',
            escalations: '2',
            total_retries: '5',
          },
          {
            skill_name: 'rebase',
            total: '3',
            avg_duration: '45000',
            successes: '2',
            escalations: '1',
            total_retries: '3',
          },
        ],
        rowCount: 3,
      })

      const stats = await getSkillStats()

      expect(stats).toHaveLength(3)
      expect(stats.map((s) => s.skillName)).toEqual(['lint-fix', 'ci-fix', 'rebase'])
    })

    it('getSkillStats computes 100% success rate for all-successful skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'lint-fix',
            total: '20',
            avg_duration: '10000',
            successes: '20',
            escalations: '0',
            total_retries: '0',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].successRate).toBe(1)
      expect(stats[0].escalationRate).toBe(0)
      expect(stats[0].retryRate).toBe(0)
    })

    it('getSkillStats computes 0% success rate for all-failed skill', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'broken-skill',
            total: '5',
            avg_duration: '120000',
            successes: '0',
            escalations: '5',
            total_retries: '10',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].successRate).toBe(0)
      expect(stats[0].escalationRate).toBe(1)
      expect(stats[0].totalExecutions).toBe(5)
    })

    it('getSkillStats computes average duration correctly', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            skill_name: 'test-skill',
            total: '4',
            avg_duration: '75000',
            successes: '3',
            escalations: '0',
            total_retries: '1',
          },
        ],
        rowCount: 1,
      })

      const stats = await getSkillStats()

      expect(stats[0].avgDurationMs).toBe(75_000)
    })

    it('getFailurePatterns returns empty when no failures exist', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ total: '0' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns).toEqual([])
    })

    it('getFailurePatterns computes percentage relative to total failures', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [
            { error_type: 'timeout', count: '3', affected_skills: ['ci-fix'] },
            { error_type: 'lint_error', count: '7', affected_skills: ['lint-fix'] },
          ],
          rowCount: 2,
        })
        .mockResolvedValueOnce({ rows: [{ total: '10' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns[0].percentage).toBe(0.3) // 3/10
      expect(patterns[1].percentage).toBe(0.7) // 7/10
    })

    it('getFailurePatterns handles zero total failures without division error', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ error_type: 'weird', count: '0', affected_skills: [] }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ total: '0' }], rowCount: 1 })

      const patterns = await getFailurePatterns()

      expect(patterns[0].percentage).toBe(0)
    })

    it('getCostData returns zero cost when no executions exist', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const costData = await getCostData()

      expect(costData.totalCost).toBe(0)
      expect(costData.costPerTicket).toEqual([])
      expect(costData.costPerPeriod).toEqual([])
    })

    it('getCostData uses COST_PER_MS constant correctly ($0.01/min)', async () => {
      const oneMinuteMs = 60_000
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ ticket_id: 't1', total_duration: oneMinuteMs.toString() }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })

      const costData = await getCostData()

      // $0.01 per minute → 60_000ms should cost $0.01
      expect(costData.costPerTicket[0].cost).toBeCloseTo(0.01, 5)
      expect(costData.totalCost).toBeCloseTo(0.01, 5)
    })

    it('getCostData filters by date range', async () => {
      const startDate = new Date('2026-03-01T00:00:00Z')
      const endDate = new Date('2026-03-31T23:59:59Z')

      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })

      await getCostData({ startDate, endDate })

      const ticketQuery = mockQuery.mock.calls[0]
      expect(ticketQuery[0]).toContain('created_at >= $1')
      expect(ticketQuery[0]).toContain('created_at <= $2')
      expect(ticketQuery[1]).toEqual([startDate, endDate])
    })

    it('getCostData uses specified period grouping in query', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })

      await getCostData({ periodGrouping: 'week' })

      const periodQuery = mockQuery.mock.calls[1]
      expect(periodQuery[0]).toContain("date_trunc('week'")
    })
  })
})
