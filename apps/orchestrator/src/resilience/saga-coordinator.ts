import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'saga-coordinator' })

export interface SagaStep {
  name: string
  execute: () => Promise<unknown>
  compensation?: () => Promise<void>
}

export interface SagaResult {
  sagaId: string
  success: boolean
  completedSteps: string[]
  failedStep?: string
  error?: string
}

export interface CheckpointManagerLike {
  createCheckpoint(sagaId: string, step: string, state: string): Promise<{ id: string }>
  getLastCheckpoint(sagaId: string): Promise<{ step: string; state: string } | null>
  isCompleted(sagaId: string): Promise<boolean>
}

export class SagaCoordinator {
  private checkpointManager: CheckpointManagerLike
  private completedSagas = new Map<string, SagaResult>()
  private activeSagas = new Map<
    string,
    { steps: SagaStep[]; completedSteps: string[] }
  >()

  constructor({ checkpointManager }: { checkpointManager: CheckpointManagerLike }) {
    this.checkpointManager = checkpointManager
  }

  async executeSaga(
    sagaId: string,
    steps: SagaStep[],
    compensations?: (() => Promise<void>)[],
  ): Promise<SagaResult> {
    // Idempotency: return cached result if saga already completed
    const cached = this.completedSagas.get(sagaId)
    if (cached) {
      logger.info({ sagaId }, 'Returning cached saga result')
      return cached
    }

    const alreadyCompleted = await this.checkpointManager.isCompleted(sagaId)
    if (alreadyCompleted) {
      const result: SagaResult = {
        sagaId,
        success: true,
        completedSteps: steps.map((s) => s.name),
      }
      this.completedSagas.set(sagaId, result)
      return result
    }

    // Check for checkpoint to resume from
    const lastCheckpoint = await this.checkpointManager.getLastCheckpoint(sagaId)
    let startIndex = 0
    const completedSteps: string[] = []

    if (lastCheckpoint) {
      const checkpointIndex = steps.findIndex((s) => s.name === lastCheckpoint.step)
      if (checkpointIndex >= 0) {
        if (lastCheckpoint.state === 'completed') {
          startIndex = checkpointIndex + 1
          for (let i = 0; i <= checkpointIndex; i++) {
            completedSteps.push(steps[i].name)
          }
        } else {
          // Failed step — re-execute it
          startIndex = checkpointIndex
          for (let i = 0; i < checkpointIndex; i++) {
            completedSteps.push(steps[i].name)
          }
        }
      }
    }

    // Track active saga for recovery
    this.activeSagas.set(sagaId, { steps, completedSteps: [...completedSteps] })

    for (let i = startIndex; i < steps.length; i++) {
      const step = steps[i]
      try {
        await step.execute()
        completedSteps.push(step.name)
        this.activeSagas.get(sagaId)!.completedSteps.push(step.name)

        await this.checkpointManager.createCheckpoint(sagaId, step.name, 'completed')
        logger.info({ sagaId, step: step.name }, 'Step completed and checkpointed')
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err)
        logger.error({ sagaId, step: step.name, error }, 'Step failed')

        await this.checkpointManager.createCheckpoint(sagaId, step.name, 'failed')

        // Run compensations in reverse order for completed steps
        await this.runCompensations(sagaId, steps, compensations, i - 1)

        const result: SagaResult = {
          sagaId,
          success: false,
          completedSteps,
          failedStep: step.name,
          error,
        }
        this.activeSagas.delete(sagaId)
        return result
      }
    }

    const result: SagaResult = {
      sagaId,
      success: true,
      completedSteps,
    }
    this.completedSagas.set(sagaId, result)
    this.activeSagas.delete(sagaId)
    return result
  }

  async recoverSagas(): Promise<void> {
    for (const [sagaId, saga] of this.activeSagas) {
      logger.info({ sagaId }, 'Recovering incomplete saga')
      await this.executeSaga(sagaId, saga.steps)
    }
  }

  private async runCompensations(
    sagaId: string,
    steps: SagaStep[],
    compensations: (() => Promise<void>)[] | undefined,
    lastCompletedIndex: number,
  ): Promise<void> {
    for (let i = lastCompletedIndex; i >= 0; i--) {
      const compensation = compensations?.[i] ?? steps[i].compensation
      if (compensation) {
        try {
          await compensation()
          logger.info(
            { sagaId, step: steps[i].name },
            'Compensation succeeded',
          )
        } catch (compErr) {
          const error = compErr instanceof Error ? compErr.message : String(compErr)
          logger.error(
            { sagaId, step: steps[i].name, error },
            'Compensation failed',
          )
        }
      }
    }
  }
}
