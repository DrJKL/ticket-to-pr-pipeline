import type { SlackBlock, SlackMessage, SlackNotification } from './types.js'

export function formatPRMerged(notification: SlackNotification): SlackMessage {
  const { title, notionUrl, prUrl, prNumber, metadata } = notification

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '✅ PR Merged', emoji: true },
    },
    {
      type: 'section',
      fields: [
        {
          type: 'mrkdwn',
          text: `*Ticket:*\n${notionUrl ? `<${notionUrl}|${title || notification.ticketId}>` : title || notification.ticketId}`,
        },
        {
          type: 'mrkdwn',
          text: `*PR:*\n${prUrl ? `<${prUrl}|#${prNumber}>` : `#${prNumber}`}`,
        },
      ],
    },
  ]

  const contextElements: string[] = []
  if (metadata?.mergedAt) {
    contextElements.push(`Merged at ${metadata.mergedAt}`)
  }
  if (metadata?.cycleTime) {
    contextElements.push(`Cycle time: ${metadata.cycleTime}`)
  }

  if (contextElements.length > 0) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: contextElements.join(' | ') }],
    })
  }

  return {
    text: `✅ PR #${prNumber} merged for "${title || notification.ticketId}"`,
    blocks,
  }
}

export function formatMaxRetries(notification: SlackNotification): SlackMessage {
  const { ticketId, error, metadata } = notification
  const retryCount = metadata?.retryCount ?? 'unknown'
  const action = (metadata?.action as string) ?? 'processing'

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🚨 Max Retries Exceeded', emoji: true },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Ticket ID:*\n${ticketId}` },
        { type: 'mrkdwn', text: `*Action:*\n${action}` },
        { type: 'mrkdwn', text: `*Retry Count:*\n${retryCount}` },
        { type: 'mrkdwn', text: `*Error:*\n\`\`\`${error || 'Unknown error'}\`\`\`` },
      ],
    },
  ]

  return {
    text: `🚨 Max retries exceeded for ticket ${ticketId}`,
    blocks,
  }
}

export function formatTicketBlocked(notification: SlackNotification): SlackMessage {
  const { ticketId, title, notionUrl, metadata } = notification
  const blockReason = (metadata?.blockReason as string) ?? 'No reason provided'

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🚧 Ticket Blocked', emoji: true },
    },
    {
      type: 'section',
      fields: [
        {
          type: 'mrkdwn',
          text: `*Ticket:*\n${notionUrl ? `<${notionUrl}|${title || ticketId}>` : title || ticketId}`,
        },
        { type: 'mrkdwn', text: `*Blocked By:*\n${blockReason}` },
      ],
    },
  ]

  if (notionUrl) {
    blocks.push({
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'View in Notion', emoji: true },
          url: notionUrl,
        },
      ],
    })
  }

  return {
    text: `🚧 Ticket "${title || ticketId}" is now blocked`,
    blocks,
  }
}

export function formatSyncFailure(notification: SlackNotification): SlackMessage {
  const { ticketId, error, metadata } = notification
  const syncType = (metadata?.syncType as string) ?? 'Notion sync'

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '❌ Sync Failed', emoji: true },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Ticket:*\n${ticketId}` },
        { type: 'mrkdwn', text: `*Sync Type:*\n${syncType}` },
        { type: 'mrkdwn', text: `*Error:*\n\`\`\`${error || 'Unknown error'}\`\`\`` },
      ],
    },
  ]

  return {
    text: `❌ ${syncType} failed for ticket ${ticketId}`,
    blocks,
  }
}

export function formatNotification(notification: SlackNotification): SlackMessage {
  switch (notification.type) {
    case 'PR_MERGED':
      return formatPRMerged(notification)
    case 'MAX_RETRIES':
      return formatMaxRetries(notification)
    case 'TICKET_BLOCKED':
      return formatTicketBlocked(notification)
    case 'SYNC_FAILURE':
      return formatSyncFailure(notification)
    default: {
      const _exhaustive: never = notification.type
      throw new Error(`Unknown notification type: ${_exhaustive}`)
    }
  }
}
