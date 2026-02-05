import { getPool } from '@pipeline/db'
import type { Ticket, TicketState, AgentContext } from '@pipeline/shared'
import type { CreateTicketInput, ListTicketsQuery } from '../types/index.js'

function generateBranchName(title: string | null | undefined, ticketId: string): string {
  if (!title) return `ticket/${ticketId.slice(0, 8)}`
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
  return slug ? `ticket/${slug}` : `ticket/${ticketId.slice(0, 8)}`
}

function parseGitHubIssueUrl(url: string): { repo: string; issueId: number } | null {
  const match = url.match(/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)/)
  if (!match) return null
  return { repo: match[1], issueId: parseInt(match[2], 10) }
}

export async function createTicket(
  input: CreateTicketInput,
  agentId: string | null,
  context?: AgentContext | null
): Promise<Ticket> {
  const pool = getPool()

  let githubIssueRepo: string | null = null
  let githubIssueId: number | null = null

  if (input.github_issue_url) {
    const parsed = parseGitHubIssueUrl(input.github_issue_url)
    if (!parsed) {
      throw new Error('Invalid GitHub issue URL format')
    }
    githubIssueRepo = parsed.repo
    githubIssueId = parsed.issueId
  }

  const contextJson = context ? JSON.stringify(context) : null

  if (input.notion_page_id) {
    const branchName = generateBranchName(input.title, 'pending')
    const result = await pool.query<Ticket>(
      `INSERT INTO tickets (notion_page_id, github_issue_url, github_issue_id, github_issue_repo, title, source, agent_vm_id, metadata, origin_context, last_context, branch, working_repo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $11)
       ON CONFLICT (notion_page_id) WHERE notion_page_id IS NOT NULL DO UPDATE SET
         title = COALESCE(EXCLUDED.title, tickets.title),
         agent_vm_id = COALESCE(EXCLUDED.agent_vm_id, tickets.agent_vm_id),
         github_issue_url = COALESCE(EXCLUDED.github_issue_url, tickets.github_issue_url),
         github_issue_id = COALESCE(EXCLUDED.github_issue_id, tickets.github_issue_id),
         github_issue_repo = COALESCE(EXCLUDED.github_issue_repo, tickets.github_issue_repo),
         branch = COALESCE(tickets.branch, EXCLUDED.branch),
         working_repo = COALESCE(tickets.working_repo, EXCLUDED.working_repo),
         metadata = tickets.metadata || EXCLUDED.metadata,
         last_context = COALESCE(EXCLUDED.last_context, tickets.last_context),
         updated_at = NOW()
       RETURNING *`,
      [
        input.notion_page_id,
        input.github_issue_url || null,
        githubIssueId,
        githubIssueRepo,
        input.title || null,
        input.source,
        agentId,
        JSON.stringify(input.metadata || {}),
        contextJson,
        branchName,
        githubIssueRepo,
      ]
    )
    return result.rows[0]
  }

  const branchName = generateBranchName(input.title, 'pending')
  const result = await pool.query<Ticket>(
    `INSERT INTO tickets (github_issue_url, github_issue_id, github_issue_repo, title, source, agent_vm_id, metadata, origin_context, last_context, branch, working_repo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10)
     ON CONFLICT (github_issue_repo, github_issue_id) WHERE github_issue_id IS NOT NULL DO UPDATE SET
       title = COALESCE(EXCLUDED.title, tickets.title),
       agent_vm_id = COALESCE(EXCLUDED.agent_vm_id, tickets.agent_vm_id),
       branch = COALESCE(tickets.branch, EXCLUDED.branch),
       working_repo = COALESCE(tickets.working_repo, EXCLUDED.working_repo),
       metadata = tickets.metadata || EXCLUDED.metadata,
       last_context = COALESCE(EXCLUDED.last_context, tickets.last_context),
       updated_at = NOW()
     RETURNING *`,
    [
      input.github_issue_url,
      githubIssueId,
      githubIssueRepo,
      input.title || null,
      input.source || 'github',
      agentId,
      JSON.stringify(input.metadata || {}),
      contextJson,
      branchName,
      githubIssueRepo,
    ]
  )

  return result.rows[0]
}

export async function getTicketById(id: string): Promise<Ticket | null> {
  const pool = getPool()

  const result = await pool.query<Ticket>('SELECT * FROM tickets WHERE id = $1', [id])

  return result.rows[0] || null
}

export async function findByNotionId(notionPageId: string): Promise<Ticket | null> {
  const pool = getPool()

  const result = await pool.query<Ticket>('SELECT * FROM tickets WHERE notion_page_id = $1', [
    notionPageId,
  ])

  return result.rows[0] || null
}

export async function findByGitHubIssue(repo: string, issueId: number): Promise<Ticket | null> {
  const pool = getPool()

  const result = await pool.query<Ticket>(
    'SELECT * FROM tickets WHERE github_issue_repo = $1 AND github_issue_id = $2',
    [repo, issueId]
  )

  return result.rows[0] || null
}

export async function listTickets(
  query: ListTicketsQuery
): Promise<{ tickets: Ticket[]; total: number }> {
  const pool = getPool()

  const conditions: string[] = []
  const params: unknown[] = []
  let paramIndex = 1

  if (query.state) {
    conditions.push(`state = $${paramIndex++}`)
    params.push(query.state)
  }

  if (query.agent_id) {
    conditions.push(`agent_vm_id = $${paramIndex++}`)
    params.push(query.agent_id)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*) FROM tickets ${whereClause}`,
    params
  )

  const total = parseInt(countResult.rows[0].count, 10)

  params.push(query.limit, query.offset)

  const result = await pool.query<Ticket>(
    `SELECT * FROM tickets ${whereClause} 
     ORDER BY updated_at DESC 
     LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
    params
  )

  return { tickets: result.rows, total }
}

export async function transitionState(
  id: string,
  toState: TicketState,
  agentId: string | null,
  reason?: string,
  context?: AgentContext | null
): Promise<Ticket> {
  const pool = getPool()

  const contextJson = context ? JSON.stringify(context) : null

  // Call the updated transition_state function with agent context
  const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
    `SELECT * FROM transition_state($1::uuid, $2::text, $3, $4, $5::jsonb, $6::jsonb)`,
    [
      id,
      toState,
      'api_call',
      agentId || 'system',
      JSON.stringify({ reason: reason || null }),
      contextJson,
    ]
  )

  if (transitionResult.rows.length === 0 || !transitionResult.rows[0].success) {
    const errorMsg =
      transitionResult.rows[0]?.error_message || 'Ticket not found or transition failed'
    throw new Error(errorMsg)
  }

  // Fetch and return the updated ticket
  const ticket = await getTicketById(id)
  if (!ticket) {
    throw new Error('Ticket not found after transition')
  }

  return ticket
}

export async function setPRCreated(
  id: string,
  prUrl: string,
  agentId: string | null
): Promise<Ticket> {
  const prUrlMatch = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/)

  if (!prUrlMatch) {
    throw new Error('Invalid GitHub PR URL format')
  }

  const [, repo, prNumber] = prUrlMatch

  const pool = getPool()

  const result = await pool.query<Ticket>(
    `UPDATE tickets 
     SET github_pr_url = $1, 
         github_repo = $2, 
         github_pr_number = $3,
         working_repo = COALESCE(working_repo, $2),
         updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [prUrl, repo, parseInt(prNumber, 10), id]
  )

  if (result.rows.length === 0) {
    throw new Error('Ticket not found')
  }

  return transitionState(id, 'PR_CREATED', agentId, 'PR created')
}

export async function registerBranch(
  id: string,
  branch: string,
  repo: string,
  agentId: string | null
): Promise<Ticket> {
  const pool = getPool()

  const result = await pool.query<Ticket>(
    `UPDATE tickets
     SET branch = $1,
         working_repo = $2,
         github_repo = COALESCE(github_repo, $2),
         agent_vm_id = COALESCE($4, agent_vm_id),
         updated_at = NOW()
     WHERE id = $3
     RETURNING *`,
    [branch, repo, id, agentId]
  )

  if (result.rows.length === 0) {
    throw new Error('Ticket not found')
  }

  return result.rows[0]
}
