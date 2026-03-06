import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DispatchEngine, type ExecCommand } from './dispatch-engine.js'
import { slugify } from './branch-naming.js'
import { getSkillForState } from './skill-mapping.js'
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

      await engine.dispatch(event, 'ticket-1')

      expect(mockExec).toHaveBeenCalledTimes(2)
      expect(mockExec).toHaveBeenNthCalledWith(1, 'amp-worker-pick')
      expect(mockExec).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('amp-dispatch --worker worker-1.internal')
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
        'Monitoring timer fired'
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
        })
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
        'amp-dispatch --worker worker-1 --skill ticket-intake --prompt "Process ticket T-123"'
      )
    })
  })

  describe('edge cases and failure scenarios', () => {
    it('dispatch uses event.id as fallback when payload.ticketId is missing', () => {
      const event = createMockOrchestratorEvent({
        id: 'evt-fallback-42',
        source: 'notion',
        payload: { title: 'No ticket id' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('ticket/evt-fallback-42-no-ticket-id')
    })

    it('dispatch with empty event payload generates branch from event id', () => {
      const event = createMockOrchestratorEvent({
        id: 'evt-empty',
        source: 'notion',
        payload: {},
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('ticket/evt-empty-pending')
    })

    it('dispatch returns failure result when all workers are busy on both attempts', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: '', stderr: 'all busy', exitCode: 1 })
        .mockResolvedValueOnce({ stdout: '', stderr: 'all busy', exitCode: 1 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'busy-test', title: 'Test' },
      })

      const result = await engine.dispatch(event, 'busy-test')

      expect(result.success).toBe(false)
      expect(result.workerId).toBe('')
      expect(result.sessionName).toBe('')
      expect(result.branch).toBe('')
      expect(result.error).toContain('No workers available after retry')
    })

    it('all SKILL_MAP states dispatch the correct skill command', () => {
      const expectedMappings: Record<string, string> = {
        INTAKE: 'ticket-intake',
        RESEARCH: 'research-orchestrator',
        PLANNING: 'plan-generator',
        IMPLEMENTATION: 'executing-plans',
        QA: 'quality-gates-runner',
        REVIEW: 'review-orchestrator',
        PR_CREATION: 'pr-creator',
      }

      for (const [state, skill] of Object.entries(expectedMappings)) {
        const cmd = engine.dispatchSkill(state, `prompt for ${state}`, 'w1')
        expect(cmd).toContain(`--skill ${skill}`)
        expect(cmd).toContain(`--worker w1`)
        expect(cmd).toContain(`--prompt "prompt for ${state}"`)
      }
    })

    it('dispatchSkill returns correctly formatted amp-dispatch command', () => {
      const cmd = engine.dispatchSkill('QA', 'Run quality gates', 'worker-5')

      expect(cmd).toBe(
        'amp-dispatch --worker worker-5 --skill quality-gates-runner --prompt "Run quality gates"'
      )
    })

    it('dispatch result contains workerId, sessionName, and branch on success', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'w-abc.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'github',
        payload: { ticketId: '77', title: 'Add feature', source: 'github' },
      })

      const result = await engine.dispatch(event, 'ticket-77')

      expect(result.workerId).toBe('w-abc.internal')
      expect(result.sessionName).toMatch(/^session-ticket-77-\d+$/)
      expect(result.branch).toBe('issue/77-add-feature')
      expect(result.success).toBe(true)
      expect(result.error).toBeUndefined()
    })

    it('dispatch propagates error from dispatch command failure', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: '', stderr: 'connection refused', exitCode: 1 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'err-test', title: 'Error test' },
      })

      const result = await engine.dispatch(event, 'err-test')

      expect(result.success).toBe(false)
      expect(result.error).toBe('connection refused')
      expect(result.workerId).toBe('worker-1.internal')
      expect(result.branch).toBe('ticket/err-test-error-test')
    })

    it('dispatch retries worker pick once and succeeds on second attempt', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: '', stderr: 'temporary failure', exitCode: 1 })
        .mockResolvedValueOnce({ stdout: 'worker-retry.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'retry-ok', title: 'Retry test' },
      })

      const result = await engine.dispatch(event, 'retry-ok')

      expect(result.success).toBe(true)
      expect(result.workerId).toBe('worker-retry.internal')
      expect(mockExec).toHaveBeenCalledTimes(3)
    })

    it('concurrent dispatch calls each get independent results', async () => {
      mockExec
        // First dispatch: pick worker + dispatch
        .mockResolvedValueOnce({ stdout: 'worker-a.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })
        // Second dispatch: pick worker + dispatch
        .mockResolvedValueOnce({ stdout: 'worker-b.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event1 = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'c1', title: 'Concurrent one' },
      })
      const event2 = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'c2', title: 'Concurrent two' },
      })

      const [result1, result2] = await Promise.all([
        engine.dispatch(event1, 'c1'),
        engine.dispatch(event2, 'c2'),
      ])

      expect(result1.success).toBe(true)
      expect(result2.success).toBe(true)
      expect(result1.sessionName).not.toBe(result2.sessionName)
      expect(result1.branch).toBe('ticket/c1-concurrent-one')
      expect(result2.branch).toBe('ticket/c2-concurrent-two')
    })

    it('dispatch with very long ticket ID still produces valid result', async () => {
      const longId = 'a'.repeat(200)
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: longId, title: 'Long id test' },
      })

      const result = await engine.dispatch(event, longId)

      expect(result.success).toBe(true)
      expect(result.sessionName).toContain(longId)
      expect(result.branch).toContain(longId)
    })

    it('dispatch with special characters in payload title slugifies correctly', () => {
      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'sp-1', title: 'Fix: ñoño <html> & "quotes" @user' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toBe('ticket/sp-1-fix-o-o-html-quotes-user')
      expect(branch).not.toMatch(/[^a-z0-9\-/]/)
    })

    it('dispatch records checkpoint with correct metadata', async () => {
      const mockCheckpointDb = { record: vi.fn().mockResolvedValue(undefined) }
      const engineWithDb = new DispatchEngine({
        execCommand: mockExec,
        checkpointDb: mockCheckpointDb,
      })

      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-cp.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'github',
        payload: { ticketId: '55', title: 'Checkpoint test', source: 'github' },
      })

      await engineWithDb.dispatch(event, 'cp-ticket')
      engineWithDb.clearTimers()

      expect(mockCheckpointDb.record).toHaveBeenCalledTimes(1)
      const recorded = mockCheckpointDb.record.mock.calls[0]![0]
      expect(recorded.pipelineRunId).toBe('cp-ticket')
      expect(recorded.step).toBe('DISPATCH')
      expect(recorded.state).toBe('completed')
      expect(recorded.metadata.workerId).toBe('worker-cp.internal')
      expect(recorded.metadata.sessionName).toMatch(/^session-cp-ticket-/)
      expect(recorded.metadata.branch).toBe('issue/55-checkpoint-test')
    })

    it('dispatch does not record checkpoint when checkpointDb is not provided', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'no-cp', title: 'No checkpoint' },
      })

      // engine has no checkpointDb — should not throw
      const result = await engine.dispatch(event, 'no-cp')
      expect(result.success).toBe(true)
    })

    it('dispatch does not record checkpoint on dispatch command failure', async () => {
      const mockCheckpointDb = { record: vi.fn().mockResolvedValue(undefined) }
      const engineWithDb = new DispatchEngine({
        execCommand: mockExec,
        checkpointDb: mockCheckpointDb,
      })

      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: '', stderr: 'dispatch failed', exitCode: 1 })

      const event = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 'fail-cp', title: 'Fail checkpoint' },
      })

      const result = await engineWithDb.dispatch(event, 'fail-cp')
      engineWithDb.clearTimers()

      expect(result.success).toBe(false)
      expect(mockCheckpointDb.record).not.toHaveBeenCalled()
    })

    it('dispatchSkill throws for unmapped state', () => {
      expect(() => engine.dispatchSkill('NONEXISTENT', 'prompt', 'worker-1')).toThrow(
        'No skill mapped for state: NONEXISTENT'
      )
    })

    it('getSkill returns null for unknown states', () => {
      expect(engine.getSkill('UNKNOWN')).toBeNull()
      expect(engine.getSkill('')).toBeNull()
      expect(engine.getSkill('done')).toBeNull() // case-sensitive
    })

    it('pickWorker throws when stdout is empty but exitCode is 0', async () => {
      mockExec.mockResolvedValueOnce({ stdout: '', stderr: '', exitCode: 0 })

      await expect(engine.pickWorker()).rejects.toThrow('No available workers')
    })

    it('pickWorker throws when stdout is only whitespace', async () => {
      mockExec.mockResolvedValueOnce({ stdout: '   \n  \n', stderr: '', exitCode: 0 })

      await expect(engine.pickWorker()).rejects.toThrow('No available workers')
    })

    it('generateBranch resolves CODERABBIT_TASK source regardless of event.source', () => {
      const event = createMockOrchestratorEvent({
        type: 'CODERABBIT_TASK',
        source: 'notion', // unusual: coderabbit task from notion source
        payload: { ticketId: '10', title: 'Fix lint' },
      })

      const branch = engine.generateBranch(event)

      expect(branch).toMatch(/^coderabbit\//)
    })

    it('generateBranch uses payload.source to distinguish github vs notion', () => {
      const githubEvent = createMockOrchestratorEvent({
        source: 'github',
        payload: { ticketId: '10', title: 'Test', source: 'github' },
      })
      const notionEvent = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: '10', title: 'Test', source: 'notion' },
      })

      expect(engine.generateBranch(githubEvent)).toMatch(/^issue\//)
      expect(engine.generateBranch(notionEvent)).toMatch(/^ticket\//)
    })

    it('falls back to default exec when no custom execCommand provided', () => {
      const realEngine = new DispatchEngine({})
      expect(realEngine).toBeDefined()
      realEngine.clearTimers()
    })

    it('clearTimers cleans up all monitoring timers', async () => {
      mockExec
        .mockResolvedValueOnce({ stdout: 'worker-1.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'worker-2.internal\n', stderr: '', exitCode: 0 })
        .mockResolvedValueOnce({ stdout: 'ok\n', stderr: '', exitCode: 0 })

      const event1 = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 't1', title: 'Timer 1' },
      })
      const event2 = createMockOrchestratorEvent({
        source: 'notion',
        payload: { ticketId: 't2', title: 'Timer 2' },
      })

      await engine.dispatch(event1, 't1')
      await engine.dispatch(event2, 't2')

      engine.clearTimers()

      // Advance past monitoring timer — should NOT fire since cleared
      const infoCallsBefore = mockLogger.info.mock.calls.length
      await vi.advanceTimersByTimeAsync(300_000)
      const monitoringFired = mockLogger.info.mock.calls
        .slice(infoCallsBefore)
        .some((call: unknown[]) => call[1] === 'Monitoring timer fired')
      expect(monitoringFired).toBe(false)
    })
  })
})

describe('defaultExecCommand (no custom exec)', () => {
  let realEngine: DispatchEngine

  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    realEngine?.clearTimers()
  })

  function getExec(eng: DispatchEngine): ExecCommand {
    return (eng as unknown as Record<string, ExecCommand>).exec
  }

  it('successful command returns stdout, empty stderr, and exitCode 0', async () => {
    realEngine = new DispatchEngine({})
    const exec = getExec(realEngine)

    const result = await exec('echo hello')

    expect(result.stdout.trim()).toBe('hello')
    expect(result.exitCode).toBe(0)
  })

  it('failed command returns stderr and non-zero exitCode', async () => {
    realEngine = new DispatchEngine({})
    const exec = getExec(realEngine)

    const result = await exec('exit 42')

    expect(result.exitCode).not.toBe(0)
  })

  it('failed command preserves stdout from partial execution', async () => {
    realEngine = new DispatchEngine({})
    const exec = getExec(realEngine)

    // A command that produces stdout before failing
    const result = await exec('echo partial && exit 1')

    expect(result.stdout).toContain('partial')
    expect(result.exitCode).toBe(1)
  })
})
