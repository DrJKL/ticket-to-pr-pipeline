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

/**
 * Context information about the agent/machine performing an operation.
 * Captured automatically by the pipeline client.
 */
export interface AgentContext {
  /** System hostname (e.g., "gjp8", "desktop-ubuntu") */
  hostname: string
  /** Optional friendly VM identifier from VM_ID env var */
  vm_id?: string
  /** Current working directory when operation was performed */
  cwd: string
  /** Git repository root path (or cwd if not in a git repo) */
  repo_path: string
  /** ISO timestamp when context was captured */
  timestamp?: string
}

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
  /** Context from when ticket was first created */
  origin_context: AgentContext | null
  /** Context from the most recent state transition */
  last_context: AgentContext | null
  created_at: Date
  updated_at: Date
  completed_at: Date | null
  metadata: Record<string, unknown>
  locked_by: string | null
  locked_at: Date | null
  lock_expires_at: Date | null
  branch: string | null
  working_repo: string | null
}
