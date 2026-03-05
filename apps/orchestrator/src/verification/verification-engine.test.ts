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

    it('returns failure when state doesn\'t match', async () => {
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
        'Verification completed',
      )
    })
  })
})
