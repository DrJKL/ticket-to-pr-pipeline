import { Hono } from 'hono'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'api-gateway' })

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_INTERNAL_URL || 'http://orchestrator:8080'

const orchestrator = new Hono()

orchestrator.all('/*', async (c) => {
  // c.req.path is the full URL path (e.g. /v1/orchestrator/status)
  // Extract just the sub-path after the last /orchestrator segment
  const path = c.req.path.replace(/^.*\/orchestrator/, '') || '/'
  const target = `${ORCHESTRATOR_URL}/api${path}`

  const headers = new Headers(c.req.raw.headers)
  headers.delete('host')

  try {
    const upstream = await fetch(target, {
      method: c.req.method,
      headers,
      body: ['GET', 'HEAD'].includes(c.req.method) ? undefined : c.req.raw.body,
      duplex: 'half',
    })

    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') || 'application/json',
      },
    })
  } catch (err) {
    logger.error({ err, path: target }, 'Orchestrator proxy error')
    return c.json({ error: 'Orchestrator unavailable' }, 502)
  }
})

export { orchestrator }
