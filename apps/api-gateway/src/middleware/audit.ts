import { Context, Next } from 'hono'
import { logMutation } from '../services/audit.service.js'

export interface AuditConfig {
  action: string
  resourceType: string
  getResourceId?: (c: Context) => string | null
  getRequestBody?: (c: Context) => Record<string, unknown> | null
}

export function auditMiddleware(config: AuditConfig) {
  return async (c: Context, next: Next) => {
    const start = Date.now()

    await next()

    const method = c.req.method
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return
    }

    const auth = c.get('auth')
    const agentId = auth?.agentId ?? 'anonymous'

    const durationMs = Date.now() - start
    const status = c.res.status
    const isError = status >= 400

    let errorMessage: string | null = null
    if (isError) {
      try {
        const clonedRes = c.res.clone()
        const body = await clonedRes.json()
        errorMessage =
          (body as { error?: string; message?: string })?.error ??
          (body as { message?: string })?.message ??
          null
      } catch {
        errorMessage = null
      }
    }

    const resourceId = config.getResourceId?.(c) ?? null

    let requestBody: Record<string, unknown> | null = null
    if (config.getRequestBody) {
      requestBody = config.getRequestBody(c)
    }

    logMutation({
      agentId,
      action: config.action,
      resourceType: config.resourceType,
      resourceId,
      requestPath: c.req.path,
      requestMethod: method,
      requestBody,
      responseStatus: status,
      ipAddress: c.req.header('X-Forwarded-For') ?? c.req.header('X-Real-IP') ?? null,
      userAgent: c.req.header('User-Agent') ?? null,
      durationMs,
      errorMessage,
    })
  }
}
