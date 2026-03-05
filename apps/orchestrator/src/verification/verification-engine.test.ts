import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { VerificationEngine } from './verification-engine.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

const mockPipelineClient = {
  getTicket: vi.fn(),
}

describe('VerificationEngine', () => {
  let engine: VerificationEngine

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    engine = new VerificationEngine({ pipelineClient: mockPipelineClient })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('verifyStateTransition', () => {
    it('checks API for expected ticket state after skill completes', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })

      await engine.verify('ticket-1', 'RESEARCH')

      expect(mockPipelineClient.getTicket).toHaveBeenCalledWith('ticket-1')
    })

    it('returns success when state matches expected', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })

      const result = await engine.verify('ticket-1', 'RESEARCH')

      expect(result.success).toBe(true)
      expect(result.expectedState).toBe('RESEARCH')
      expect(result.actualState).toBe('RESEARCH')
    })

    it("returns failure when state doesn't match", async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(false)
    })

    it('includes current vs expected state in failure result', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.expectedState).toBe('RESEARCH')
      expect(result.actualState).toBe('INTAKE')
      expect(result.error).toContain('RESEARCH')
      expect(result.error).toContain('INTAKE')
    })
  })

  describe('retry logic', () => {
    it('retries API write on verification failure (1 retry)', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      await promise

      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(2)
    })

    it('succeeds if retry fixes the state', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'INTAKE' })
        .mockResolvedValueOnce({ state: 'RESEARCH' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(true)
      expect(result.retried).toBe(true)
    })

    it('escalates after retry fails', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(false)
      expect(result.retried).toBe(true)
    })

    it('includes retry count in escalation context', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.retried).toBe(true)
      expect(result.error).toBeDefined()
    })
  })

  describe('skill-specific verification', () => {
    it('after ticket-intake: verify state = RESEARCH', async () => {
      const expected = engine.getExpectedState('ticket-intake')
      expect(expected).toBe('RESEARCH')

      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })
      const result = await engine.verify('ticket-1', expected!, 'ticket-intake')
      expect(result.success).toBe(true)
    })

    it('after research-orchestrator: verify state = PLANNING', async () => {
      const expected = engine.getExpectedState('research-orchestrator')
      expect(expected).toBe('PLANNING')

      mockPipelineClient.getTicket.mockResolvedValue({ state: 'PLANNING' })
      const result = await engine.verify('ticket-1', expected!, 'research-orchestrator')
      expect(result.success).toBe(true)
    })

    it('after plan-generator: verify plan artifact exists', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PLANNING',
        metadata: {},
      })

      const result = await engine.verify('ticket-1', 'PLANNING', 'plan-generator')
      expect(result.success).toBe(false)
      expect(result.error).toContain('Plan artifact')
    })

    it('after pr-creator: verify PR URL is set in API', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PR_CREATED',
        github_pr_url: null,
      })

      const promise = engine.verify('ticket-1', 'PR_CREATED', 'pr-creator')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(false)
      expect(result.error).toContain('PR URL')
    })
  })

  describe('verification results', () => {
    it('logs verification result with correlation ID', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })
      await engine.verify('ticket-1', 'RESEARCH')

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationId: expect.stringContaining('verify-ticket-1'),
          result: expect.objectContaining({ success: true }),
        }),
        'Verification completed'
      )
    })
  })

  describe('edge cases and failure scenarios', () => {
    it('verify succeeds when expected state matches actual state exactly', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'PLANNING' })

      const result = await engine.verify('ticket-1', 'PLANNING')

      expect(result.success).toBe(true)
      expect(result.expectedState).toBe('PLANNING')
      expect(result.actualState).toBe('PLANNING')
      expect(result.retried).toBe(false)
      expect(result.error).toBeUndefined()
    })

    it('verify fails when states do not match even after retry', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'IMPLEMENTATION' })

      const promise = engine.verify('ticket-1', 'PR_CREATED')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(false)
      expect(result.expectedState).toBe('PR_CREATED')
      expect(result.actualState).toBe('IMPLEMENTATION')
      expect(result.retried).toBe(true)
    })

    it('verify with missing metadata still succeeds state check', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })

      const result = await engine.verify('ticket-1', 'RESEARCH', 'ticket-intake')

      expect(result.success).toBe(true)
    })

    it('verify retries once when initial state does not match, then succeeds', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'INTAKE' })
        .mockResolvedValueOnce({ state: 'RESEARCH' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(true)
      expect(result.retried).toBe(true)
      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(2)
    })

    it('verify retry limit is exactly 1 — calls getTicket at most twice for state mismatch', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'INTAKE' })

      const promise = engine.verify('ticket-1', 'DONE')
      await vi.advanceTimersByTimeAsync(2000)
      await promise

      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(2)
    })

    it('verify result structure contains all required fields on success', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'RESEARCH' })

      const result = await engine.verify('ticket-1', 'RESEARCH')

      expect(result).toEqual({
        success: true,
        expectedState: 'RESEARCH',
        actualState: 'RESEARCH',
        retried: false,
      })
    })

    it('verify result structure contains error field on failure', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'QUEUED' })

      const promise = engine.verify('ticket-1', 'RESEARCH')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result).toEqual({
        success: false,
        expectedState: 'RESEARCH',
        actualState: 'QUEUED',
        retried: true,
        error: 'State mismatch after retry: expected RESEARCH, got QUEUED',
      })
    })

    it('verify with all possible pipeline states succeeds when matching', async () => {
      const states = [
        'QUEUED',
        'INTAKE',
        'RESEARCH',
        'PLANNING',
        'AWAITING_APPROVAL',
        'IMPLEMENTATION',
        'QA',
        'REVIEW',
        'PR_CREATION',
        'MAINTENANCE',
        'DONE',
        'ESCALATED',
        'FAILED',
      ]

      for (const state of states) {
        mockPipelineClient.getTicket.mockResolvedValue({ state })
        const result = await engine.verify(`ticket-${state}`, state)
        expect(result.success).toBe(true)
        expect(result.actualState).toBe(state)
      }
    })

    it('verify idempotency — multiple calls with same matching state return same result', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'PLANNING' })

      const result1 = await engine.verify('ticket-1', 'PLANNING')
      const result2 = await engine.verify('ticket-1', 'PLANNING')
      const result3 = await engine.verify('ticket-1', 'PLANNING')

      expect(result1.success).toBe(true)
      expect(result2.success).toBe(true)
      expect(result3.success).toBe(true)
      expect(result1.expectedState).toBe(result2.expectedState)
      expect(result2.expectedState).toBe(result3.expectedState)
    })

    it('verify propagates error when getTicket throws', async () => {
      mockPipelineClient.getTicket.mockRejectedValue(new Error('DB connection lost'))

      await expect(engine.verify('ticket-1', 'RESEARCH')).rejects.toThrow('DB connection lost')
    })

    it('verify propagates error when getTicket throws on retry', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'INTAKE' })
        .mockRejectedValueOnce(new Error('DB timeout on retry'))

      const promise = engine.verify('ticket-1', 'RESEARCH')
      // Catch to prevent unhandled rejection warning, then re-assert
      const caught = promise.catch((e: Error) => e)
      await vi.advanceTimersByTimeAsync(2000)

      const error = await caught
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('DB timeout on retry')
    })

    it('getExpectedState returns correct mapping for all known skills', () => {
      expect(engine.getExpectedState('ticket-intake')).toBe('RESEARCH')
      expect(engine.getExpectedState('research-orchestrator')).toBe('PLANNING')
      expect(engine.getExpectedState('plan-generator')).toBe('PLANNING')
      expect(engine.getExpectedState('executing-plans')).toBe('PR_CREATED')
      expect(engine.getExpectedState('quality-gates-runner')).toBe('PR_CREATED')
      expect(engine.getExpectedState('pr-creator')).toBe('PR_CREATED')
      expect(engine.getExpectedState('reviewing-external-prs')).toBeNull()
    })

    it('getExpectedState returns null for unknown skill names', () => {
      expect(engine.getExpectedState('nonexistent-skill')).toBeNull()
      expect(engine.getExpectedState('')).toBeNull()
      expect(engine.getExpectedState('INTAKE')).toBeNull() // state name, not skill name
    })

    it('plan-generator verification fails when metadata.plan is undefined', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PLANNING',
        metadata: { someOtherField: true },
      })

      const result = await engine.verify('ticket-1', 'PLANNING', 'plan-generator')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Plan artifact not found')
      expect(result.retried).toBe(false)
    })

    it('plan-generator verification succeeds when metadata.plan exists', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PLANNING',
        metadata: { plan: { steps: ['step1'] } },
      })

      const result = await engine.verify('ticket-1', 'PLANNING', 'plan-generator')

      expect(result.success).toBe(true)
    })

    it('plan-generator verification fails when metadata is undefined', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PLANNING',
      })

      const result = await engine.verify('ticket-1', 'PLANNING', 'plan-generator')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Plan artifact not found')
    })

    it('pr-creator verification retries once when PR URL is initially missing', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'PR_CREATED', github_pr_url: null })
        .mockResolvedValueOnce({
          state: 'PR_CREATED',
          github_pr_url: 'https://github.com/owner/repo/pull/1',
        })

      const promise = engine.verify('ticket-1', 'PR_CREATED', 'pr-creator')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(true)
      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(2)
    })

    it('pr-creator verification fails after retry when PR URL still missing', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PR_CREATED',
        github_pr_url: null,
      })

      const promise = engine.verify('ticket-1', 'PR_CREATED', 'pr-creator')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(false)
      expect(result.retried).toBe(true)
      expect(result.error).toContain('PR URL not set in API')
    })

    it('pr-creator verification succeeds immediately when PR URL is present', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({
        state: 'PR_CREATED',
        github_pr_url: 'https://github.com/owner/repo/pull/5',
      })

      const result = await engine.verify('ticket-1', 'PR_CREATED', 'pr-creator')

      expect(result.success).toBe(true)
      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(1)
    })

    it('verify waits RETRY_DELAY_MS (2000ms) before retry', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'INTAKE' })
        .mockResolvedValueOnce({ state: 'RESEARCH' })

      const promise = engine.verify('ticket-1', 'RESEARCH')

      // After 1999ms, should not have retried yet
      await vi.advanceTimersByTimeAsync(1999)
      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(1)

      // After 2000ms, retry should fire
      await vi.advanceTimersByTimeAsync(1)
      const result = await promise

      expect(mockPipelineClient.getTicket).toHaveBeenCalledTimes(2)
      expect(result.success).toBe(true)
    })

    it('verify logs correlation ID containing ticket ID', async () => {
      mockPipelineClient.getTicket.mockResolvedValue({ state: 'DONE' })

      await engine.verify('my-unique-ticket', 'DONE')

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationId: expect.stringContaining('verify-my-unique-ticket'),
        }),
        'Verification completed'
      )
    })

    it('verify with state that transitions during retry returns retried=true on success', async () => {
      mockPipelineClient.getTicket
        .mockResolvedValueOnce({ state: 'QA' })
        .mockResolvedValueOnce({ state: 'PR_CREATION' })

      const promise = engine.verify('ticket-1', 'PR_CREATION')
      await vi.advanceTimersByTimeAsync(2000)
      const result = await promise

      expect(result.success).toBe(true)
      expect(result.retried).toBe(true)
      expect(result.actualState).toBe('PR_CREATION')
    })
  })
})
