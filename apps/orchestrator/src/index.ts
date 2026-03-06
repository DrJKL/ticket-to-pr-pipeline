import { serve } from '@hono/node-server'
import { createLogger } from '@pipeline/logger'
import { loadConfig } from './config.js'
import { createApp } from './server.js'

const logger = createLogger({ service: 'orchestrator' })
const config = loadConfig()
const port = parseInt(process.env.PORT || '8080', 10)

const app = createApp(config)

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
