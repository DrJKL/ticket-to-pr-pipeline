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

export interface AgentContext {
  hostname: string
  vm_id?: string
  cwd: string
  repo_path: string
  timestamp?: string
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
  state_changed_at: string
  notion_status: string | null
  notion_synced_at: string | null
  notion_sync_error: string | null
  title: string | null
  source: 'notion' | 'github'
  agent_vm_id: string | null
  origin_context: AgentContext | null
  last_context: AgentContext | null
  created_at: string
  updated_at: string
  completed_at: string | null
  metadata: Record<string, unknown>
  branch: string | null
  working_repo: string | null
}

export interface TicketListResponse {
  tickets: Ticket[]
  total: number
  limit: number
  offset: number
}

export interface HealthResponse {
  status: 'healthy' | 'unhealthy'
  timestamp: string
}

export type WorkflowType = 'all' | 'reviews' | 'tickets'
