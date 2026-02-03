import { getPool } from '@pipeline/db'
import type { Ticket, TicketState } from '@pipeline/shared'

export interface ClaimTicketOptions {
  agentId: string
  preferredStates?: TicketState[]
  leaseDuration?: string
}

export interface ClaimResult {
  ticket: Ticket | null
  leaseExpiresAt: Date | null
}

export interface HeartbeatResult {
  success: boolean
  newExpiresAt: Date | null
  errorMessage: string | null
}

export interface ReleaseResult {
  success: boolean
  errorMessage: string | null
}

export async function claimTicket(options: ClaimTicketOptions): Promise<ClaimResult> {
  const pool = getPool()
  const { agentId, preferredStates, leaseDuration } = options

  const states = preferredStates ?? ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION']
  const duration = leaseDuration ?? '30 minutes'

  const result = await pool.query<Ticket>(
    `SELECT * FROM claim_ticket($1, $2::text[], $3::interval)`,
    [agentId, states, duration]
  )

  if (result.rows.length === 0) {
    return { ticket: null, leaseExpiresAt: null }
  }

  const ticket = result.rows[0]
  return {
    ticket,
    leaseExpiresAt: ticket.lock_expires_at ?? null,
  }
}

export async function heartbeatTicketLock(
  ticketId: string,
  agentId: string,
  extension?: string
): Promise<HeartbeatResult> {
  const pool = getPool()
  const extensionInterval = extension ?? '30 minutes'

  const result = await pool.query<{
    success: boolean
    new_expires_at: Date | null
    error_message: string | null
  }>(`SELECT * FROM heartbeat_ticket_lock($1::uuid, $2, $3::interval)`, [
    ticketId,
    agentId,
    extensionInterval,
  ])

  if (result.rows.length === 0) {
    return {
      success: false,
      newExpiresAt: null,
      errorMessage: 'Heartbeat function returned no result',
    }
  }

  const row = result.rows[0]
  return {
    success: row.success,
    newExpiresAt: row.new_expires_at,
    errorMessage: row.error_message,
  }
}

export async function releaseTicketLock(ticketId: string, agentId: string): Promise<ReleaseResult> {
  const pool = getPool()

  const result = await pool.query<{
    success: boolean
    error_message: string | null
  }>(`SELECT * FROM release_ticket_lock($1::uuid, $2)`, [ticketId, agentId])

  if (result.rows.length === 0) {
    return {
      success: false,
      errorMessage: 'Release function returned no result',
    }
  }

  const row = result.rows[0]
  return {
    success: row.success,
    errorMessage: row.error_message,
  }
}

export async function getTicketLockInfo(ticketId: string): Promise<{
  lockedBy: string | null
  lockedAt: Date | null
  lockExpiresAt: Date | null
  isLocked: boolean
} | null> {
  const pool = getPool()

  const result = await pool.query<{
    locked_by: string | null
    locked_at: Date | null
    lock_expires_at: Date | null
  }>(`SELECT locked_by, locked_at, lock_expires_at FROM tickets WHERE id = $1`, [ticketId])

  if (result.rows.length === 0) {
    return null
  }

  const row = result.rows[0]
  const now = new Date()
  const isLocked =
    row.locked_by !== null && row.lock_expires_at !== null && new Date(row.lock_expires_at) > now

  return {
    lockedBy: row.locked_by,
    lockedAt: row.locked_at,
    lockExpiresAt: row.lock_expires_at,
    isLocked,
  }
}
