import { Hono } from 'hono'
import { getMetricsPrometheus, getMetricsJSON } from '../services/metrics.js'

const metrics = new Hono()

metrics.get('/', (c) => {
  const accept = c.req.header('Accept') || ''

  if (accept.includes('application/json')) {
    return c.json(getMetricsJSON())
  }

  c.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  return c.text(getMetricsPrometheus())
})

metrics.get('/json', (c) => {
  return c.json(getMetricsJSON())
})

export { metrics }
