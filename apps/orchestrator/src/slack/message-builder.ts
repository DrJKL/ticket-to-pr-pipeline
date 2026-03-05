import type { ReviewFinding } from '../types.js'

// Slack Block Kit types (self-contained)
export interface SlackBlock {
  type: 'section' | 'actions' | 'divider' | 'header' | 'context'
  text?: { type: 'mrkdwn' | 'plain_text'; text: string }
  elements?: SlackElement[]
  accessory?: SlackElement
  block_id?: string
  fields?: { type: 'mrkdwn' | 'plain_text'; text: string }[]
}

export interface SlackElement {
  type: 'button' | 'checkboxes' | 'static_select' | 'overflow'
  text?: { type: 'plain_text'; text: string; emoji?: boolean }
  action_id?: string
  value?: string
  style?: 'primary' | 'danger'
  options?: SlackOption[]
}

export interface SlackOption {
  text: { type: 'plain_text'; text: string }
  value: string
  description?: { type: 'plain_text'; text: string }
}

export interface SlackMessage {
  blocks: SlackBlock[]
  text: string
}

// Input types
export interface PlanApprovalInput {
  ticketId: string
  ticketTitle: string
  source: 'notion' | 'github'
  planSummary: string
}

export interface ReviewFindingsInput {
  prUrl: string
  prTitle: string
  prAuthor: string
  repo: string
  findings: ReviewFinding[]
}

export interface EscalationInput {
  issueDescription: string
  ticketId: string
  workerId: string
  sessionName: string
}

export interface BriefingStats {
  pendingReviews: number
  pendingApprovals: number
  activeMaintenanceLoops: number
  inProgressTickets: number
  completedToday: number
}

export interface ThreadUpdateInput {
  prUrl: string
  ciStatus: 'passing' | 'failing' | 'pending'
  unresolvedComments: number
  maintenanceCycle: number
  readyToMerge: boolean
}

export interface WeeklyStats {
  prsMerged: number
  avgCycleTimeHours: number
  escalationCount: number
  topFailureModes: { mode: string; count: number }[]
  totalTicketsCompleted: number
}

const BLOCK_TEXT_LIMIT = 3000
const FINDING_TEXT_LIMIT = 500
const MAX_FINDINGS_SHOWN = 20

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text
  return text.slice(0, limit - 3) + '...'
}

export function buildPlanApprovalMessage(input: PlanApprovalInput): SlackMessage {
  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '📋 Plan Approval Required' },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Ticket:* ${input.ticketTitle}` },
        { type: 'mrkdwn', text: `*ID:* ${input.ticketId}` },
        { type: 'mrkdwn', text: `*Source:* ${input.source}` },
      ],
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: truncate(input.planSummary, BLOCK_TEXT_LIMIT),
      },
    },
    { type: 'divider' },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Approve', emoji: true },
          action_id: 'plan_approve',
          value: input.ticketId,
          style: 'primary',
        },
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Reject', emoji: true },
          action_id: 'plan_reject',
          value: input.ticketId,
          style: 'danger',
        },
      ],
    },
  ]

  return {
    blocks,
    text: `Plan approval required for ${input.ticketTitle}`,
  }
}

export function buildReviewFindingsMessage(input: ReviewFindingsInput): SlackMessage {
  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🔍 Review Findings' },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*PR:* <${input.prUrl}|${input.prTitle}>` },
        { type: 'mrkdwn', text: `*Author:* ${input.prAuthor}` },
        { type: 'mrkdwn', text: `*Repo:* ${input.repo}` },
      ],
    },
    { type: 'divider' },
  ]

  const shown = input.findings.slice(0, MAX_FINDINGS_SHOWN)
  const remaining = input.findings.length - shown.length

  const checkboxOptions: SlackOption[] = shown.map((f, i) => ({
    text: {
      type: 'plain_text' as const,
      text: truncate(
        `${i + 1}. [${f.severity}] ${f.file}:${f.line} — ${f.body}`,
        FINDING_TEXT_LIMIT
      ),
    },
    value: `finding_${f.index}`,
  }))

  blocks.push({
    type: 'section',
    text: { type: 'mrkdwn', text: '*Select findings to include:*' },
    accessory: {
      type: 'checkboxes',
      action_id: 'review_findings_select',
      options: checkboxOptions,
    },
  })

  if (remaining > 0) {
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'button',
          text: {
            type: 'plain_text',
            text: `+${remaining} more findings not shown`,
          },
        },
      ],
    })
  }

  blocks.push(
    { type: 'divider' },
    {
      type: 'actions',
      elements: [
        {
          type: 'static_select',
          action_id: 'review_submit',
          text: { type: 'plain_text', text: 'Select event type' },
          options: [
            { text: { type: 'plain_text', text: 'Comment' }, value: 'COMMENT' },
            { text: { type: 'plain_text', text: 'Approve' }, value: 'APPROVE' },
            {
              text: { type: 'plain_text', text: 'Request Changes' },
              value: 'REQUEST_CHANGES',
            },
          ],
        },
      ],
    }
  )

  return {
    blocks,
    text: `Review findings for ${input.prTitle}`,
  }
}

export function buildEscalationMessage(input: EscalationInput): SlackMessage {
  const deeplink = `amp attach ${input.workerId} ${input.sessionName}`

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🚨 Escalation' },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: input.issueDescription,
      },
    },
    { type: 'divider' },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Open Session', emoji: true },
          action_id: 'escalation_open_session',
          value: deeplink,
          style: 'primary',
        },
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Retry', emoji: true },
          action_id: 'escalation_retry',
          value: input.ticketId,
        },
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Skip', emoji: true },
          action_id: 'escalation_skip',
          value: input.ticketId,
        },
      ],
    },
  ]

  return {
    blocks,
    text: `Escalation: ${input.issueDescription}`,
  }
}

export function buildMorningBriefing(stats: BriefingStats): SlackMessage {
  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '☀️ Morning Briefing' },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Pending Reviews:* ${stats.pendingReviews}` },
        { type: 'mrkdwn', text: `*Pending Approvals:* ${stats.pendingApprovals}` },
        { type: 'mrkdwn', text: `*Maintenance Loops:* ${stats.activeMaintenanceLoops}` },
        { type: 'mrkdwn', text: `*In Progress:* ${stats.inProgressTickets}` },
        { type: 'mrkdwn', text: `*Completed Today:* ${stats.completedToday}` },
      ],
    },
    { type: 'divider' },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: 'View Dashboard', emoji: true },
          action_id: 'briefing_dashboard',
        },
        {
          type: 'button',
          text: { type: 'plain_text', text: 'Process Queue', emoji: true },
          action_id: 'briefing_process_queue',
        },
      ],
    },
  ]

  return {
    blocks,
    text: `Morning briefing: ${stats.pendingReviews} reviews, ${stats.pendingApprovals} approvals, ${stats.inProgressTickets} in progress`,
  }
}

export function buildThreadUpdate(input: ThreadUpdateInput): SlackMessage {
  const ciEmoji = input.ciStatus === 'passing' ? '✅' : input.ciStatus === 'failing' ? '❌' : '⏳'

  const parts = [
    `*CI:* ${ciEmoji} ${input.ciStatus}`,
    `*Unresolved Comments:* ${input.unresolvedComments}`,
    `*Maintenance Cycle:* ${input.maintenanceCycle}`,
  ]

  if (input.readyToMerge) {
    parts.push('*Status:* ready to merge 🚀')
  }

  const blocks: SlackBlock[] = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: parts.join('\n'),
      },
    },
  ]

  if (input.prUrl) {
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'button',
          text: { type: 'plain_text', text: input.prUrl },
        },
      ],
    })
  }

  return {
    blocks,
    text: `PR update: CI ${input.ciStatus}${input.readyToMerge ? ' — ready to merge 🚀' : ''}`,
  }
}

export function buildWeeklyRetrospective(stats: WeeklyStats): SlackMessage {
  const failureModeLines = stats.topFailureModes.map((fm) => `• ${fm.mode}: ${fm.count}`).join('\n')

  const blocks: SlackBlock[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '📊 Weekly Retrospective' },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*PRs Merged:* ${stats.prsMerged}` },
        { type: 'mrkdwn', text: `*Avg Cycle Time:* ${stats.avgCycleTimeHours}h` },
        { type: 'mrkdwn', text: `*Escalations:* ${stats.escalationCount}` },
        { type: 'mrkdwn', text: `*Tickets Completed:* ${stats.totalTicketsCompleted}` },
      ],
    },
    { type: 'divider' },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Top Failure Modes:*\n${failureModeLines || '_None_'}`,
      },
    },
  ]

  return {
    blocks,
    text: `Weekly retrospective: ${stats.prsMerged} PRs merged, ${stats.escalationCount} escalations`,
  }
}
