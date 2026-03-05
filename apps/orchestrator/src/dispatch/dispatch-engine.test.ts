import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DispatchEngine } from './dispatch-engine.js'
import { generateBranchName, slugify } from './branch-naming.js'
import { getSkillForState, SKILL_MAP } from './skill-mapping.js'
import { createMockOrchestratorEvent } from '@pipeline/shared'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

describe('DispatchEngine', () => {
  let mockExec: ReturnType<typeof vi.fn>
  let engine: DispatchEngine

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    mockExec = vi.fn()
    engine = new DispatchEngine({ execCommand: mockExec })
  })

  afterEach(() => {
    engine.clearTimers()
    vi.useRealTimers()
  })

  describe('pickWorker', () => {
    it('calls amp-worker-pick and returns worker ID', async () => {
      mockExec.mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })

      const result = await engine.pickWorker()

      expect(mockExec).toHaveBeenCalledWith('amp-worker-pick')
      expect(result).toBe('worker-1.internal')
    })

    it('handles no available workers — queues for retry', async () => {
      mockExec.mockResolvedValueOnce({ stdout: '', stderr: 'no workers', exitCode: 1 })

      await expect(engine.pickWorker()).rejects.toThrow('No available workers')
    })

    it('respects worker affinity hint (same repo = same worker)', async () => {
      mockExec.mockResolvedValueOnce({ stdout: 'worker-2.internal\n', stderr: '', exitCode: 0 })

      const result = await engine.pickWorker('comfyui-frontend')

      expect(mockExec).toHaveBeenCalledWith('amp-worker-pick --affinity comfyui-frontend')
      expect(result).toBe('worker-2.internal')
    })

    it('excludes workers currently running max concurrent sessions', async () => {
      mockExec.mockResolvedValueOnce({ stdout: '', stderr: 'all workers at capacity', exitCode: 1 })

      await expect(engine.pickWorker()).rejects.toThrow('No available workers')
    })

    it('parses amp-worker-pick stdout for worker hostname', async () => {
      mockExec.mockResolvedValueOnce({
        stdout: 'worker-3.internal\nsome extra output\n',
        stderr: '',
        exitCode: 0,
      })

      const result = await engine.pickWorker()

      expect(result).toBe('worker-3.internal')
    })
  })

  describe('generateBranch', () => {
    it('Notion ticket → ticket/{notion-id}-{slug}', () => {
      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix button alignment' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('ticket/abc123-fix-button-alignment')
    })

    it('GitHub issue → issue/{number}-{slug}', () => {
      const event = createMockOrchestratorEvent({
        source: 'github',
        payload: { ticketId: '42', title: 'Add dark mode support', source: 'github' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('issue/42-add-dark-mode-support')
    })

    it('CodeRabbit issue → coderabbit/{number}-{slug}', () => {
      const event = createMockOrchestratorEvent({
        type: 'CODERABBIT_TASK',
        source: 'github',
        payload: { ticketId: '99', title: 'Fix unused import' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('coderabbit/99-fix-unused-import')
    })

    it('slugifies title (lowercase, hyphens, max 50 chars)', () => {
      const slug = slugify('Hello World! This is a TEST')

      expect(slug).toBe('hello-world-this-is-a-test')
    })

    it('handles missing title → ticket/{id}-pending', () => {
      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('ticket/abc123-pending')
    })

    it('handles special characters in title', () => {
      const slug = slugify('Fix: @user\'s "broken" <input> & [checkbox]!')

      expect(slug).toBe('fix-user-s-broken-input-checkbox')
    })

    it('truncates long slugs at word boundary', () => {
      const title = 'This is a very long title that should be truncated at a word boundary properly'
      const slug = slugify(title, 50)

      expect(slug.length).toBeLessThanOrEqual(50)
      expect(slug.endsWith('-')).toBe(false)
      // Should truncate at a hyphen boundary
      expect(slug).toBe('this-is-a-very-long-title-that-should-be')
    })
  })

  describe('dispatch', () => {
    it('picks worker → generates branch → creates script → invokes', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'dispatched\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix bug' },
      })

      const result = await engine.dispatch(event, 'ticket-1')

      expect(mockExec).toHaveBeenCalledTimes(2)
      expect(mockExec).toHaveBeenNthCalledWith(1, 'amp-worker-pick')
      expect(mockExec).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('amp-dispatch --worker worker-1.internal'),
      )
    })

    it('returns dispatch result (worker, session, branch)', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix bug' },
      })

      const result = await engine.dispatch(event, 'ticket-1')

      expect(result.success).toBe(true)
      expect(result.workerId).toBe('worker-1.internal')
      expect(result.branch).toBe('ticket/abc123-fix-bug')
      expect(result.sessionName).toContain('session-ticket-1')
    })

    it('starts monitoring timer after dispatch', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix bug' },
      })

      await engine.dispatch(event, 'ticket-1')

      // Advance past monitoring timer
      await vi.advanceTimersByTimeAsync(300_000)

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ ticketId: 'ticket-1' }),
        'Monitoring timer fired',
      )
    })

    it('records dispatch in checkpoint DB', async () => {
      const mockCheckpointDb = { record: vi.fn().mockResolvedValue(undefined) }
      const engineWithDb = new DispatchEngine({
        execCommand: mockExec,
        checkpointDb: mockCheckpointDb,
      })

      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix bug' },
      })

      await engineWithDb.dispatch(event, 'ticket-1')
      engineWithDb.clearTimers()

      expect(mockCheckpointDb.record).toHaveBeenCalledWith(
        expect.objectContaining({
          pipelineRunId: 'ticket-1',
          step: 'DISPATCH',
          state: 'completed',
          metadata: expect.objectContaining({
            workerId: 'worker-1.internal',
            branch: 'ticket/abc123-fix-bug',
          }),
        }),
      )
    })

    it('handles dispatch failure — retries once, then escalates', async () => {
      // Both worker picks fail
      mockExec
        .mockResolvedValueOnce({ stdout: '', stderr: 'no workers', exitCode: 1 })
        .mockResolvedValueOnce({ stdout: '', stderr: 'no workers', exitCode: 1 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'abc123', title: 'Fix bug' },
      })

      const result = await engine.dispatch(event, 'ticket-1')

      expect(result.success).toBe(false)
      expect(result.error).toContain('No workers available after retry')
      expect(mockExec).toHaveBeenCalledTimes(2)
    })
  })

  describe('dispatchSkill', () => {
    it('maps pipeline state to correct skill name', () => {
      expect(getSkillForState('INTAKE')).toBe('ticket-intake')
      expect(getSkillForState('RESEARCH')).toBe('research-orchestrator')
      expect(getSkillForState('PLANNING')).toBe('plan-generator')
      expect(getSkillForState('IMPLEMENTATION')).toBe('executing-plans')
    })

    it('INTAKE → ticket-intake skill', () => {
      const cmd = engine.dispatchSkill('INTAKE', 'Process ticket T-123', 'worker-1')

      expect(cmd).toContain('--skill ticket-intake')
    })

    it('RESEARCH → research-orchestrator skill', () => {
      const cmd = engine.dispatchSkill('RESEARCH', 'Research ticket T-123', 'worker-1')

      expect(cmd).toContain('--skill research-orchestrator')
    })

    it('PLANNING → plan-generator skill', () => {
      const cmd = engine.dispatchSkill('PLANNING', 'Generate plan for T-123', 'worker-1')

      expect(cmd).toContain('--skill plan-generator')
    })

    it('IMPLEMENTATION → executing-plans skill', () => {
      const cmd = engine.dispatchSkill('IMPLEMENTATION', 'Execute plan for T-123', 'worker-1')

      expect(cmd).toContain('--skill executing-plans')
    })

    it('constructs correct amp-dispatch command with skill + prompt', () => {
      const cmd = engine.dispatchSkill('INTAKE', 'Process ticket T-123', 'worker-1')

      expect(cmd).toBe(
        'amp-dispatch --worker worker-1 --skill ticket-intake --prompt "Process ticket T-123"',
      )
    })
  })
})
