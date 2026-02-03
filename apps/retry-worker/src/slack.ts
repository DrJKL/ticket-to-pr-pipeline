import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'retry-worker' });

export interface SlackAlertMessage {
  ticket_id: string;
  action: string;
  error: string;
  retry_count: number;
}

export async function sendSlackAlert(
  webhookUrl: string,
  message: SlackAlertMessage
): Promise<void> {
  const payload = {
    text: `🚨 Dead Letter Queue Alert`,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '🚨 Max Retries Exceeded',
          emoji: true,
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Ticket ID:*\n${message.ticket_id}`,
          },
          {
            type: 'mrkdwn',
            text: `*Action:*\n${message.action}`,
          },
          {
            type: 'mrkdwn',
            text: `*Retry Count:*\n${message.retry_count}`,
          },
          {
            type: 'mrkdwn',
            text: `*Error:*\n\`\`\`${message.error}\`\`\``,
          },
        ],
      },
    ],
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    logger.error(
      { status: response.status, statusText: response.statusText },
      'Failed to send Slack alert'
    );
  }
}
