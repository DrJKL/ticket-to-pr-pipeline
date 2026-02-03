export const TICKET_STATES = [
  'INTAKE',
  'RESEARCH',
  'PLANNING',
  'IMPLEMENTATION',
  'PR_CREATED',
  'DONE',
  'BLOCKED',
  'ABANDONED',
  'FAILED',
] as const

export type TicketState = (typeof TICKET_STATES)[number]

export const VALID_TRANSITIONS: Record<TicketState, TicketState[]> = {
  INTAKE: ['RESEARCH', 'BLOCKED', 'ABANDONED'],
  RESEARCH: ['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PLANNING: ['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED'],
  IMPLEMENTATION: ['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED'],
  PR_CREATED: ['DONE', 'IMPLEMENTATION', 'ABANDONED', 'FAILED'],
  DONE: [],
  BLOCKED: ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'ABANDONED'],
  ABANDONED: ['INTAKE'],
  FAILED: ['INTAKE', 'RESEARCH'],
}

export interface Ticket {
  id: string
  notion_page_id: string | null
  github_issue_url: string | null
  github_issue_id: number | null
  github_issue_repo: string | null
  github_pr_url: string | null
  github_pr_number: number | null
  github_repo: string | null
  state: TicketState
  previous_state: TicketState | null
  state_changed_at: Date
  notion_status: string | null
  notion_synced_at: Date | null
  notion_sync_error: string | null
  title: string | null
  source: 'notion' | 'github'
  agent_vm_id: string | null
  created_at: Date
  updated_at: Date
  completed_at: Date | null
  metadata: Record<string, unknown>
  locked_by: string | null
  locked_at: Date | null
  lock_expires_at: Date | null
}
