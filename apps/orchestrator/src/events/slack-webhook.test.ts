import { describe, it, expect, vi } from 'vitest'
import crypto from 'node:crypto'
import { createSlackWebhookApp } from './slack-webhook.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

function createValidSignature(body: string, secret: string, timestamp: number): string {
  const sigBasestring = `v0:${timestamp}:${body}`
  const sig = crypto.createHmac('sha256', secret).update(sigBasestring).digest('hex')
  return `v0=${sig}`
}

function slackBody(payload: Record<string, unknown>): string {
  return `payload=${encodeURIComponent(JSON.stringify(payload))}`
}

const SECRET = 'test-secret'

function makeApp(overrides: Partial<Parameters<typeof createSlackWebhookApp>[0]> = {}) {
  return createSlackWebhookApp({
    signingSecret: SECRET,
    onPlanApproval: vi.fn(),
    onReviewSelection: vi.fn(),
    onEscalationResponse: vi.fn(),
    ...overrides,
  })
}

function makeRequest(
  app: ReturnType<typeof makeApp>,
  body: string,
  { timestamp, signature }: { timestamp?: number; signature?: string } = {}
) {
  const ts = timestamp ?? Math.floor(Date.now() / 1000)
  const sig = signature ?? createValidSignature(body, SECRET, ts)
  return app.request('/slack/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Slack-Request-Timestamp': String(ts),
      'X-Slack-Signature': sig,
    },
    body,
  })
}

describe('SlackWebhook', () => {
  describe('request validation', () => {
    it('verifies Slack request signature (HMAC SHA-256)', async () => {
      const app = makeApp()
      const body = slackBody({ type: 'block_actions', user: { id: 'U1' }, actions: [] })
      const res = await makeRequest(app, body)
      expect(res.status).toBe(200)
    })

    it('rejects requests with invalid signature (401)', async () => {
      const app = makeApp()
      const body = slackBody({ type: 'block_actions', user: { id: 'U1' }, actions: [] })
      const res = await makeRequest(app, body, { signature: 'v0=invalidsig' })
      expect(res.status).toBe(401)
    })

    it('rejects requests with expired timestamp (>5 min)', async () => {
      const app = makeApp()
      const body = slackBody({ type: 'block_actions', user: { id: 'U1' }, actions: [] })
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600 // 10 minutes old
      const sig = createValidSignature(body, SECRET, oldTimestamp)
      const res = await makeRequest(app, body, { timestamp: oldTimestamp, signature: sig })
      expect(res.status).toBe(401)
    })

    it('returns 200 immediately (Slack 3-second requirement)', async () => {
      const onPlanApproval = vi.fn(() => {
        // Simulate slow processing — the response should not wait
      })
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
      })
      const res = await makeRequest(app, body)
      expect(res.status).toBe(200)
    })

    it('processes payload asynchronously after 200 response', async () => {
      const onPlanApproval = vi.fn()
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
      })
      await makeRequest(app, body)
      // Allow microtask to flush
      await new Promise((r) => setTimeout(r, 10))
      expect(onPlanApproval).toHaveBeenCalled()
    })
  })

  describe('plan approval', () => {
    it('routes approve action to orchestrator', async () => {
      const onPlanApproval = vi.fn()
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onPlanApproval).toHaveBeenCalledWith(expect.objectContaining({ approved: true }))
    })

    it('routes reject action to orchestrator', async () => {
      const onPlanApproval = vi.fn()
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U2' },
        actions: [{ action_id: 'plan_reject', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T2' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onPlanApproval).toHaveBeenCalledWith(expect.objectContaining({ approved: false }))
    })

    it('includes user ID and ticket ID from callback', async () => {
      const onPlanApproval = vi.fn()
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U42' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'TICKET-99' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onPlanApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          ticketId: 'TICKET-99',
          userId: 'U42',
          approved: true,
        })
      )
    })

    it('handles approve with modification (text input)', async () => {
      const onPlanApproval = vi.fn()
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
        state: {
          values: {
            plan_modification: {
              modification_input: { type: 'plain_text_input', value: 'Add error handling' },
            },
          },
        },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onPlanApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          approved: true,
          modification: 'Add error handling',
        })
      )
    })
  })

  describe('review comment selection', () => {
    it('parses selected comment indices from checkbox values', async () => {
      const onReviewSelection = vi.fn()
      const app = makeApp({ onReviewSelection })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [
          { action_id: 'review_submit', type: 'button' },
          {
            action_id: 'review_checkboxes',
            type: 'checkboxes',
            selected_options: [{ value: '0' }, { value: '2' }, { value: '5' }],
          },
          {
            action_id: 'review_event_type',
            type: 'static_select',
            selected_option: { value: 'COMMENT' },
          },
        ],
        message: { metadata: { event_payload: { prUrl: 'https://github.com/o/r/pull/1' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onReviewSelection).toHaveBeenCalledWith(
        expect.objectContaining({ selectedIndices: [0, 2, 5] })
      )
    })

    it('parses review event type (COMMENT, APPROVE, REQUEST_CHANGES)', async () => {
      const onReviewSelection = vi.fn()
      const app = makeApp({ onReviewSelection })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [
          { action_id: 'review_submit', type: 'button' },
          {
            action_id: 'review_checkboxes',
            type: 'checkboxes',
            selected_options: [{ value: '1' }],
          },
          {
            action_id: 'review_event_type',
            type: 'static_select',
            selected_option: { value: 'REQUEST_CHANGES' },
          },
        ],
        message: { metadata: { event_payload: { prUrl: 'https://github.com/o/r/pull/2' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onReviewSelection).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'REQUEST_CHANGES' })
      )
    })

    it('routes selection to orchestrator', async () => {
      const onReviewSelection = vi.fn()
      const app = makeApp({ onReviewSelection })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U7' },
        actions: [
          { action_id: 'review_submit', type: 'button' },
          {
            action_id: 'review_checkboxes',
            type: 'checkboxes',
            selected_options: [{ value: '3' }],
          },
          {
            action_id: 'review_event_type',
            type: 'static_select',
            selected_option: { value: 'APPROVE' },
          },
        ],
        message: { metadata: { event_payload: { prUrl: 'https://github.com/o/r/pull/5' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onReviewSelection).toHaveBeenCalledWith({
        prUrl: 'https://github.com/o/r/pull/5',
        selectedIndices: [3],
        eventType: 'APPROVE',
        userId: 'U7',
      })
    })
  })

  describe('error handling', () => {
    it('returns 200 even on processing error (Slack requirement)', async () => {
      const onPlanApproval = vi.fn(() => {
        throw new Error('Processing failed')
      })
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
      })
      const res = await makeRequest(app, body)
      expect(res.status).toBe(200)
    })

    it('logs processing errors with correlation ID', async () => {
      const onPlanApproval = vi.fn(() => {
        throw new Error('Boom')
      })
      const app = makeApp({ onPlanApproval })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U1' },
        actions: [{ action_id: 'plan_approve', type: 'button' }],
        message: { metadata: { event_payload: { ticketId: 'T1' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ correlationId: expect.any(String) }),
        expect.stringContaining('Error processing Slack interaction')
      )
    })
  })

  describe('missing payload', () => {
    it('warns and returns when payload field is missing from request body', async () => {
      const app = makeApp()
      const body = 'not_payload=something'
      const res = await makeRequest(app, body)
      expect(res.status).toBe(200)
      await new Promise((r) => setTimeout(r, 10))
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ correlationId: expect.any(String) }),
        'Missing payload in Slack interaction'
      )
    })
  })

  describe('escalation response', () => {
    it('routes escalation actions to onEscalationResponse', async () => {
      const onEscalationResponse = vi.fn()
      const app = makeApp({ onEscalationResponse })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U5' },
        actions: [{ action_id: 'escalation_retry', type: 'button', value: 'pipeline-123' }],
        message: { metadata: { event_payload: { ticketId: 'T5', runId: 'r1' } } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onEscalationResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: 'escalation_retry',
          userId: 'U5',
          value: 'pipeline-123',
          ticketId: 'T5',
          runId: 'r1',
        })
      )
    })

    it('routes any escalation_* action to onEscalationResponse', async () => {
      const onEscalationResponse = vi.fn()
      const app = makeApp({ onEscalationResponse })
      const body = slackBody({
        type: 'block_actions',
        user: { id: 'U6' },
        actions: [{ action_id: 'escalation_skip', type: 'button', value: 'skip-reason' }],
        message: { metadata: { event_payload: {} } },
      })
      await makeRequest(app, body)
      await new Promise((r) => setTimeout(r, 10))
      expect(onEscalationResponse).toHaveBeenCalled()
    })
  })
})
