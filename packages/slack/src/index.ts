export { SlackClient, type SlackClientOptions } from './client.js'
export {
  formatMaxRetries,
  formatNotification,
  formatPRMerged,
  formatSyncFailure,
  formatTicketBlocked,
} from './formatters.js'
export {
  insertNotification,
  processNotificationOutbox,
  type ProcessOutboxOptions,
  type ProcessOutboxResult,
} from './outbox.js'
export type {
  InsertNotificationParams,
  NotificationOutboxRow,
  NotificationType,
  SlackActionsBlock,
  SlackBlock,
  SlackButtonElement,
  SlackContextBlock,
  SlackDividerBlock,
  SlackHeaderBlock,
  SlackMessage,
  SlackNotification,
  SlackSectionBlock,
  SlackTextObject,
} from './types.js'
