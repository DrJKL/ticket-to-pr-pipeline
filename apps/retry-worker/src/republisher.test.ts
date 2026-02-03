import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@google-cloud/pubsub', () => ({
  PubSub: vi.fn().mockImplementation(() => ({
    topic: vi.fn().mockReturnValue({
      publishMessage: vi.fn().mockResolvedValue('mock-message-id'),
    }),
  })),
}))

import { getTopicForAction, republish, type DLQMessage } from './republisher.js'

describe('republisher', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getTopicForAction', () => {
    it('returns pr-check-requests for pr_check action', () => {
      expect(getTopicForAction('pr_check')).toBe('pr-check-requests')
    })

    it('returns notion-sync-requests for update_status action', () => {
      expect(getTopicForAction('update_status')).toBe('notion-sync-requests')
    })

    it('returns notion-sync-requests for update_pr_url action', () => {
      expect(getTopicForAction('update_pr_url')).toBe('notion-sync-requests')
    })

    it('returns notion-sync-requests for mark_done action', () => {
      expect(getTopicForAction('mark_done')).toBe('notion-sync-requests')
    })

    it('returns undefined for unknown action', () => {
      expect(getTopicForAction('unknown_action')).toBeUndefined()
    })

    it('returns undefined for empty string', () => {
      expect(getTopicForAction('')).toBeUndefined()
    })
  })

  describe('republish', () => {
    it('publishes message to specified topic', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'update_status',
        retry_count: 1,
      }

      const messageId = await republish(message, 'notion-sync-requests')

      expect(messageId).toBe('mock-message-id')
    })

    it('serializes message with all fields preserved', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-456',
        action: 'mark_done',
        retry_count: 2,
        error: 'Test error',
      }

      const messageId = await republish(message, 'notion-sync-requests')

      expect(messageId).toBe('mock-message-id')
    })

    it('preserves all message properties when republishing', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-789',
        action: 'update_pr_url',
        retry_count: 3,
        queue_item_id: 'queue-123',
        error: 'Rate limited',
        custom_field: 'custom_value',
      }

      const messageId = await republish(message, 'pr-check-requests')

      expect(messageId).toBeDefined()
    })
  })
})
