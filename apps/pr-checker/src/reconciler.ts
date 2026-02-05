import type { Pool } from 'pg'
import { createLogger } from '@pipeline/logger'
import { getOctokit } from './github.js'

const logger = createLogger({ service: 'pr-reconciler' })

const TICKET_ID_PATTERN =
  /Pipeline-Ticket:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

interface StaleTicket {
  id: string
  state: string
  branch: string | null
  working_repo: string | null
  github_issue_repo: string | null
  github_issue_id: number | null
  title: string | null
}

interface ReconcileResult {
  scanned: number
  matched: number
  transitioned: number
  errors: number
}

export async function reconcileStaleTickets(
  pool: Pool,
  stalenessHours: number = 2
): Promise<ReconcileResult> {
  const hours = Math.max(1, Math.floor(stalenessHours) || 2)

  const staleResult = await pool.query<StaleTicket>(
    `
      SELECT 
        t.id,
        t.state,
        t.branch,
        t.working_repo,
        t.github_issue_repo,
        t.github_issue_id,
        t.title
      FROM tickets t
      WHERE t.state IN ('IMPLEMENTATION', 'PLANNING')
        AND t.state_changed_at < NOW() - make_interval(hours => $1)
        AND t.github_pr_url IS NULL
        AND (
          t.branch IS NOT NULL
          OR t.github_issue_id IS NOT NULL
        )
    `,
    [hours]
  )

  const staleTickets = staleResult.rows
  if (staleTickets.length === 0) {
    logger.info('No stale tickets found for reconciliation')
    return { scanned: 0, matched: 0, transitioned: 0, errors: 0 }
  }

  logger.info({ count: staleTickets.length }, 'Found stale tickets for reconciliation')

  const repoTickets = groupByRepo(staleTickets)

  let matched = 0
  let transitioned = 0
  let errors = 0

  for (const [repo, tickets] of repoTickets.entries()) {
    try {
      const prs = await fetchRecentPRs(repo)

      for (const ticket of tickets) {
        const matchedPR = findMatchingPR(ticket, prs, repo)
        if (matchedPR) {
          matched++
          try {
            await attachPRAndTransition(pool, ticket.id, ticket.state, matchedPR, repo)
            transitioned++
            logger.info(
              { ticketId: ticket.id, prNumber: matchedPR.number, repo },
              'Reconciled ticket with PR'
            )
          } catch (err) {
            errors++
            logger.error({ err, ticketId: ticket.id }, 'Failed to transition reconciled ticket')
          }
        }
      }
    } catch (err) {
      errors += tickets.length
      logger.error({ err, repo }, 'Failed to fetch PRs for repo')
    }
  }

  return { scanned: staleTickets.length, matched, transitioned, errors }
}

interface GitHubPR {
  number: number
  html_url: string
  head_branch: string
  body: string | null
  state: string
  merged: boolean
  merged_at: string | null
}

function groupByRepo(tickets: StaleTicket[]): Map<string, StaleTicket[]> {
  const map = new Map<string, StaleTicket[]>()
  for (const ticket of tickets) {
    const repo = ticket.working_repo || ticket.github_issue_repo
    if (!repo) continue
    const existing = map.get(repo) || []
    existing.push(ticket)
    map.set(repo, existing)
  }
  return map
}

async function fetchRecentPRs(repo: string): Promise<GitHubPR[]> {
  const octokit = getOctokit()
  const [owner, repoName] = repo.split('/')

  if (!owner || !repoName) {
    throw new Error(`Invalid repo format: ${repo}`)
  }

  const { data: prs } = await octokit.pulls.list({
    owner,
    repo: repoName,
    state: 'all',
    sort: 'created',
    direction: 'desc',
    per_page: 100,
  })

  return prs.map((pr) => ({
    number: pr.number,
    html_url: pr.html_url,
    head_branch: pr.head.ref,
    body: pr.body,
    state: pr.state,
    merged: pr.merged_at !== null,
    merged_at: pr.merged_at,
  }))
}

function findMatchingPR(
  ticket: StaleTicket,
  prs: GitHubPR[],
  currentRepo: string
): GitHubPR | null {
  for (const pr of prs) {
    if (pr.body) {
      const match = pr.body.match(TICKET_ID_PATTERN)
      if (match && match[1] === ticket.id) {
        return pr
      }
    }
  }

  if (ticket.branch) {
    for (const pr of prs) {
      if (pr.head_branch === ticket.branch) {
        return pr
      }
    }
  }

  if (ticket.github_issue_id) {
    const issuePatterns: RegExp[] = [
      new RegExp(
        `(?:fixes|closes|resolves)\\s+https://github\\.com/[^/]+/[^/]+/issues/${ticket.github_issue_id}\\b`,
        'i'
      ),
    ]

    if (currentRepo === ticket.github_issue_repo) {
      issuePatterns.unshift(
        new RegExp(`(?:fixes|closes|resolves)\\s+#${ticket.github_issue_id}\\b`, 'i')
      )
    }

    for (const pr of prs) {
      if (pr.body) {
        for (const pattern of issuePatterns) {
          if (pattern.test(pr.body)) {
            return pr
          }
        }
      }
    }
  }

  return null
}

async function transitionState(
  client: import('pg').PoolClient,
  ticketId: string,
  targetState: string,
  reason: string
): Promise<void> {
  const result = await client.query<{ success: boolean; error_message: string | null }>(
    `SELECT * FROM transition_state($1, $2, $3, $4, $5)`,
    [ticketId, targetState, reason, 'pr-reconciler', JSON.stringify({ reconciled: true })]
  )

  if (!result.rows[0]?.success) {
    throw new Error(result.rows[0]?.error_message || `Transition to ${targetState} failed`)
  }
}

async function attachPRAndTransition(
  pool: Pool,
  ticketId: string,
  currentState: string,
  pr: GitHubPR,
  repo: string
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    await client.query(
      `UPDATE tickets
       SET github_pr_url = $1,
           github_repo = $2,
           github_pr_number = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [pr.html_url, repo, pr.number, ticketId]
    )

    if (currentState === 'PLANNING') {
      await transitionState(
        client,
        ticketId,
        'IMPLEMENTATION',
        'Reconciler: advancing from PLANNING for PR attachment'
      )
      await transitionState(client, ticketId, 'PR_CREATED', 'Reconciler: PR found on GitHub')
      if (pr.merged) {
        await transitionState(client, ticketId, 'DONE', 'Reconciler: PR found already merged')
      }
    } else if (currentState === 'IMPLEMENTATION') {
      await transitionState(client, ticketId, 'PR_CREATED', 'Reconciler: PR found on GitHub')
      if (pr.merged) {
        await transitionState(client, ticketId, 'DONE', 'Reconciler: PR found already merged')
      }
    }

    const finalState = pr.merged ? 'DONE' : 'PR_CREATED'
    const idempotencyKey = `reconcile:${ticketId}:${pr.number}`
    await client.query(
      `
      INSERT INTO sync_outbox (ticket_id, action, payload, idempotency_key)
      VALUES ($1, $2, $3, $4)
    `,
      [
        ticketId,
        'UPDATE_NOTION_STATUS',
        JSON.stringify({ state: finalState, prNumber: pr.number, reconciled: true }),
        idempotencyKey,
      ]
    )

    await client.query('COMMIT')
    logger.info({ ticketId, targetState: finalState }, 'Transitioned ticket')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
