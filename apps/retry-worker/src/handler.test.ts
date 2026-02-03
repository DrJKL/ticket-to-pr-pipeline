import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Pool } from 'pg'

vi.mock('./slack.js', () => ({
  sendSlackAlert: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('./republisher.js', () => ({
  getTopicForAction: vi.fn(),
  republish: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
}))

import { handleDLQMessage, type DLQMessage } from './handler.js'
import { sendSlackAlert } from './slack.js'
import { getTopicForAction, republish } from './republisher.js'

const mockSendSlackAlert = vi.mocked(sendSlackAlert)
const mockGetTopicForAction = vi.mocked(getTopicForAction)
const mockRepublish = vi.mocked(republish)

function createMockPool(): Pool {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
  } as unknown as Pool
}

describe('handleDLQMessage', () => {
  let mockPool: Pool
  const originalEnv = process.env

  beforeEach(() => {
    vi.clearAllMocks()
    mockPool = createMockPool()
    process.env = { ...originalEnv }
    mockGetTopicForAction.mockReturnValue('notion-sync-requests')
    mockRepublish.mockResolvedValue('message-id-123')
  })

  afterEach(() => {
    process.env = originalEnv
  })

  describe('retry logic', () => {
    it('republishes message with incremented retry count', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 0,
        error: 'Temporary failure',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockRepublish).toHaveBeenCalledWith(
        expect.objectContaining({ retry_count: 1 }),
        'notion-sync-requests'
      )
    })

    it('uses correct topic based on action', async () => {
      mockGetTopicForAction.mockReturnValue('pr-check-requests')

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'pr_check',
        retry_count: 0,
      }

      await handleDLQMessage(mockPool, message)

      expect(mockGetTopicForAction).toHaveBeenCalledWith('pr_check')
      expect(mockRepublish).toHaveBeenCalledWith(expect.anything(), 'pr-check-requests')
    })

    it('handles missing retry_count by defaulting to 0', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockRepublish).toHaveBeenCalledWith(
        expect.objectContaining({ retry_count: 1 }),
        expect.any(String)
      )
    })

    it('logs retry to sync_log table', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 2,
      }

      await handleDLQMessage(mockPool, message)

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO sync_log'),
        expect.arrayContaining(['ticket-123', 'update_status'])
      )
    })
  })

  describe('max retries exceeded', () => {
    it('does not republish when max retries (5) exceeded', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 5,
        error: 'Persistent failure',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockRepublish).not.toHaveBeenCalled()
    })

    it('sends Slack alert when max retries exceeded and webhook configured', async () => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/test'

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 5,
        error: 'Persistent failure',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockSendSlackAlert).toHaveBeenCalledWith('https://hooks.slack.com/test', {
        ticket_id: 'ticket-123',
        action: 'update_status',
        error: 'Persistent failure',
        retry_count: 5,
      })
    })

    it('does not send Slack alert when webhook not configured', async () => {
      delete process.env.SLACK_WEBHOOK_URL

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 5,
        error: 'Persistent failure',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockSendSlackAlert).not.toHaveBeenCalled()
    })

    it('updates sync_queue item to DEAD status', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 5,
        queue_item_id: 'queue-item-456',
      }

      await handleDLQMessage(mockPool, message)

      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining("status = 'DEAD'"), [
        'queue-item-456',
      ])
    })

    it('handles missing error by using "Unknown error"', async () => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/test'

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 5,
      }

      await handleDLQMessage(mockPool, message)

      expect(mockSendSlackAlert).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ error: 'Unknown error' })
      )
    })
  })

  describe('unknown action handling', () => {
    it('does not republish when action is unknown', async () => {
      mockGetTopicForAction.mockReturnValue(undefined)

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'unknown_action',
        retry_count: 0,
      }

      await handleDLQMessage(mockPool, message)

      expect(mockRepublish).not.toHaveBeenCalled()
    })
  })

  describe('backoff calculation', () => {
    it('calculates exponential backoff', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 3,
      }

      await handleDLQMessage(mockPool, message)

      const logCall = (mockPool.query as ReturnType<typeof vi.fn>).mock.calls.find(
        (call) => typeof call[0] === 'string' && call[0].includes('INSERT INTO sync_log')
      )

      expect(logCall).toBeDefined()
      const logPayload = JSON.parse(logCall![1][2])
      expect(logPayload.backoff_seconds).toBe(480) // 60 * 2^3 = 480
    })

    it('caps backoff at 1 hour (3600 seconds)', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 4, // Would be 60 * 2^4 = 960, but next would exceed
      }

      await handleDLQMessage(mockPool, message)

      const logCall = (mockPool.query as ReturnType<typeof vi.fn>).mock.calls.find(
        (call) => typeof call[0] === 'string' && call[0].includes('INSERT INTO sync_log')
      )

      expect(logCall).toBeDefined()
      const logPayload = JSON.parse(logCall![1][2])
      expect(logPayload.backoff_seconds).toBeLessThanOrEqual(3600)
    })
  })
})
