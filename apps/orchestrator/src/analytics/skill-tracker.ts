import { getPool } from '@pipeline/db'

const COST_PER_MS = 0.01 / 60_000 // $0.01 per minute

export interface SkillExecution {
  skillName: string
  ticketId: string
  durationMs: number
  success: boolean
  escalated: boolean
  retryCount: number
  errorType: string | null
}

export interface SkillStats {
  skillName: string
  successRate: number
  avgDurationMs: number
  escalationRate: number
  retryRate: number
  totalExecutions: number
}

export interface FailurePattern {
  errorType: string
  count: number
  percentage: number
  affectedSkills: string[]
}

export interface CostData {
  totalCost: number
  costPerTicket: { ticketId: string; cost: number }[]
  costPerPeriod: { period: string; cost: number }[]
}

export interface SkillFilter {
  startDate?: Date
  endDate?: Date
}

export interface CostFilter {
  startDate?: Date
  endDate?: Date
  periodGrouping?: 'day' | 'week' | 'month'
}

export async function recordSkillExecution(data: SkillExecution): Promise<void> {
  const pool = getPool()
  await pool.query(
    'INSERT INTO skill_executions (skill_name, ticket_id, duration_ms, success, escalated, retry_count, error_type) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [
      data.skillName,
      data.ticketId,
      data.durationMs,
      data.success,
      data.escalated,
      data.retryCount,
      data.errorType,
    ]
  )
}

export async function getSkillStats(filter?: SkillFilter): Promise<SkillStats[]> {
  const pool = getPool()

  const conditions: string[] = []
  const params: unknown[] = []
  let paramIndex = 1

  if (filter?.startDate) {
    conditions.push(`created_at >= $${paramIndex++}`)
    params.push(filter.startDate)
  }
  if (filter?.endDate) {
    conditions.push(`created_at <= $${paramIndex++}`)
    params.push(filter.endDate)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

  const { rows } = await pool.query(
    `SELECT skill_name, COUNT(*) as total, AVG(duration_ms) as avg_duration, SUM(CASE WHEN success THEN 1 ELSE 0 END) as successes, SUM(CASE WHEN escalated THEN 1 ELSE 0 END) as escalations, SUM(retry_count) as total_retries FROM skill_executions ${whereClause} GROUP BY skill_name`,
    params
  )

  return rows.map((row: Record<string, unknown>) => {
    const total = Number(row.total)
    return {
      skillName: row.skill_name as string,
      successRate: Number(row.successes) / total,
      avgDurationMs: Number(row.avg_duration),
      escalationRate: Number(row.escalations) / total,
      retryRate: Number(row.total_retries) / total,
      totalExecutions: total,
    }
  })
}

export async function getFailurePatterns(
  filter?: SkillFilter & { topN?: number }
): Promise<FailurePattern[]> {
  const pool = getPool()

  const conditions: string[] = ['success = false', 'error_type IS NOT NULL']
  const params: unknown[] = []
  let paramIndex = 1

  if (filter?.startDate) {
    conditions.push(`created_at >= $${paramIndex++}`)
    params.push(filter.startDate)
  }
  if (filter?.endDate) {
    conditions.push(`created_at <= $${paramIndex++}`)
    params.push(filter.endDate)
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`
  const limit = filter?.topN ?? 10

  const { rows } = await pool.query(
    `SELECT error_type, COUNT(*) as count, array_agg(DISTINCT skill_name) as affected_skills FROM skill_executions ${whereClause} GROUP BY error_type ORDER BY count DESC LIMIT $${paramIndex}`,
    [...params, limit]
  )

  // Get total failure count for percentage calculation
  const totalResult = await pool.query(
    `SELECT COUNT(*) as total FROM skill_executions ${whereClause}`,
    params
  )
  const totalFailures = Number(totalResult.rows[0].total)

  return rows.map((row: Record<string, unknown>) => ({
    errorType: row.error_type as string,
    count: Number(row.count),
    percentage: totalFailures > 0 ? Number(row.count) / totalFailures : 0,
    affectedSkills: row.affected_skills as string[],
  }))
}

export async function getCostData(filter?: CostFilter): Promise<CostData> {
  const pool = getPool()

  const conditions: string[] = []
  const params: unknown[] = []
  let paramIndex = 1

  if (filter?.startDate) {
    conditions.push(`created_at >= $${paramIndex++}`)
    params.push(filter.startDate)
  }
  if (filter?.endDate) {
    conditions.push(`created_at <= $${paramIndex++}`)
    params.push(filter.endDate)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const grouping = filter?.periodGrouping ?? 'day'

  const ticketResult = await pool.query(
    `SELECT ticket_id, SUM(duration_ms) as total_duration FROM skill_executions ${whereClause} GROUP BY ticket_id`,
    params
  )

  const periodResult = await pool.query(
    `SELECT date_trunc('${grouping}', created_at) as period, SUM(duration_ms) as total_duration FROM skill_executions ${whereClause} GROUP BY date_trunc('${grouping}', created_at) ORDER BY period`,
    params
  )

  const costPerTicket = ticketResult.rows.map((row: Record<string, unknown>) => ({
    ticketId: row.ticket_id as string,
    cost: Number(row.total_duration) * COST_PER_MS,
  }))

  const costPerPeriod = periodResult.rows.map((row: Record<string, unknown>) => ({
    period: new Date(row.period as string).toISOString(),
    cost: Number(row.total_duration) * COST_PER_MS,
  }))

  const totalCost = costPerTicket.reduce((sum: number, t: { cost: number }) => sum + t.cost, 0)

  return { totalCost, costPerTicket, costPerPeriod }
}
