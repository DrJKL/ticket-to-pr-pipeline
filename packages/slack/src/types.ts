export type NotificationType = 'PR_MERGED' | 'MAX_RETRIES' | 'TICKET_BLOCKED' | 'SYNC_FAILURE'

export interface SlackNotification {
  type: NotificationType
  ticketId: string
  title?: string
  notionUrl?: string
  prUrl?: string
  prNumber?: number
  error?: string
  metadata?: Record<string, unknown>
}

export interface SlackTextObject {
  type: 'plain_text' | 'mrkdwn'
  text: string
  emoji?: boolean
}

export interface SlackHeaderBlock {
  type: 'header'
  text: SlackTextObject
}

export interface SlackSectionBlock {
  type: 'section'
  text?: SlackTextObject
  fields?: SlackTextObject[]
}

export interface SlackContextBlock {
  type: 'context'
  elements: SlackTextObject[]
}

export interface SlackButtonElement {
  type: 'button'
  text: SlackTextObject
  url: string
  action_id?: string
}

export interface SlackActionsBlock {
  type: 'actions'
  elements: SlackButtonElement[]
}

export interface SlackDividerBlock {
  type: 'divider'
}

export type SlackBlock =
  | SlackHeaderBlock
  | SlackSectionBlock
  | SlackContextBlock
  | SlackActionsBlock
  | SlackDividerBlock

export interface SlackMessage {
  text: string
  blocks: SlackBlock[]
}

export interface NotificationOutboxRow {
  id: string
  ticket_id: string
  notification_type: NotificationType
  payload: Record<string, unknown>
  published: boolean
  published_at: Date | null
  retry_count: number
  error: string | null
  created_at: Date
}

export interface InsertNotificationParams {
  ticketId: string
  type: NotificationType
  payload: Record<string, unknown>
}
