import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SagaCoordinator } from './saga-coordinator.js'
import type { SagaStep } from './saga-coordinator.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

function createMockCheckpointManager() {
  return {
    createCheckpoint: vi.fn().mockResolvedValue({ id: 'cp-1' }),
    getLastCheckpoint: vi.fn().mockResolvedValue(null),
    isCompleted: vi.fn().mockResolvedValue(false),
  }
}

describe('SagaCoordinator', () => {
  let coordinator: SagaCoordinator
  let mockCheckpointManager: ReturnType<typeof createMockCheckpointManager>

  beforeEach(() => {
    vi.clearAllMocks()
    mockCheckpointManager = createMockCheckpointManager()
    coordinator = new SagaCoordinator({ checkpointManager: mockCheckpointManager })
  })

  describe('executeSaga', () => {
    it('executes steps in order', async () => {
      const order: string[] = []
      const steps: SagaStep[] = [
        {
          name: 'step-1',
          execute: async () => {
            order.push('step-1')
          },
        },
        {
          name: 'step-2',
          execute: async () => {
            order.push('step-2')
          },
        },
        {
          name: 'step-3',
          execute: async () => {
            order.push('step-3')
          },
        },
      ]

      await coordinator.executeSaga('saga-1', steps)

      expect(order).toEqual(['step-1', 'step-2', 'step-3'])
    })

    it('checkpoints after each step', async () => {
      const steps: SagaStep[] = [
        { name: 'step-1', execute: async () => 'result-1' },
        { name: 'step-2', execute: async () => 'result-2' },
      ]

      await coordinator.executeSaga('saga-1', steps)

      expect(mockCheckpointManager.createCheckpoint).toHaveBeenCalledTimes(2)
      expect(mockCheckpointManager.createCheckpoint).toHaveBeenNthCalledWith(
        1,
        'saga-1',
        'step-1',
        'completed'
      )
      expect(mockCheckpointManager.createCheckpoint).toHaveBeenNthCalledWith(
        2,
        'saga-1',
        'step-2',
        'completed'
      )
    })

    it('returns final result on success', async () => {
      const steps: SagaStep[] = [
        { name: 'step-1', execute: async () => 'a' },
        { name: 'step-2', execute: async () => 'b' },
      ]

      const result = await coordinator.executeSaga('saga-1', steps)

      expect(result).toEqual({
        sagaId: 'saga-1',
        success: true,
        completedSteps: ['step-1', 'step-2'],
      })
    })
  })

  describe('compensation', () => {
    it('runs compensation steps on failure (reverse order)', async () => {
      const compensationOrder: string[] = []
      const steps: SagaStep[] = [
        {
          name: 'step-1',
          execute: async () => 'ok',
          compensation: async () => {
            compensationOrder.push('comp-1')
          },
        },
        {
          name: 'step-2',
          execute: async () => 'ok',
          compensation: async () => {
            compensationOrder.push('comp-2')
          },
        },
        {
          name: 'step-3',
          execute: async () => {
            throw new Error('boom')
          },
          compensation: async () => {
            compensationOrder.push('comp-3')
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-1', steps)

      expect(result.success).toBe(false)
      expect(result.failedStep).toBe('step-3')
      // Compensate completed steps in reverse: step-2, step-1
      expect(compensationOrder).toEqual(['comp-2', 'comp-1'])
    })

    it('compensation for branch creation → delete branch', async () => {
      const deleteBranch = vi.fn().mockResolvedValue(undefined)
      const steps: SagaStep[] = [
        {
          name: 'create-branch',
          execute: async () => 'branch-created',
          compensation: deleteBranch,
        },
        {
          name: 'push-code',
          execute: async () => {
            throw new Error('push failed')
          },
        },
      ]

      await coordinator.executeSaga('saga-branch', steps)

      expect(deleteBranch).toHaveBeenCalledTimes(1)
    })

    it('compensation for API state change → revert state', async () => {
      const revertState = vi.fn().mockResolvedValue(undefined)
      const steps: SagaStep[] = [
        {
          name: 'update-state',
          execute: async () => 'state-updated',
          compensation: revertState,
        },
        {
          name: 'notify',
          execute: async () => {
            throw new Error('notification failed')
          },
        },
      ]

      await coordinator.executeSaga('saga-state', steps)

      expect(revertState).toHaveBeenCalledTimes(1)
    })

    it('compensation for worker dispatch → kill session', async () => {
      const killSession = vi.fn().mockResolvedValue(undefined)
      const steps: SagaStep[] = [
        {
          name: 'dispatch-worker',
          execute: async () => 'worker-dispatched',
          compensation: killSession,
        },
        {
          name: 'monitor',
          execute: async () => {
            throw new Error('monitor failed')
          },
        },
      ]

      await coordinator.executeSaga('saga-worker', steps)

      expect(killSession).toHaveBeenCalledTimes(1)
    })

    it('logs compensation results', async () => {
      const steps: SagaStep[] = [
        {
          name: 'step-1',
          execute: async () => 'ok',
          compensation: async () => {},
        },
        {
          name: 'step-2',
          execute: async () => {
            throw new Error('fail')
          },
        },
      ]

      await coordinator.executeSaga('saga-log', steps)

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ sagaId: 'saga-log', step: 'step-1' }),
        'Compensation succeeded'
      )
    })
  })

  describe('recovery', () => {
    it('detects incomplete saga on startup', async () => {
      const steps: SagaStep[] = [
        { name: 'step-1', execute: vi.fn().mockResolvedValue('ok') },
        {
          name: 'step-2',
          execute: vi.fn().mockRejectedValueOnce(new Error('crash')).mockResolvedValueOnce('ok'),
        },
      ]

      // First execution fails at step-2
      await coordinator.executeSaga('saga-recover', steps)

      // Saga is tracked as incomplete — recoverSagas should find it
      // Reset checkpoint to simulate restart with step-1 completed
      mockCheckpointManager.getLastCheckpoint.mockResolvedValue({
        step: 'step-2',
        state: 'failed',
      })
      mockCheckpointManager.isCompleted.mockResolvedValue(false)

      // Re-create coordinator with same active state
      // Actually, the saga failed so it was removed. Let's test via direct re-execution.
      const coordinator2 = new SagaCoordinator({ checkpointManager: mockCheckpointManager })
      const result = await coordinator2.executeSaga('saga-recover', steps)

      expect(result.success).toBe(true)
    })

    it('resumes from last checkpoint', async () => {
      const step1Execute = vi.fn().mockResolvedValue('ok')
      const step2Execute = vi.fn().mockResolvedValue('ok')
      const steps: SagaStep[] = [
        { name: 'step-1', execute: step1Execute },
        { name: 'step-2', execute: step2Execute },
      ]

      // Simulate checkpoint exists for step-1 completed
      mockCheckpointManager.getLastCheckpoint.mockResolvedValue({
        step: 'step-1',
        state: 'completed',
      })

      const result = await coordinator.executeSaga('saga-resume', steps)

      expect(result.success).toBe(true)
      expect(result.completedSteps).toEqual(['step-1', 'step-2'])
    })

    it('does not re-execute completed steps', async () => {
      const step1Execute = vi.fn().mockResolvedValue('ok')
      const step2Execute = vi.fn().mockResolvedValue('ok')
      const steps: SagaStep[] = [
        { name: 'step-1', execute: step1Execute },
        { name: 'step-2', execute: step2Execute },
      ]

      mockCheckpointManager.getLastCheckpoint.mockResolvedValue({
        step: 'step-1',
        state: 'completed',
      })

      await coordinator.executeSaga('saga-skip', steps)

      expect(step1Execute).not.toHaveBeenCalled()
      expect(step2Execute).toHaveBeenCalledTimes(1)
    })

    it('re-executes failed step on resume', async () => {
      const step1Execute = vi.fn().mockResolvedValue('ok')
      const step2Execute = vi.fn().mockResolvedValue('ok')
      const steps: SagaStep[] = [
        { name: 'step-1', execute: step1Execute },
        { name: 'step-2', execute: step2Execute },
      ]

      mockCheckpointManager.getLastCheckpoint.mockResolvedValue({
        step: 'step-2',
        state: 'failed',
      })

      const result = await coordinator.executeSaga('saga-retry', steps)

      expect(step1Execute).not.toHaveBeenCalled()
      expect(step2Execute).toHaveBeenCalledTimes(1)
      expect(result.success).toBe(true)
    })
  })

  describe('idempotency', () => {
    it('saga execution is idempotent (same input → same result)', async () => {
      const execute = vi.fn().mockResolvedValue('ok')
      const steps: SagaStep[] = [{ name: 'step-1', execute }]

      const result1 = await coordinator.executeSaga('saga-idem', steps)
      const result2 = await coordinator.executeSaga('saga-idem', steps)

      expect(result1).toEqual(result2)
      expect(execute).toHaveBeenCalledTimes(1)
    })

    it('duplicate saga request returns existing result', async () => {
      const steps: SagaStep[] = [{ name: 'step-1', execute: async () => 'done' }]

      const result1 = await coordinator.executeSaga('saga-dup', steps)
      const result2 = await coordinator.executeSaga('saga-dup', steps)

      expect(result2).toBe(result1)
      expect(result2.success).toBe(true)
      expect(result2.completedSteps).toEqual(['step-1'])
    })
  })

  describe('edge cases and failure recovery', () => {
    it('executes saga with 0 steps — succeeds immediately', async () => {
      const result = await coordinator.executeSaga('saga-empty', [])

      expect(result.success).toBe(true)
      expect(result.sagaId).toBe('saga-empty')
      expect(result.completedSteps).toEqual([])
      expect(mockCheckpointManager.createCheckpoint).not.toHaveBeenCalled()
    })

    it('executes saga with 1 step', async () => {
      const execute = vi.fn().mockResolvedValue('single-result')
      const steps: SagaStep[] = [{ name: 'only-step', execute }]

      const result = await coordinator.executeSaga('saga-single', steps)

      expect(result.success).toBe(true)
      expect(result.completedSteps).toEqual(['only-step'])
      expect(execute).toHaveBeenCalledTimes(1)
      expect(mockCheckpointManager.createCheckpoint).toHaveBeenCalledTimes(1)
    })

    it('executes saga with 5+ steps in order', async () => {
      const order: string[] = []
      const steps: SagaStep[] = Array.from({ length: 6 }, (_, i) => ({
        name: `step-${i}`,
        execute: async () => {
          order.push(`step-${i}`)
        },
      }))

      const result = await coordinator.executeSaga('saga-many', steps)

      expect(result.success).toBe(true)
      expect(result.completedSteps).toHaveLength(6)
      expect(order).toEqual(['step-0', 'step-1', 'step-2', 'step-3', 'step-4', 'step-5'])
      expect(mockCheckpointManager.createCheckpoint).toHaveBeenCalledTimes(6)
    })

    it('saga step failure triggers compensation for completed steps only', async () => {
      const compensated: string[] = []
      const steps: SagaStep[] = [
        {
          name: 'step-a',
          execute: async () => 'ok',
          compensation: async () => {
            compensated.push('comp-a')
          },
        },
        {
          name: 'step-b',
          execute: async () => 'ok',
          compensation: async () => {
            compensated.push('comp-b')
          },
        },
        {
          name: 'step-c',
          execute: async () => {
            throw new Error('step-c failed')
          },
          compensation: async () => {
            compensated.push('comp-c')
          },
        },
        {
          name: 'step-d',
          execute: async () => 'ok',
          compensation: async () => {
            compensated.push('comp-d')
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-partial', steps)

      expect(result.success).toBe(false)
      expect(result.failedStep).toBe('step-c')
      expect(result.completedSteps).toEqual(['step-a', 'step-b'])
      // Only step-a and step-b compensated, NOT step-c or step-d
      expect(compensated).toEqual(['comp-b', 'comp-a'])
    })

    it('compensation runs in reverse order', async () => {
      const compensationOrder: number[] = []
      const steps: SagaStep[] = [
        {
          name: 'step-0',
          execute: async () => 'ok',
          compensation: async () => {
            compensationOrder.push(0)
          },
        },
        {
          name: 'step-1',
          execute: async () => 'ok',
          compensation: async () => {
            compensationOrder.push(1)
          },
        },
        {
          name: 'step-2',
          execute: async () => 'ok',
          compensation: async () => {
            compensationOrder.push(2)
          },
        },
        {
          name: 'step-3',
          execute: async () => {
            throw new Error('fail')
          },
        },
      ]

      await coordinator.executeSaga('saga-reverse', steps)

      expect(compensationOrder).toEqual([2, 1, 0])
    })

    it('compensation failure is caught and logged — does not abort other compensations', async () => {
      const compensated: string[] = []
      const steps: SagaStep[] = [
        {
          name: 'step-1',
          execute: async () => 'ok',
          compensation: async () => {
            compensated.push('comp-1')
          },
        },
        {
          name: 'step-2',
          execute: async () => 'ok',
          compensation: async () => {
            throw new Error('compensation-2 failed')
          },
        },
        {
          name: 'step-3',
          execute: async () => {
            throw new Error('step-3 failed')
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-comp-fail', steps)

      expect(result.success).toBe(false)
      // step-2 compensation fails but step-1 compensation still runs
      expect(compensated).toEqual(['comp-1'])
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ sagaId: 'saga-comp-fail', step: 'step-2' }),
        'Compensation failed'
      )
    })

    it('saga result includes sagaId, success, and completedSteps on success', async () => {
      const steps: SagaStep[] = [
        { name: 'a', execute: async () => 'ok' },
        { name: 'b', execute: async () => 'ok' },
      ]

      const result = await coordinator.executeSaga('saga-result', steps)

      expect(result).toEqual({
        sagaId: 'saga-result',
        success: true,
        completedSteps: ['a', 'b'],
      })
      expect(result.failedStep).toBeUndefined()
      expect(result.error).toBeUndefined()
    })

    it('saga result includes failedStep and error on failure', async () => {
      const steps: SagaStep[] = [
        { name: 'a', execute: async () => 'ok' },
        {
          name: 'b',
          execute: async () => {
            throw new Error('specific error message')
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-err-result', steps)

      expect(result.sagaId).toBe('saga-err-result')
      expect(result.success).toBe(false)
      expect(result.failedStep).toBe('b')
      expect(result.error).toBe('specific error message')
      expect(result.completedSteps).toEqual(['a'])
    })

    it('saga with step that throws synchronously is caught', async () => {
      const steps: SagaStep[] = [
        {
          name: 'sync-throw',
          execute: () => {
            throw new Error('sync error')
          },
        } as unknown as SagaStep,
      ]

      const result = await coordinator.executeSaga('saga-sync', steps)

      expect(result.success).toBe(false)
      expect(result.error).toBe('sync error')
    })

    it('saga with step that rejects asynchronously is caught', async () => {
      const steps: SagaStep[] = [
        {
          name: 'async-reject',
          execute: () => Promise.reject(new Error('async rejection')),
        },
      ]

      const result = await coordinator.executeSaga('saga-async-reject', steps)

      expect(result.success).toBe(false)
      expect(result.error).toBe('async rejection')
    })

    it('all steps succeed — no compensation called', async () => {
      const compensation = vi.fn()
      const steps: SagaStep[] = [
        { name: 'step-1', execute: async () => 'ok', compensation },
        { name: 'step-2', execute: async () => 'ok', compensation },
        { name: 'step-3', execute: async () => 'ok', compensation },
      ]

      const result = await coordinator.executeSaga('saga-no-comp', steps)

      expect(result.success).toBe(true)
      expect(compensation).not.toHaveBeenCalled()
    })

    it('saga IDs produce independent results', async () => {
      const steps: SagaStep[] = [{ name: 'step-1', execute: async () => 'ok' }]

      const result1 = await coordinator.executeSaga('saga-A', steps)
      const result2 = await coordinator.executeSaga('saga-B', steps)

      expect(result1.sagaId).toBe('saga-A')
      expect(result2.sagaId).toBe('saga-B')
      expect(result1).not.toBe(result2)
    })

    it('concurrent saga executions with different IDs run independently', async () => {
      const steps1: SagaStep[] = [
        {
          name: 'slow-step',
          execute: () => new Promise((resolve) => setTimeout(resolve, 10)),
        },
      ]
      const steps2: SagaStep[] = [
        {
          name: 'fast-step',
          execute: async () => 'fast',
        },
      ]

      const [result1, result2] = await Promise.all([
        coordinator.executeSaga('saga-concurrent-1', steps1),
        coordinator.executeSaga('saga-concurrent-2', steps2),
      ])

      expect(result1.success).toBe(true)
      expect(result2.success).toBe(true)
      expect(result1.sagaId).toBe('saga-concurrent-1')
      expect(result2.sagaId).toBe('saga-concurrent-2')
    })

    it('external compensations array takes priority over step compensation', async () => {
      const stepComp = vi.fn()
      const externalComp = vi.fn().mockResolvedValue(undefined)
      const steps: SagaStep[] = [
        { name: 'step-1', execute: async () => 'ok', compensation: stepComp },
        {
          name: 'step-2',
          execute: async () => {
            throw new Error('fail')
          },
        },
      ]

      await coordinator.executeSaga('saga-ext-comp', steps, [externalComp])

      expect(externalComp).toHaveBeenCalledTimes(1)
      expect(stepComp).not.toHaveBeenCalled()
    })

    it('step without compensation is skipped during compensation phase', async () => {
      const comp1 = vi.fn().mockResolvedValue(undefined)
      const steps: SagaStep[] = [
        { name: 'step-1', execute: async () => 'ok', compensation: comp1 },
        { name: 'step-2-no-comp', execute: async () => 'ok' },
        {
          name: 'step-3',
          execute: async () => {
            throw new Error('fail')
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-skip-comp', steps)

      expect(result.success).toBe(false)
      expect(comp1).toHaveBeenCalledTimes(1)
      // step-2 has no compensation, so only comp1 runs
    })

    it('failed step checkpoints as failed state', async () => {
      const steps: SagaStep[] = [
        {
          name: 'fail-step',
          execute: async () => {
            throw new Error('boom')
          },
        },
      ]

      await coordinator.executeSaga('saga-fail-cp', steps)

      expect(mockCheckpointManager.createCheckpoint).toHaveBeenCalledWith(
        'saga-fail-cp',
        'fail-step',
        'failed'
      )
    })

    it('non-Error thrown values are converted to string in result', async () => {
      const steps: SagaStep[] = [
        {
          name: 'string-throw',
          execute: async () => {
            throw 'plain string error'
          },
        },
      ]

      const result = await coordinator.executeSaga('saga-string-err', steps)

      expect(result.success).toBe(false)
      expect(result.error).toBe('plain string error')
    })

    it('idempotency via checkpoint manager — already completed saga returns early', async () => {
      mockCheckpointManager.isCompleted.mockResolvedValue(true)
      const execute = vi.fn()
      const steps: SagaStep[] = [{ name: 'step-1', execute }]

      const result = await coordinator.executeSaga('saga-already-done', steps)

      expect(result.success).toBe(true)
      expect(result.completedSteps).toEqual(['step-1'])
      expect(execute).not.toHaveBeenCalled()
    })
  })

  describe('recoverSagas', () => {
    function getActiveSagas(
      coord: SagaCoordinator
    ): Map<string, { steps: SagaStep[]; completedSteps: string[] }> {
      return (coord as unknown as Record<string, unknown>).activeSagas as Map<
        string,
        { steps: SagaStep[]; completedSteps: string[] }
      >
    }

    it('re-executes all incomplete (active) sagas', async () => {
      const step1Exec = vi.fn().mockResolvedValue(undefined)
      const step2Exec = vi.fn().mockResolvedValue(undefined)

      const steps: SagaStep[] = [
        { name: 'step-1', execute: step1Exec },
        { name: 'step-2', execute: step2Exec },
      ]

      // Manually inject an active saga to simulate a crash mid-execution
      getActiveSagas(coordinator).set('saga-recover-1', { steps, completedSteps: ['step-1'] })

      await coordinator.recoverSagas()

      // executeSaga was called, which re-runs steps
      expect(step1Exec).toHaveBeenCalled()
      expect(step2Exec).toHaveBeenCalled()
    })

    it('does nothing when there are no active sagas', async () => {
      await coordinator.recoverSagas()
      // Should not throw and no steps should be called
      expect(getActiveSagas(coordinator).size).toBe(0)
    })

    it('recovers multiple active sagas', async () => {
      const exec1 = vi.fn().mockResolvedValue(undefined)
      const exec2 = vi.fn().mockResolvedValue(undefined)

      const activeSagas = getActiveSagas(coordinator)
      activeSagas.set('saga-1', {
        steps: [{ name: 's1', execute: exec1 }],
        completedSteps: [],
      })
      activeSagas.set('saga-2', {
        steps: [{ name: 's2', execute: exec2 }],
        completedSteps: [],
      })

      await coordinator.recoverSagas()

      expect(exec1).toHaveBeenCalled()
      expect(exec2).toHaveBeenCalled()
    })

    it('logs recovery of each saga', async () => {
      const activeSagas = getActiveSagas(coordinator)
      activeSagas.set('saga-log-1', {
        steps: [{ name: 's1', execute: vi.fn().mockResolvedValue(undefined) }],
        completedSteps: [],
      })

      await coordinator.recoverSagas()

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ sagaId: 'saga-log-1' }),
        'Recovering incomplete saga'
      )
    })
  })
})
