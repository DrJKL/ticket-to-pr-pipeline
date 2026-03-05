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
      const actionBlock = call.blocks.find((b: SlackBlock) => b.type === 'actions')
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

      const result = await service.threadReply('bad_thread', makeBlocks(), 'Reply')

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
      const hasActions = call.blocks.some((b: SlackBlock) => b.type === 'actions')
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

      expect(mockRedis.set).toHaveBeenCalledWith(`slack:thread:${prUrl}`, MOCK_TS)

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

  describe('edge cases and content validation', () => {
    it('sendPlanApproval returns message timestamp from Slack API', async () => {
      mockClient.chat.postMessage.mockResolvedValueOnce({ ok: true, ts: '9999.0001' })
      const result = await service.sendPlanApproval(makeBlocks(), 'Plan')
      expect(result.ts).toBe('9999.0001')
    })

    it('sendPlanApproval passes channel ID correctly to Slack API', async () => {
      await service.sendPlanApproval(makeBlocks(), 'Plan')
      expect(mockClient.chat.postMessage.mock.calls[0][0].channel).toBe(CHANNEL_ID)
    })

    it('sendPlanApproval with empty text still sends to Slack API', async () => {
      await service.sendPlanApproval(makeBlocks(), '')
      expect(mockClient.chat.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: '', channel: CHANNEL_ID })
      )
    })

    it('sendReviewFindings returns message timestamp', async () => {
      mockClient.chat.postMessage.mockResolvedValueOnce({ ok: true, ts: '8888.0002' })
      const result = await service.sendReviewFindings(makeBlocks(), 'Review')
      expect(result.ts).toBe('8888.0002')
    })

    it('sendReviewFindings passes blocks verbatim to Slack API', async () => {
      const blocks: SlackBlock[] = [
        { type: 'header', text: { type: 'plain_text', text: 'Review' } },
        { type: 'section', text: { type: 'mrkdwn', text: 'Finding 1' } },
        { type: 'divider' },
      ]
      await service.sendReviewFindings(blocks, 'Findings')
      expect(mockClient.chat.postMessage.mock.calls[0][0].blocks).toBe(blocks)
    })

    it('sendEscalation does not return a timestamp (void)', async () => {
      const result = await service.sendEscalation(makeBlocks(), 'Escalation')
      expect(result).toBeUndefined()
    })

    it('sendEscalation passes channel and blocks to Slack API', async () => {
      const blocks = makeBlocks()
      await service.sendEscalation(blocks, 'Urgent')
      const call = mockClient.chat.postMessage.mock.calls[0][0]
      expect(call.channel).toBe(CHANNEL_ID)
      expect(call.blocks).toBe(blocks)
      expect(call.text).toBe('Urgent')
    })

    it('threadReply passes thread_ts to Slack API for threading', async () => {
      const ts = '5555.1111'
      await service.threadReply(ts, makeBlocks(), 'Thread msg')
      const call = mockClient.chat.postMessage.mock.calls[0][0]
      expect(call.thread_ts).toBe(ts)
    })

    it('threadReply returns ts from the reply', async () => {
      mockClient.chat.postMessage.mockResolvedValueOnce({ ok: true, ts: '7777.3333' })
      const result = await service.threadReply('parent-ts', makeBlocks(), 'Reply')
      expect(result.ts).toBe('7777.3333')
    })

    it('threadReply with empty message still posts to Slack', async () => {
      await service.threadReply('ts-123', makeBlocks(), '')
      expect(mockClient.chat.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: '', thread_ts: 'ts-123' })
      )
    })

    it('threadReply fallback (on error) posts without thread_ts', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('thread_not_found'))
        .mockResolvedValueOnce({ ok: true, ts: MOCK_TS })

      await service.threadReply('bad', makeBlocks(), 'Fallback')

      const fallbackCall = mockClient.chat.postMessage.mock.calls[1][0]
      expect(fallbackCall).not.toHaveProperty('thread_ts')
      expect(fallbackCall.channel).toBe(CHANNEL_ID)
    })

    it('postWithRetry retries once on first failure then succeeds', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('rate_limited'))
        .mockResolvedValueOnce({ ok: true, ts: MOCK_TS })

      const promise = service.sendReviewFindings(makeBlocks(), 'Retry test')
      await vi.advanceTimersByTimeAsync(1000)
      const result = await promise

      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(2)
      expect(result.ts).toBe(MOCK_TS)
    })

    it('postWithRetry throws when both attempts fail', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('first_fail'))
        .mockRejectedValueOnce(new Error('second_fail'))

      const promise = service.sendPlanApproval(makeBlocks(), 'Double fail').catch((e: Error) => e)
      await vi.advanceTimersByTimeAsync(1000)

      const error = await promise
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('second_fail')
      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(2)
    })

    it('postWithRetry waits 1000ms before retrying', async () => {
      mockClient.chat.postMessage
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce({ ok: true, ts: MOCK_TS })

      const promise = service.sendEscalation(makeBlocks(), 'Timed retry')

      // Not resolved yet — timer hasn't advanced
      await vi.advanceTimersByTimeAsync(500)
      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(1)

      // Now advance past the delay
      await vi.advanceTimersByTimeAsync(500)
      await promise
      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(2)
    })

    it('updateMessage calls chat.update with channel, ts, blocks, and text', async () => {
      const blocks = makeBlocks()
      await service.updateMessage('update-ts', blocks, 'Updated text')

      expect(mockClient.chat.update).toHaveBeenCalledWith({
        channel: CHANNEL_ID,
        ts: 'update-ts',
        blocks,
        text: 'Updated text',
      })
    })

    it('updateMessage propagates errors from Slack API', async () => {
      mockClient.chat.update.mockRejectedValueOnce(new Error('update_failed'))
      await expect(service.updateMessage('ts', makeBlocks(), 'fail')).rejects.toThrow(
        'update_failed'
      )
    })

    it('getThreadTs returns null when no mapping exists (no Redis)', async () => {
      const serviceNoRedis = new SlackService({
        slackClient: mockClient,
        channelId: CHANNEL_ID,
      })
      const result = await serviceNoRedis.getThreadTs('https://github.com/o/r/pull/999')
      expect(result).toBeNull()
    })

    it('getThreadTs returns in-memory cached value before hitting Redis', async () => {
      await service.setThreadTs('https://github.com/o/r/pull/1', 'cached-ts')
      mockRedis.get.mockClear()

      const result = await service.getThreadTs('https://github.com/o/r/pull/1')
      expect(result).toBe('cached-ts')
      expect(mockRedis.get).not.toHaveBeenCalled()
    })

    it('getThreadTs falls back to Redis when not in memory', async () => {
      mockRedis._store.set('slack:thread:https://github.com/o/r/pull/50', 'redis-ts')

      const service2 = new SlackService({
        slackClient: mockClient,
        redis: mockRedis,
        channelId: CHANNEL_ID,
      })
      const result = await service2.getThreadTs('https://github.com/o/r/pull/50')
      expect(result).toBe('redis-ts')
      expect(mockRedis.get).toHaveBeenCalledWith('slack:thread:https://github.com/o/r/pull/50')
    })

    it('setThreadTs stores in both memory and Redis', async () => {
      await service.setThreadTs('https://github.com/o/r/pull/77', 'both-ts')

      // Memory
      const memResult = await service.getThreadTs('https://github.com/o/r/pull/77')
      expect(memResult).toBe('both-ts')

      // Redis
      expect(mockRedis.set).toHaveBeenCalledWith(
        'slack:thread:https://github.com/o/r/pull/77',
        'both-ts'
      )
    })

    it('setThreadTs works without Redis (memory only)', async () => {
      const serviceNoRedis = new SlackService({
        slackClient: mockClient,
        channelId: CHANNEL_ID,
      })
      await serviceNoRedis.setThreadTs('https://github.com/o/r/pull/88', 'mem-ts')
      const result = await serviceNoRedis.getThreadTs('https://github.com/o/r/pull/88')
      expect(result).toBe('mem-ts')
    })

    it('different channel IDs are isolated between service instances', async () => {
      const service2 = new SlackService({
        slackClient: mockClient,
        redis: mockRedis,
        channelId: 'C_OTHER_CHANNEL',
      })
      await service2.sendPlanApproval(makeBlocks(), 'Other channel')
      expect(mockClient.chat.postMessage.mock.calls[0][0].channel).toBe('C_OTHER_CHANNEL')
    })

    it('postMessage is called with no thread_ts for top-level messages', async () => {
      await service.sendPlanApproval(makeBlocks(), 'Top level')
      const call = mockClient.chat.postMessage.mock.calls[0][0]
      expect(call).not.toHaveProperty('thread_ts')
    })

    it('multiple sequential sends each call Slack API independently', async () => {
      await service.sendPlanApproval(makeBlocks(), 'First')
      await service.sendReviewFindings(makeBlocks(), 'Second')
      await service.sendEscalation(makeBlocks(), 'Third')

      expect(mockClient.chat.postMessage).toHaveBeenCalledTimes(3)
      expect(mockClient.chat.postMessage.mock.calls[0][0].text).toBe('First')
      expect(mockClient.chat.postMessage.mock.calls[1][0].text).toBe('Second')
      expect(mockClient.chat.postMessage.mock.calls[2][0].text).toBe('Third')
    })
  })
})
