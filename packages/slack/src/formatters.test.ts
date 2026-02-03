import { describe, expect, it } from 'vitest'
import {
  formatMaxRetries,
  formatNotification,
  formatPRMerged,
  formatSyncFailure,
  formatTicketBlocked,
} from './formatters.js'
import type { SlackNotification } from './types.js'

describe('formatPRMerged', () => {
  it('formats a basic PR merged notification', () => {
    const notification: SlackNotification = {
      type: 'PR_MERGED',
      ticketId: 'ticket-123',
      title: 'Fix authentication bug',
      notionUrl: 'https://notion.so/ticket-123',
      prUrl: 'https://github.com/org/repo/pull/42',
      prNumber: 42,
    }

    const result = formatPRMerged(notification)

    expect(result.text).toContain('PR #42 merged')
    expect(result.text).toContain('Fix authentication bug')
    expect(result.blocks).toHaveLength(2)
    expect(result.blocks[0]).toEqual({
      type: 'header',
      text: { type: 'plain_text', text: '✅ PR Merged', emoji: true },
    })
  })

  it('includes context block when mergedAt and cycleTime are provided', () => {
    const notification: SlackNotification = {
      type: 'PR_MERGED',
      ticketId: 'ticket-123',
      prNumber: 42,
      metadata: { mergedAt: '2026-02-03T10:00:00Z', cycleTime: '2 days' },
    }

    const result = formatPRMerged(notification)

    expect(result.blocks).toHaveLength(3)
    expect(result.blocks[2]).toMatchObject({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: expect.stringContaining('Merged at') }],
    })
  })

  it('handles missing URLs gracefully', () => {
    const notification: SlackNotification = {
      type: 'PR_MERGED',
      ticketId: 'ticket-123',
      prNumber: 42,
    }

    const result = formatPRMerged(notification)

    expect(result.blocks[1]).toMatchObject({
      type: 'section',
      fields: expect.arrayContaining([
        { type: 'mrkdwn', text: '*Ticket:*\nticket-123' },
        { type: 'mrkdwn', text: '*PR:*\n#42' },
      ]),
    })
  })
})

describe('formatMaxRetries', () => {
  it('formats a max retries notification', () => {
    const notification: SlackNotification = {
      type: 'MAX_RETRIES',
      ticketId: 'ticket-456',
      error: 'Connection timeout',
      metadata: { retryCount: 5, action: 'notion-sync' },
    }

    const result = formatMaxRetries(notification)

    expect(result.text).toContain('Max retries exceeded')
    expect(result.text).toContain('ticket-456')
    expect(result.blocks[0]).toEqual({
      type: 'header',
      text: { type: 'plain_text', text: '🚨 Max Retries Exceeded', emoji: true },
    })
    expect(result.blocks[1]).toMatchObject({
      type: 'section',
      fields: expect.arrayContaining([
        { type: 'mrkdwn', text: '*Action:*\nnotion-sync' },
        { type: 'mrkdwn', text: '*Retry Count:*\n5' },
      ]),
    })
  })

  it('uses defaults for missing metadata', () => {
    const notification: SlackNotification = {
      type: 'MAX_RETRIES',
      ticketId: 'ticket-456',
    }

    const result = formatMaxRetries(notification)

    expect(result.blocks[1]).toMatchObject({
      type: 'section',
      fields: expect.arrayContaining([
        { type: 'mrkdwn', text: '*Action:*\nprocessing' },
        { type: 'mrkdwn', text: '*Retry Count:*\nunknown' },
      ]),
    })
  })
})

describe('formatTicketBlocked', () => {
  it('formats a ticket blocked notification with action button', () => {
    const notification: SlackNotification = {
      type: 'TICKET_BLOCKED',
      ticketId: 'ticket-789',
      title: 'Add new feature',
      notionUrl: 'https://notion.so/ticket-789',
      metadata: { blockReason: 'Waiting on design approval' },
    }

    const result = formatTicketBlocked(notification)

    expect(result.text).toContain('Ticket "Add new feature" is now blocked')
    expect(result.blocks).toHaveLength(3)
    expect(result.blocks[0]).toEqual({
      type: 'header',
      text: { type: 'plain_text', text: '🚧 Ticket Blocked', emoji: true },
    })
    expect(result.blocks[2]).toMatchObject({
      type: 'actions',
      elements: [{ type: 'button', text: { type: 'plain_text', text: 'View in Notion' } }],
    })
  })

  it('omits action button when notionUrl is missing', () => {
    const notification: SlackNotification = {
      type: 'TICKET_BLOCKED',
      ticketId: 'ticket-789',
    }

    const result = formatTicketBlocked(notification)

    expect(result.blocks).toHaveLength(2)
  })
})

describe('formatSyncFailure', () => {
  it('formats a sync failure notification', () => {
    const notification: SlackNotification = {
      type: 'SYNC_FAILURE',
      ticketId: 'ticket-321',
      error: 'API rate limit exceeded',
      metadata: { syncType: 'GitHub sync' },
    }

    const result = formatSyncFailure(notification)

    expect(result.text).toContain('GitHub sync failed')
    expect(result.text).toContain('ticket-321')
    expect(result.blocks[0]).toEqual({
      type: 'header',
      text: { type: 'plain_text', text: '❌ Sync Failed', emoji: true },
    })
    expect(result.blocks[1]).toMatchObject({
      type: 'section',
      fields: expect.arrayContaining([{ type: 'mrkdwn', text: '*Sync Type:*\nGitHub sync' }]),
    })
  })
})

describe('formatNotification', () => {
  it('dispatches to correct formatter based on type', () => {
    const prMerged = formatNotification({
      type: 'PR_MERGED',
      ticketId: 't1',
      prNumber: 1,
    })
    expect(prMerged.text).toContain('PR #1 merged')

    const maxRetries = formatNotification({
      type: 'MAX_RETRIES',
      ticketId: 't2',
    })
    expect(maxRetries.text).toContain('Max retries exceeded')

    const blocked = formatNotification({
      type: 'TICKET_BLOCKED',
      ticketId: 't3',
    })
    expect(blocked.text).toContain('blocked')

    const syncFailure = formatNotification({
      type: 'SYNC_FAILURE',
      ticketId: 't4',
    })
    expect(syncFailure.text).toContain('failed')
  })
})
