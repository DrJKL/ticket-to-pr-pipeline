import { Hono } from 'hono'
import crypto from 'node:crypto'
import { createLogger } from '@pipeline/logger'
import type { PlanApprovalCallback, ReviewSelectionCallback } from '../types.js'

const logger = createLogger({ service: 'slack-webhook' })

export interface SlackWebhookOptions {
  signingSecret: string
  onPlanApproval: (cb: PlanApprovalCallback) => void
  onReviewSelection: (cb: ReviewSelectionCallback) => void
  onEscalationResponse: (data: unknown) => void
}

interface SlackAction {
  action_id: string
  type: string
  value?: string
  selected_options?: { value: string }[]
  selected_option?: { value: string }
}

interface SlackPayload {
  type: string
  user: { id: string }
  actions: SlackAction[]
  trigger_id: string
  callback_id?: string
  message?: {
    metadata?: {
      event_payload?: Record<string, unknown>
    }
  }
  state?: {
    values?: Record<string, Record<string, SlackAction>>
  }
}

const MAX_TIMESTAMP_DIFF_S = 300 // 5 minutes

function verifySignature(
  signingSecret: string,
  timestamp: string,
  body: string,
  signature: string
): boolean {
  const sigBasestring = `v0:${timestamp}:${body}`
  const computed = `v0=${crypto.createHmac('sha256', signingSecret).update(sigBasestring).digest('hex')}`
  const computedBuf = Buffer.from(computed)
  const signatureBuf = Buffer.from(signature)
  if (computedBuf.length !== signatureBuf.length) return false
  return crypto.timingSafeEqual(computedBuf, signatureBuf)
}

function isTimestampValid(timestamp: string): boolean {
  const ts = parseInt(timestamp, 10)
  if (isNaN(ts)) return false
  const diff = Math.abs(Math.floor(Date.now() / 1000) - ts)
  return diff <= MAX_TIMESTAMP_DIFF_S
}

export function createSlackWebhookApp(options: SlackWebhookOptions): Hono {
  const app = new Hono()

  app.post('/slack/interactions', async (c) => {
    const body = await c.req.text()
    const timestamp = c.req.header('X-Slack-Request-Timestamp') ?? ''
    const signature = c.req.header('X-Slack-Signature') ?? ''

    if (!isTimestampValid(timestamp)) {
      return c.text('Request timestamp too old', 401)
    }

    if (!verifySignature(options.signingSecret, timestamp, body, signature)) {
      return c.text('Invalid signature', 401)
    }

    const correlationId = crypto.randomUUID()

    // Fire-and-forget async processing
    const processingPromise = processPayload(body, options, correlationId).catch((err) => {
      logger.error({ err, correlationId }, 'Error processing Slack interaction')
    })

    // Use waitUntil if available (e.g. Cloudflare Workers), otherwise fire-and-forget
    try {
      c.executionCtx?.waitUntil(processingPromise)
    } catch {
      // No execution context (Node.js) — promise runs fire-and-forget
    }

    return c.text('', 200)
  })

  return app
}

async function processPayload(
  rawBody: string,
  options: SlackWebhookOptions,
  correlationId: string
): Promise<void> {
  const params = new URLSearchParams(rawBody)
  const payloadStr = params.get('payload')
  if (!payloadStr) {
    logger.warn({ correlationId }, 'Missing payload in Slack interaction')
    return
  }

  const payload: SlackPayload = JSON.parse(payloadStr)
  const userId = payload.user?.id ?? 'unknown'
  const actions = payload.actions ?? []
  const metadata = payload.message?.metadata?.event_payload ?? {}

  for (const action of actions) {
    const actionId = action.action_id

    logger.info({ actionId, userId, correlationId }, 'Processing Slack action')

    if (actionId === 'plan_approve') {
      const modification = getTextInputValue(payload, 'plan_modification')
      options.onPlanApproval({
        ticketId: (metadata.ticketId as string) ?? '',
        approved: true,
        userId,
        ...(modification ? { modification } : {}),
      })
    } else if (actionId === 'plan_reject') {
      options.onPlanApproval({
        ticketId: (metadata.ticketId as string) ?? '',
        approved: false,
        userId,
      })
    } else if (actionId === 'review_submit') {
      const selectedIndices = getSelectedCheckboxIndices(actions)
      const eventType = getSelectedReviewEventType(actions)
      options.onReviewSelection({
        prUrl: (metadata.prUrl as string) ?? '',
        selectedIndices,
        eventType,
        userId,
      })
    } else if (actionId.startsWith('escalation_')) {
      options.onEscalationResponse({
        actionId,
        userId,
        ...metadata,
        value: action.value,
      })
    }
  }
}

function getTextInputValue(payload: SlackPayload, blockId: string): string | undefined {
  const values = payload.state?.values
  if (!values) return undefined
  const block = values[blockId]
  if (!block) return undefined
  const input = Object.values(block)[0]
  return input?.value
}

function getSelectedCheckboxIndices(actions: SlackAction[]): number[] {
  const checkbox = actions.find((a) => a.action_id === 'review_checkboxes')
  if (!checkbox?.selected_options) return []
  return checkbox.selected_options.map((o) => parseInt(o.value, 10))
}

function getSelectedReviewEventType(
  actions: SlackAction[]
): 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES' {
  const select = actions.find((a) => a.action_id === 'review_event_type')
  const value = select?.selected_option?.value
  if (value === 'APPROVE' || value === 'REQUEST_CHANGES') return value
  return 'COMMENT'
}
