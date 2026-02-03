import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SlackClient } from './client.js'
import type { SlackNotification } from './types.js'

describe('SlackClient', () => {
  const webhookUrl = 'https://hooks.slack.com/services/TEST/WEBHOOK/URL'
  let client: SlackClient
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    client = new SlackClient({ webhookUrl })
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('send', () => {
    it('sends a notification and returns true on success', async () => {
      fetchMock.mockResolvedValue({ ok: true })

      const notification: SlackNotification = {
        type: 'PR_MERGED',
        ticketId: 'ticket-123',
        title: 'Fix bug',
        prNumber: 42,
      }

      const result = await client.send(notification)

      expect(result).toBe(true)
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(fetchMock).toHaveBeenCalledWith(
        webhookUrl,
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
      )

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.text).toContain('PR #42 merged')
      expect(body.blocks).toBeDefined()
    })

    it('returns false when webhook returns non-ok response', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500, statusText: 'Internal Server Error' })

      const notification: SlackNotification = {
        type: 'MAX_RETRIES',
        ticketId: 'ticket-456',
      }

      const result = await client.send(notification)

      expect(result).toBe(false)
    })

    it('returns false when fetch throws an error', async () => {
      fetchMock.mockRejectedValue(new Error('Network error'))

      const notification: SlackNotification = {
        type: 'SYNC_FAILURE',
        ticketId: 'ticket-789',
        error: 'Test error',
      }

      const result = await client.send(notification)

      expect(result).toBe(false)
    })
  })

  describe('sendMessage', () => {
    it('sends a raw Slack message', async () => {
      fetchMock.mockResolvedValue({ ok: true })

      const message = {
        text: 'Test message',
        blocks: [
          {
            type: 'header' as const,
            text: { type: 'plain_text' as const, text: 'Test Header', emoji: true },
          },
        ],
      }

      const result = await client.sendMessage(message)

      expect(result).toBe(true)
      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body).toEqual(message)
    })
  })
})
