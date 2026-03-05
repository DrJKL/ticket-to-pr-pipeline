import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SlackService } from './slack-service.js'
import type { SlackBlock } from './message-builder.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

const CHANNEL_ID = 'C_TEST_CHANNEL'
const MOCK_TS = '1234567890.123456'
const MOCK_TS_2 = '1234567890.654321'

function makeBlocks(): SlackBlock[] {
  return [{ type: 'section', text: { type: 'mrkdwn', text: 'hello' } }]
}

function createMockClient() {
  return {
    chat: {
      postMessage: vi.fn().mockResolvedValue({ ok: true, ts: MOCK_TS }),
      update: vi.fn().mockResolvedValue({ ok: true }),
    },
  }
}

function createMockRedis() {
  const store = new Map<string, string>()
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
      return 'OK' as const
    }),
    _store: store,
  }
}

describe('SlackService', () => {
  let mockClient: ReturnType<typeof createMockClient>
  let mockRedis: ReturnType<typeof createMockRedis>
  let service: SlackService

  beforeEach(() => {
    vi.useFakeTimers()
    mockClient = createMockClient()
    mockRedis = createMockRedis()
    service = new SlackService({
      slackClient: mockClient,
      redis: mockRedis,
      channelId: CHANNEL_ID,
    })
  })

  describe('sendPlanApproval', () => {
    it('posts to configured Slack channel', async () => {
      const blocks = makeBlocks()
      await service.sendPlanApproval(blocks, 'Plan ready')

      expect(mockClient.chat.postMessage).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        blocks,
        text: 'Plan ready',
      })
    })

    it('returns message timestamp (for thread replies)', async () => {
      const result = await service.sendPlanApproval(makeBlocks(), 'Plan ready')
      expect(result).toEqual({ ts: MOCK_TS })
    })

    it('handles Slack API failure — retries once', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('slack_api_error'))
        .mockResolvedValueOnce({ ok: true, ts: MOCK_TS })

      const promise = service.sendPlanApproval(makeBlocks(), 'Plan ready')
      await vi.advanceTimersByTimeAsync(1000)
      const result = await promise

      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(2)
      expect(result).toEqual({ ts: MOCK_TS })
    })
  })

  describe('sendReviewFindings', () => {
    it('posts to configured Slack channel', async () => {
      const blocks = makeBlocks()
      await service.sendReviewFindings(blocks, 'Findings')

      expect(mockClient.chat.postMessage).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        blocks,
        text: 'Findings',
      })
    })

    it('returns message timestamp', async () => {
      const result = await service.sendReviewFindings(makeBlocks(), 'Findings')
      expect(result).toEqual({ ts: MOCK_TS })
    })
  })

  describe('sendEscalation', () => {
    it('posts to configured Slack channel', async () => {
      const blocks = makeBlocks()
      await service.sendEscalation(blocks, 'Escalation')

      expect(mockClient.chat.postMessage).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        blocks,
        text: 'Escalation',
      })
    })

    it('includes session deeplink', async () => {
      const blocks: SlackBlock[] = [
        {
          type: 'actions',
          elements: [
            {
              type: 'button',
              text: { type: 'plain_text', text: 'Open Session' },
              action_id: 'escalation_open_session',
              value: 'amp attach worker-1 session-1',
              style: 'primary',
            },
          ],
        },
      ]
      await service.sendEscalation(blocks, 'Escalation')

      const call = mockClient.chat.postMessage.mock.calls[0][0]
      const actionBlock = call.blocks.find(
        (b: SlackBlock) => b.type === 'actions'
      )
      const button = actionBlock?.elements?.find(
        (e: { action_id?: string }) => e.action_id === 'escalation_open_session'
      )
      expect(button?.value).toBe('amp attach worker-1 session-1')
    })
  })

  describe('threadReply', () => {
    it('posts as reply to existing thread (thread_ts)', async () => {
      const blocks = makeBlocks()
      const threadTs = '1111111111.111111'
      await service.threadReply(threadTs, blocks, 'Reply')

      expect(mockClient.chat.postMessage).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        blocks,
        text: 'Reply',
        thread_ts: threadTs,
      })
    })

    it('handles thread not found — posts to channel instead', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('thread_not_found'))
        .mockResolvedValueOnce({ ok: true, ts: MOCK_TS })

      const result = await service.threadReply(
        'bad_thread',
        makeBlocks(),
        'Reply'
      )

      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(2)
      const fallbackCall = mockClient.chat.postMessage.mock.calls[1][0]
      expect(fallbackCall.thread_ts).toBeUndefined()
      expect(result).toEqual({ ts: MOCK_TS })
    })
  })

  describe('updateMessage', () => {
    it('updates existing message (for button state changes)', async () => {
      const blocks = makeBlocks()
      await service.updateMessage(MOCK_TS, blocks, 'Updated')

      expect(mockClient.chat.update).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        ts: MOCK_TS,
        blocks,
        text: 'Updated',
      })
    })

    it('disables buttons after action taken', async () => {
      const blocks: SlackBlock[] = [
        {
          type: 'section',
          text: { type: 'mrkdwn', text: '✅ Approved by user' },
        },
      ]
      await service.updateMessage(MOCK_TS, blocks, 'Approved')

      const call = mockClient.chat.update.mock.calls[0][0]
      const hasActions = call.blocks.some(
        (b: SlackBlock) => b.type === 'actions'
      )
      expect(hasActions).toBe(false)
    })
  })

  describe('thread-per-PR', () => {
    const prUrl = 'https://github.com/owner/repo/pull/42'

    it('creates new thread for new PR', async () => {
      const existingTs = await service.getThreadTs(prUrl)
      expect(existingTs).toBeNull()

      const result = await service.sendPlanApproval(makeBlocks(), 'New PR')
      await service.setThreadTs(prUrl, result.ts)

      const storedTs = await service.getThreadTs(prUrl)
      expect(storedTs).toBe(MOCK_TS)
    })

    it('replies in existing thread for known PR', async () => {
      await service.setThreadTs(prUrl, MOCK_TS)

      const threadTs = await service.getThreadTs(prUrl)
      expect(threadTs).toBe(MOCK_TS)

      mockClient.chat.postMessage.mockResolvedValueOnce({
        ok: true,
        ts: MOCK_TS_2,
      })
      await service.threadReply(threadTs!, makeBlocks(), 'Follow-up')

      expect(mockClient.chat.postMessage).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        blocks: makeBlocks(),
        text: 'Follow-up',
        thread_ts: MOCK_TS,
      })
    })

    it('stores PR → thread_ts mapping in Redis', async () => {
      await service.setThreadTs(prUrl, MOCK_TS)

      expect(mockRedis.set).toHaveBeenCalledWith(
        `slack:thread:${prUrl}`,
        MOCK_TS
      )

      // Create a new service instance to verify Redis lookup
      const service2 = new SlackService({
        slackClient: mockClient,
        redis: mockRedis,
        channelId: CHANNEL_ID,
      })
      const storedTs = await service2.getThreadTs(prUrl)
      expect(storedTs).toBe(MOCK_TS)
      expect(mockRedis.get).toHaveBeenCalledWith(`slack:thread:${prUrl}`)
    })
  })
})
