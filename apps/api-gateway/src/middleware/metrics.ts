import { Context, Next } from 'hono'
import { recordRequest } from '../services/metrics.js'

function normalizeRoute(path: string): string {
  return path
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/\d+/g, '/:id')
}

export async function metricsMiddleware(c: Context, next: Next) {
  const start = Date.now()

  await next()

  const latency = Date.now() - start
  const route = `${c.req.method} ${normalizeRoute(c.req.path)}`
  const status = c.res.status

  recordRequest(route, status, latency)
}
