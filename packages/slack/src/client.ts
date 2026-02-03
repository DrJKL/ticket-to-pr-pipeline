import { createLogger } from '@pipeline/logger'
import { formatNotification } from './formatters.js'
import type { SlackMessage, SlackNotification } from './types.js'

const logger = createLogger({ service: 'slack-client' })

export interface SlackClientOptions {
  webhookUrl: string
}

export class SlackClient {
  private readonly webhookUrl: string

  constructor(options: SlackClientOptions) {
    this.webhookUrl = options.webhookUrl
  }

  async send(notification: SlackNotification): Promise<boolean> {
    const message = formatNotification(notification)
    return this.sendMessage(message)
  }

  async sendMessage(message: SlackMessage): Promise<boolean> {
    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
      })

      if (!response.ok) {
        logger.error(
          { status: response.status, statusText: response.statusText },
          'Failed to send Slack message'
        )
        return false
      }

      logger.debug({ type: message.text.substring(0, 50) }, 'Slack message sent')
      return true
    } catch (err) {
      logger.error({ err }, 'Error sending Slack message')
      return false
    }
  }
}
