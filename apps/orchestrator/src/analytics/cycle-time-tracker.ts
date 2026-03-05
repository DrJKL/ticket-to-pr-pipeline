import { getPool } from '@pipeline/db'

export type Phase = 'intake' | 'research' | 'planning' | 'implementation' | 'review' | 'merge'

export interface PhaseRecord {
  ticketId: string
  phase: string
  startedAt: Date
  completedAt: Date | null
  durationMs: number | null
}

export interface CycleTimeResult {
  totalMs: number
  phases: PhaseRecord[]
}

export interface AggregateStats {
  averageMs: number
  medianMs: number
  p90Ms: number
  count: number
}

export interface AggregateFilter {
  startDate?: Date
  endDate?: Date
  source?: 'notion' | 'github'
}

export async function recordPhaseStart(ticketId: string, phase: Phase): Promise<void> {
  const pool = getPool()
  await pool.query(
    'INSERT INTO cycle_time_phases (ticket_id, phase, started_at) VALUES ($1, $2, $3)',
    [ticketId, phase, new Date()]
  )
}

export async function recordPhaseEnd(ticketId: string, phase: Phase): Promise<void> {
  const pool = getPool()
  const now = new Date()

  const { rows } = await pool.query(
    'SELECT started_at FROM cycle_time_phases WHERE ticket_id = $1 AND phase = $2',
    [ticketId, phase]
  )

  const startedAt = new Date(rows[0].started_at)
  const durationMs = now.getTime() - startedAt.getTime()

  await pool.query(
    'UPDATE cycle_time_phases SET completed_at = $1, duration_ms = $2 WHERE ticket_id = $3 AND phase = $4',
    [now, durationMs, ticketId, phase]
  )
}

export async function getCycleTime(ticketId: string): Promise<CycleTimeResult> {
  const pool = getPool()
  const { rows } = await pool.query(
    'SELECT ticket_id, phase, started_at, completed_at, duration_ms FROM cycle_time_phases WHERE ticket_id = $1 ORDER BY started_at ASC',
    [ticketId]
  )

  const phases: PhaseRecord[] = rows.map((row: Record<string, unknown>) => ({
    ticketId: row.ticket_id as string,
    phase: row.phase as string,
    startedAt: new Date(row.started_at as string),
    completedAt: row.completed_at ? new Date(row.completed_at as string) : null,
    durationMs: row.duration_ms as number | null,
  }))

  const totalMs = phases.reduce((sum, p) => sum + (p.durationMs ?? 0), 0)

  return { totalMs, phases }
}

export async function getAggregateStats(filter?: AggregateFilter): Promise<AggregateStats> {
  const pool = getPool()

  const conditions: string[] = []
  const params: unknown[] = []
  let paramIndex = 1

  if (filter?.startDate) {
    conditions.push(`started_at >= $${paramIndex++}`)
    params.push(filter.startDate)
  }
  if (filter?.endDate) {
    conditions.push(`started_at <= $${paramIndex++}`)
    params.push(filter.endDate)
  }
  if (filter?.source) {
    conditions.push(`source = $${paramIndex++}`)
    params.push(filter.source)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

  const { rows } = await pool.query(
    `SELECT ticket_id, SUM(duration_ms) as total_ms FROM cycle_time_phases ${whereClause} GROUP BY ticket_id HAVING SUM(duration_ms) IS NOT NULL`,
    params
  )

  if (rows.length === 0) {
    return { averageMs: 0, medianMs: 0, p90Ms: 0, count: 0 }
  }

  const totals = rows
    .map((r: Record<string, unknown>) => Number(r.total_ms))
    .sort((a: number, b: number) => a - b)

  const count = totals.length
  const averageMs = totals.reduce((sum: number, v: number) => sum + v, 0) / count
  const medianMs =
    count % 2 === 1
      ? totals[Math.floor(count / 2)]
      : (totals[count / 2 - 1] + totals[count / 2]) / 2
  const p90Index = Math.ceil(count * 0.9) - 1
  const p90Ms = totals[p90Index]

  return { averageMs, medianMs, p90Ms, count }
}
