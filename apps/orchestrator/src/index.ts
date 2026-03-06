import { serve } from '@hono/node-server'
import { createLogger } from '@pipeline/logger'
import { closePool } from '@pipeline/db'
import { loadConfig } from './config.js'
import { createApp } from './server.js'
import { Orchestrator } from './orchestrator.js'
import { OrchestratorControl } from './control.js'
import { CostSnapshotService } from './costs/cost-snapshot.js'
import { CostAlerting } from './costs/cost-alerting.js'

const logger = createLogger({ service: 'orchestrator' })
const config = loadConfig()
const port = parseInt(process.env.PORT || '8080', 10)

// Create operational services (always available, even without full DI)
const control = new OrchestratorControl()
const costService = new CostSnapshotService()
const alerting = new CostAlerting()

const app = createApp(config, { control, costService, alerting })

const orchestrator: Orchestrator | null = null

// Only wire up full orchestrator in live mode with all env vars present
if (config.mode === 'live') {
  logger.info({}, 'Live mode — orchestrator DI wiring deferred until external clients available')
  // Full DI wiring happens when createOrchestratorDeps is called with real clients
  // For now, the HTTP server + control endpoints are available immediately
}

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    logger.info({ port: info.port, mode: config.mode }, 'Orchestrator started')
  }
)

async function gracefulShutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated')

  if (orchestrator) {
    await orchestrator.stop()
    logger.info({}, 'Orchestrator stopped')
  }

  await closePool()

  server.close(() => {
    logger.info('HTTP server closed')
    process.exit(0)
  })

  setTimeout(() => {
    logger.error('Forced shutdown after timeout')
    process.exit(1)
  }, 10000)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))
