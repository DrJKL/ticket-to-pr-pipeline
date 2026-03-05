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
          rows: [
            { period: '2026-03-01T00:00:00Z', total_duration: durationMs.toString() },
          ],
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
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({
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
})
