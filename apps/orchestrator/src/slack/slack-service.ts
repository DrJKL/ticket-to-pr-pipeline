import { createLogger } from '@pipeline/logger'
import type { SlackBlock } from './message-builder.js'

const logger = createLogger({ service: 'slack-service' })

const RETRY_DELAY_MS = 1000

interface SlackChatAPI {
  postMessage: (args: {
    channel: string
    blocks: SlackBlock[]
    text: string
    thread_ts?: string
  }) => Promise<{ ok: boolean; ts?: string }>
  update: (args: {
    channel: string
    ts: string
    blocks: SlackBlock[]
    text: string
  }) => Promise<{ ok: boolean }>
}

interface SlackClient {
  chat: SlackChatAPI
}

interface RedisLike {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string) => Promise<unknown>
}

interface SlackServiceOptions {
  slackClient: SlackClient
  redis?: RedisLike
  channelId: string
}

export class SlackService {
  private readonly client: SlackClient
  private readonly redis?: RedisLike
  private readonly channelId: string
  private readonly threadMap = new Map<string, string>()

  constructor({ slackClient, redis, channelId }: SlackServiceOptions) {
    this.client = slackClient
    this.redis = redis
    this.channelId = channelId
  }

  async sendPlanApproval(
    blocks: SlackBlock[],
    text: string
  ): Promise<{ ts: string }> {
    const ts = await this.postWithRetry(blocks, text)
    return { ts }
  }

  async sendReviewFindings(
    blocks: SlackBlock[],
    text: string
  ): Promise<{ ts: string }> {
    const ts = await this.postWithRetry(blocks, text)
    return { ts }
  }

  async sendEscalation(blocks: SlackBlock[], text: string): Promise<void> {
    await this.postWithRetry(blocks, text)
  }

  async threadReply(
    threadTs: string,
    blocks: SlackBlock[],
    text: string
  ): Promise<{ ts: string }> {
    try {
      const result = await this.client.chat.postMessage({
        channel: this.channelId,
        blocks,
        text,
        thread_ts: threadTs,
      })
      logger.info({ threadTs, ts: result.ts }, 'Thread reply posted')
      return { ts: result.ts! }
    } catch (error) {
      logger.warn({ threadTs, error }, 'Thread not found, posting to channel instead')
      const result = await this.client.chat.postMessage({
        channel: this.channelId,
        blocks,
        text,
      })
      return { ts: result.ts! }
    }
  }

  async updateMessage(
    ts: string,
    blocks: SlackBlock[],
    text: string
  ): Promise<void> {
    await this.client.chat.update({
      channel: this.channelId,
      ts,
      blocks,
      text,
    })
    logger.info({ ts }, 'Message updated')
  }

  async getThreadTs(prUrl: string): Promise<string | null> {
    const cached = this.threadMap.get(prUrl)
    if (cached) return cached

    if (this.redis) {
      const stored = await this.redis.get(`slack:thread:${prUrl}`)
      if (stored) {
        this.threadMap.set(prUrl, stored)
        return stored
      }
    }

    return null
  }

  async setThreadTs(prUrl: string, ts: string): Promise<void> {
    this.threadMap.set(prUrl, ts)
    if (this.redis) {
      await this.redis.set(`slack:thread:${prUrl}`, ts)
    }
    logger.info({ prUrl, ts }, 'Thread mapping stored')
  }

  private async postWithRetry(
    blocks: SlackBlock[],
    text: string
  ): Promise<string> {
    try {
      const result = await this.client.chat.postMessage({
        channel: this.channelId,
        blocks,
        text,
      })
      logger.info({ ts: result.ts }, 'Message posted')
      return result.ts!
    } catch (error) {
      logger.warn({ error }, 'Slack API failure, retrying in 1s')
      await this.delay(RETRY_DELAY_MS)
      const result = await this.client.chat.postMessage({
        channel: this.channelId,
        blocks,
        text,
      })
      logger.info({ ts: result.ts }, 'Message posted on retry')
      return result.ts!
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}
