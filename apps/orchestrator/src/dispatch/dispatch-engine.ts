import { createLogger } from '@pipeline/logger'
import type { DispatchResult, OrchestratorEvent } from '../types.js'
import { generateBranchName } from './branch-naming.js'
import { getSkillForState } from './skill-mapping.js'

const logger = createLogger({ service: 'dispatch-engine' })

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number
}

export type ExecCommand = (cmd: string) => Promise<ExecResult>

export interface CheckpointDB {
  record(entry: {
    pipelineRunId: string
    step: string
    state: string
    metadata: Record<string, unknown>
  }): Promise<void>
}

export interface DispatchEngineOptions {
  execCommand?: ExecCommand
  logger?: typeof logger
  checkpointDb?: CheckpointDB
}

export class DispatchEngine {
  private exec: ExecCommand
  private log: typeof logger
  private checkpointDb: CheckpointDB | null
  private monitoringTimers: Map<string, ReturnType<typeof setTimeout>> = new Map()

  constructor(options: DispatchEngineOptions = {}) {
    this.exec = options.execCommand ?? defaultExecCommand
    this.log = options.logger ?? logger
    this.checkpointDb = options.checkpointDb ?? null
  }

  async pickWorker(affinityHint?: string): Promise<string> {
    const args = affinityHint ? `--affinity ${affinityHint}` : ''
    const result = await this.exec(`amp-worker-pick ${args}`.trim())

    if (result.exitCode !== 0 || !result.stdout.trim()) {
      this.log.warn({ stderr: result.stderr, exitCode: result.exitCode }, 'No available workers')
      throw new Error('No available workers')
    }

    const hostname = result.stdout.trim().split('\n')[0]!.trim()
    this.log.info({ worker: hostname }, 'Picked worker')
    return hostname
  }

  generateBranch(event: OrchestratorEvent): string {
    const source = event.source === 'github' ? 'github' : 'notion'
    const ticketSource = (event.payload.source as string) ?? source
    const id = (event.payload.ticketId as string) ?? event.id
    const title = event.payload.title as string | undefined

    const resolvedSource =
      event.type === 'CODERABBIT_TASK'
        ? 'coderabbit'
        : ticketSource === 'github'
          ? 'github'
          : 'notion'

    return generateBranchName(resolvedSource, id, title)
  }

  async dispatch(event: OrchestratorEvent, ticketId: string): Promise<DispatchResult> {
    const correlationId = `dispatch-${ticketId}-${Date.now()}`
    this.log.info({ correlationId, ticketId }, 'Starting dispatch')

    let workerId: string
    try {
      workerId = await this.pickWorker()
    } catch {
      // Retry once
      this.log.warn({ correlationId }, 'First worker pick failed, retrying')
      try {
        workerId = await this.pickWorker()
      } catch (retryError) {
        this.log.error({ correlationId, err: retryError }, 'Dispatch failed after retry')
        return {
          workerId: '',
          sessionName: '',
          branch: '',
          success: false,
          error: 'No workers available after retry',
        }
      }
    }

    const branch = this.generateBranch(event)
    const sessionName = `session-${ticketId}-${Date.now()}`

    const dispatchResult = await this.exec(
      `amp-dispatch --worker ${workerId} --session ${sessionName} --branch ${branch}`,
    )

    if (dispatchResult.exitCode !== 0) {
      this.log.error({ correlationId, stderr: dispatchResult.stderr }, 'Dispatch command failed')
      return {
        workerId,
        sessionName,
        branch,
        success: false,
        error: dispatchResult.stderr,
      }
    }

    // Record checkpoint
    if (this.checkpointDb) {
      await this.checkpointDb.record({
        pipelineRunId: ticketId,
        step: 'DISPATCH',
        state: 'completed',
        metadata: { workerId, sessionName, branch },
      })
    }

    // Start monitoring timer
    this.startMonitoringTimer(sessionName, ticketId)

    const result: DispatchResult = {
      workerId,
      sessionName,
      branch,
      success: true,
    }

    this.log.info({ correlationId, result }, 'Dispatch completed')
    return result
  }

  getSkill(state: string): string | null {
    return getSkillForState(state)
  }

  dispatchSkill(state: string, prompt: string, workerId: string): string {
    const skill = getSkillForState(state)
    if (!skill) {
      throw new Error(`No skill mapped for state: ${state}`)
    }

    return `amp-dispatch --worker ${workerId} --skill ${skill} --prompt "${prompt}"`
  }

  private startMonitoringTimer(sessionName: string, ticketId: string): void {
    const timer = setTimeout(() => {
      this.log.info({ sessionName, ticketId }, 'Monitoring timer fired')
    }, 300_000) // 5 minutes

    this.monitoringTimers.set(sessionName, timer)
  }

  clearTimers(): void {
    for (const timer of this.monitoringTimers.values()) {
      clearTimeout(timer)
    }
    this.monitoringTimers.clear()
  }
}

async function defaultExecCommand(cmd: string): Promise<ExecResult> {
  const { exec } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const execAsync = promisify(exec)

  try {
    const { stdout, stderr } = await execAsync(cmd)
    return { stdout, stderr, exitCode: 0 }
  } catch (error: unknown) {
    const execError = error as { stdout?: string; stderr?: string; code?: number }
    return {
      stdout: execError.stdout ?? '',
      stderr: execError.stderr ?? String(error),
      exitCode: execError.code ?? 1,
    }
  }
}
