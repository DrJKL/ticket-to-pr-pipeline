import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { createLogger } from '@pipeline/logger'

import { authMiddleware } from './middleware/auth.js'
import { rateLimitMiddleware } from './middleware/rate-limit.js'
import { loggingMiddleware } from './middleware/logging.js'
import { corsMiddleware } from './middleware/cors.js'
import { metricsMiddleware } from './middleware/metrics.js'

import { health } from './routes/health.js'
import { tickets } from './routes/tickets.js'
import { sync } from './routes/sync.js'
import { claim } from './routes/claim.js'
import { publicRoutes } from './routes/public.js'
import { metrics } from './routes/metrics.js'
import { orchestrator } from './routes/orchestrator.js'

const log = createLogger({ service: 'api-gateway' })

const app = new Hono()

app.use('*', corsMiddleware)
app.use('*', logger())
app.use('*', loggingMiddleware)
app.use('*', metricsMiddleware)

app.route('/health', health)
app.route('/metrics', metrics)
app.route('/public', publicRoutes)

const v1 = new Hono()

v1.use('*', authMiddleware)
v1.use(
  '*',
  rateLimitMiddleware({
    windowMs: 60 * 1000,
    max: 100,
    keyPrefix: 'api-gateway',
  })
)

v1.route('/health', health)
v1.route('/tickets', tickets)
v1.route('/tickets', claim)
v1.route('/sync', sync)
v1.route('/orchestrator', orchestrator)

app.route('/v1', v1)

app.notFound((c) => {
  return c.json({ error: 'Not Found' }, 404)
})

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse()
  }
  log.error({ err }, 'Unhandled error')
  return c.json({ error: 'Internal Server Error' }, 500)
})

export { app }
