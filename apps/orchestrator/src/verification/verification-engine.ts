import { createLogger } from '@pipeline/logger'
import type { VerificationResult } from '../types.js'

const logger = createLogger({ service: 'verification-engine' })

const RETRY_DELAY_MS = 2000

const SKILL_EXPECTED_STATE: Record<string, string | null> = {
  'ticket-intake': 'RESEARCH',
  'research-orchestrator': 'PLANNING',
  'plan-generator': 'PLANNING',
  'executing-plans': 'PR_CREATED',
  'quality-gates-runner': 'PR_CREATED',
  'pr-creator': 'PR_CREATED',
  'reviewing-external-prs': null,
}

export interface PipelineClientLike {
  getTicket(ticketId: string): Promise<{
    state: string
    github_pr_url?: string | null
    metadata?: Record<string, unknown>
  }>
}

export class VerificationEngine {
  private pipelineClient: PipelineClientLike

  constructor({ pipelineClient }: { pipelineClient: PipelineClientLike }) {
    this.pipelineClient = pipelineClient
  }

  getExpectedState(skillName: string): string | null {
    return SKILL_EXPECTED_STATE[skillName] ?? null
  }

  async verify(
    ticketId: string,
    expectedState: string,
    skillName?: string,
  ): Promise<VerificationResult> {
    const correlationId = `verify-${ticketId}-${Date.now()}`

    const ticket = await this.pipelineClient.getTicket(ticketId)

    // Skill-specific checks
    if (skillName === 'plan-generator') {
      const hasArtifact = ticket.metadata?.plan != null
      if (!hasArtifact) {
        const result: VerificationResult = {
          success: false,
          expectedState,
          actualState: ticket.state,
          retried: false,
          error: 'Plan artifact not found',
        }
        logger.info({ correlationId, result }, 'Verification completed')
        return result
      }
    }

    if (skillName === 'pr-creator') {
      if (!ticket.github_pr_url) {
        // Retry once
        await this.delay(RETRY_DELAY_MS)
        const retryTicket = await this.pipelineClient.getTicket(ticketId)
        if (!retryTicket.github_pr_url) {
          const result: VerificationResult = {
            success: false,
            expectedState,
            actualState: retryTicket.state,
            retried: true,
            error: 'PR URL not set in API',
          }
          logger.info({ correlationId, result }, 'Verification completed')
          return result
        }
      }
    }

    // State check
    if (ticket.state === expectedState) {
      const result: VerificationResult = {
        success: true,
        expectedState,
        actualState: ticket.state,
        retried: false,
      }
      logger.info({ correlationId, result }, 'Verification completed')
      return result
    }

    // Retry once on state mismatch
    await this.delay(RETRY_DELAY_MS)
    const retryTicket = await this.pipelineClient.getTicket(ticketId)

    if (retryTicket.state === expectedState) {
      const result: VerificationResult = {
        success: true,
        expectedState,
        actualState: retryTicket.state,
        retried: true,
      }
      logger.info({ correlationId, result }, 'Verification completed')
      return result
    }

    const result: VerificationResult = {
      success: false,
      expectedState,
      actualState: retryTicket.state,
      retried: true,
      error: `State mismatch after retry: expected ${expectedState}, got ${retryTicket.state}`,
    }
    logger.info({ correlationId, result }, 'Verification completed')
    return result
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}
