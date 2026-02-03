import type { Ticket, TicketState } from './types.js'

export interface MockTicketOptions {
  id?: string
  notion_page_id?: string | null
  github_issue_url?: string | null
  github_issue_id?: number | null
  github_issue_repo?: string | null
  state?: TicketState
  title?: string
  github_pr_url?: string | null
  github_pr_number?: number | null
  github_repo?: string | null
  source?: 'notion' | 'github'
  agent_vm_id?: string | null
  metadata?: Record<string, unknown>
}

let ticketCounter = 0

export function createMockTicket(options: MockTicketOptions = {}): Ticket {
  ticketCounter++
  const now = new Date()

  return {
    id: options.id ?? `test-ticket-${ticketCounter}`,
    notion_page_id: options.notion_page_id ?? `notion-page-${ticketCounter}`,
    github_issue_url: options.github_issue_url ?? null,
    github_issue_id: options.github_issue_id ?? null,
    github_issue_repo: options.github_issue_repo ?? null,
    state: options.state ?? 'INTAKE',
    previous_state: null,
    state_changed_at: now,
    title: options.title ?? `Test Ticket ${ticketCounter}`,
    source: options.source ?? 'notion',
    github_pr_url: options.github_pr_url ?? null,
    github_pr_number: options.github_pr_number ?? null,
    github_repo: options.github_repo ?? null,
    notion_status: null,
    notion_synced_at: null,
    notion_sync_error: null,
    agent_vm_id: options.agent_vm_id ?? null,
    created_at: now,
    updated_at: now,
    completed_at: null,
    metadata: options.metadata ?? {},
    locked_by: null,
    locked_at: null,
    lock_expires_at: null,
  }
}

export function resetTicketCounter(): void {
  ticketCounter = 0
}

export interface MockQueryResult<T> {
  rows: T[]
  rowCount: number
  command: string
  oid: number
  fields: never[]
}

export function createMockQueryResult<T>(rows: T[]): MockQueryResult<T> {
  return {
    rows,
    rowCount: rows.length,
    command: 'SELECT',
    oid: 0,
    fields: [],
  }
}

export interface MockPool {
  query: ReturnType<typeof import('vitest').vi.fn>
  end: ReturnType<typeof import('vitest').vi.fn>
}

export function createMockPool(vi: typeof import('vitest').vi): MockPool {
  return {
    query: vi.fn(),
    end: vi.fn().mockResolvedValue(undefined),
  }
}

export const TEST_FIXTURES = {
  validNotionPageId: 'abc123def456',
  validTicketId: '550e8400-e29b-41d4-a716-446655440000',
  validPRUrl: 'https://github.com/owner/repo/pull/123',
  validAgentId: 'agent-test-001',

  tickets: {
    intake: (): Ticket => createMockTicket({ state: 'INTAKE', title: 'Intake Ticket' }),
    research: (): Ticket => createMockTicket({ state: 'RESEARCH', title: 'Research Ticket' }),
    planning: (): Ticket => createMockTicket({ state: 'PLANNING', title: 'Planning Ticket' }),
    implementation: (): Ticket =>
      createMockTicket({ state: 'IMPLEMENTATION', title: 'Implementation Ticket' }),
    prCreated: (): Ticket =>
      createMockTicket({
        state: 'PR_CREATED',
        title: 'PR Created Ticket',
        github_pr_url: 'https://github.com/owner/repo/pull/42',
        github_pr_number: 42,
        github_repo: 'owner/repo',
      }),
    done: (): Ticket => createMockTicket({ state: 'DONE', title: 'Done Ticket' }),
    blocked: (): Ticket => createMockTicket({ state: 'BLOCKED', title: 'Blocked Ticket' }),
  },
} as const
