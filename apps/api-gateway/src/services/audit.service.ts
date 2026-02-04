import { getPool } from '@pipeline/db'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'audit' })

export interface AuditLogEntry {
  agentId: string
  action: string
  resourceType: string
  resourceId?: string | null
  requestPath: string
  requestMethod: string
  requestBody?: Record<string, unknown> | null
  responseStatus?: number
  ipAddress?: string | null
  userAgent?: string | null
  durationMs?: number
  errorMessage?: string | null
}

export function logMutation(entry: AuditLogEntry): void {
  setImmediate(async () => {
    try {
      const pool = getPool()
      await pool.query(
        `INSERT INTO audit_log (
          agent_id, action, resource_type, resource_id,
          request_path, request_method, request_body,
          response_status, ip_address, user_agent,
          duration_ms, error_message
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          entry.agentId,
          entry.action,
          entry.resourceType,
          entry.resourceId ?? null,
          entry.requestPath,
          entry.requestMethod,
          entry.requestBody ? JSON.stringify(entry.requestBody) : null,
          entry.responseStatus ?? null,
          entry.ipAddress ?? null,
          entry.userAgent ?? null,
          entry.durationMs ?? null,
          entry.errorMessage ?? null,
        ]
      )
    } catch (err) {
      logger.error({ err, entry }, 'Failed to write audit log')
    }
  })
}
