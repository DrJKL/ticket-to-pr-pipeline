import { Hono } from 'hono'
import type { OrchestratorConfig } from './config.js'
import type { WorkflowType, PauseState } from './control.js'
import type { CostSummary, CostTrend } from './costs/cost-snapshot.js'
import type { CostAlert } from './costs/cost-alerting.js'

export interface ServerControl {
  getState(): Promise<PauseState>
  pause(workflow: WorkflowType, actor: string, reason?: string): Promise<PauseState>
  resume(workflow: WorkflowType, actor: string, reason?: string): Promise<PauseState>
}

export interface ServerCostService {
  getSummary(): Promise<CostSummary>
  getTrends(days: number): Promise<CostTrend[]>
}

export interface ServerAlerting {
  getActiveAlerts(): CostAlert[]
  acknowledgeAlert(id: string): boolean
}

export interface ServerDeps {
  control?: ServerControl
  costService?: ServerCostService
  alerting?: ServerAlerting
}

export function createApp(config: OrchestratorConfig, deps: ServerDeps = {}) {
  const app = new Hono()

  // Health endpoints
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

  // API endpoints for dashboard
  app.get('/api/status', async (c) => {
    if (!deps.control) {
      return c.json({ error: 'Control not configured' }, 503)
    }
    const pauseState = await deps.control.getState()
    return c.json({
      mode: config.mode,
      running: true,
      paused: pauseState,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    })
  })

  app.post('/api/pause', async (c) => {
    if (!deps.control) {
      return c.json({ error: 'Control not configured' }, 503)
    }
    const body = await c.req.json<{ workflow?: WorkflowType; actor?: string; reason?: string }>()
    const workflow = body.workflow ?? 'all'
    const actor = body.actor ?? 'dashboard'
    const result = await deps.control.pause(workflow, actor, body.reason)
    return c.json({ success: true, paused: result })
  })

  app.post('/api/resume', async (c) => {
    if (!deps.control) {
      return c.json({ error: 'Control not configured' }, 503)
    }
    const body = await c.req.json<{ workflow?: WorkflowType; actor?: string; reason?: string }>()
    const workflow = body.workflow ?? 'all'
    const actor = body.actor ?? 'dashboard'
    const result = await deps.control.resume(workflow, actor, body.reason)
    return c.json({ success: true, paused: result })
  })

  app.get('/api/costs', async (c) => {
    if (!deps.costService) {
      return c.json({ error: 'Cost service not configured' }, 503)
    }
    const days = parseInt(c.req.query('days') ?? '30', 10)
    const [summary, trends] = await Promise.all([
      deps.costService.getSummary(),
      deps.costService.getTrends(days),
    ])
    return c.json({ summary, trends })
  })

  app.get('/api/alerts', async (c) => {
    if (!deps.alerting) {
      return c.json({ error: 'Alerting not configured' }, 503)
    }
    const alerts = deps.alerting.getActiveAlerts()
    return c.json({ alerts })
  })

  app.post('/api/alerts/:id/acknowledge', async (c) => {
    if (!deps.alerting) {
      return c.json({ error: 'Alerting not configured' }, 503)
    }
    const id = c.req.param('id')
    const success = deps.alerting.acknowledgeAlert(id)
    if (!success) {
      return c.json({ error: 'Alert not found' }, 404)
    }
    return c.json({ success: true })
  })

  return app
}
