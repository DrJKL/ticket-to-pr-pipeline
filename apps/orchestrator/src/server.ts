import { Hono } from 'hono'
import type { OrchestratorConfig } from './config.js'

export function createApp(config: OrchestratorConfig) {
  const app = new Hono()

  app.get('/health', (c) => {
    return c.json({
      status: 'ok',
      mode: config.mode,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    })
  })

  app.get('/ready', (c) => {
    return c.json({ status: 'ready', mode: config.mode })
  })

  app.get('/', (c) => {
    return c.json({
      service: 'orchestrator',
      mode: config.mode,
      version: '0.1.0',
    })
  })

  return app
}
