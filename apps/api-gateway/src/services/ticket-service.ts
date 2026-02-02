import { getPool } from '@pipeline/db';
import type { Ticket, TicketState } from '@pipeline/shared';
import type { CreateTicketInput, ListTicketsQuery } from '../types/index.js';

export async function createTicket(
  input: CreateTicketInput,
  agentId: string | null
): Promise<Ticket> {
  const pool = getPool();

  const result = await pool.query<Ticket>(
    `INSERT INTO tickets (notion_page_id, title, source, agent_vm_id, metadata)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (notion_page_id) DO UPDATE SET
       title = COALESCE(EXCLUDED.title, tickets.title),
       agent_vm_id = COALESCE(EXCLUDED.agent_vm_id, tickets.agent_vm_id),
       metadata = tickets.metadata || EXCLUDED.metadata,
       updated_at = NOW()
     RETURNING *`,
    [
      input.notion_page_id,
      input.title || null,
      input.source,
      agentId,
      JSON.stringify(input.metadata || {}),
    ]
  );

  return result.rows[0];
}

export async function getTicketById(id: string): Promise<Ticket | null> {
  const pool = getPool();

  const result = await pool.query<Ticket>('SELECT * FROM tickets WHERE id = $1', [id]);

  return result.rows[0] || null;
}

export async function findByNotionId(notionPageId: string): Promise<Ticket | null> {
  const pool = getPool();

  const result = await pool.query<Ticket>('SELECT * FROM tickets WHERE notion_page_id = $1', [
    notionPageId,
  ]);

  return result.rows[0] || null;
}

export async function listTickets(
  query: ListTicketsQuery
): Promise<{ tickets: Ticket[]; total: number }> {
  const pool = getPool();

  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIndex = 1;

  if (query.state) {
    conditions.push(`state = $${paramIndex++}`);
    params.push(query.state);
  }

  if (query.agent_id) {
    conditions.push(`agent_vm_id = $${paramIndex++}`);
    params.push(query.agent_id);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*) FROM tickets ${whereClause}`,
    params
  );

  const total = parseInt(countResult.rows[0].count, 10);

  params.push(query.limit, query.offset);

  const result = await pool.query<Ticket>(
    `SELECT * FROM tickets ${whereClause} 
     ORDER BY updated_at DESC 
     LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
    params
  );

  return { tickets: result.rows, total };
}

export async function transitionState(
  id: string,
  toState: TicketState,
  agentId: string | null,
  trigger?: string
): Promise<Ticket> {
  const pool = getPool();
  const actor = agentId || 'system';
  const triggerValue = trigger || 'api';

  const result = await pool.query<Ticket>(
    `SELECT * FROM transition_state($1::uuid, $2::text, $3, $4)`,
    [id, toState, triggerValue, actor]
  );

  if (result.rows.length === 0) {
    throw new Error('Ticket not found or transition failed');
  }

  return result.rows[0];
}

export async function setPRCreated(
  id: string,
  prUrl: string,
  agentId: string | null
): Promise<Ticket> {
  const prUrlMatch = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);

  if (!prUrlMatch) {
    throw new Error('Invalid GitHub PR URL format');
  }

  const [, repo, prNumber] = prUrlMatch;

  const pool = getPool();

  const result = await pool.query<Ticket>(
    `UPDATE tickets 
     SET github_pr_url = $1, 
         github_repo = $2, 
         github_pr_number = $3,
         updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [prUrl, repo, parseInt(prNumber, 10), id]
  );

  if (result.rows.length === 0) {
    throw new Error('Ticket not found');
  }

  const ticket = result.rows[0];

  return transitionState(id, 'PR_CREATED', agentId, 'PR created');
}
