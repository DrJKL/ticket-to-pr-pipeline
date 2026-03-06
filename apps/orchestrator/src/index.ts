import { serve } from '@hono/node-server'
import { createLogger } from '@pipeline/logger'
import { closePool } from '@pipeline/db'
import { Octokit } from '@octokit/rest'
import { Client as NotionClient } from '@notionhq/client'
import { WebClient as SlackClient } from '@slack/web-api'
import Redis from 'ioredis'
import { loadConfig } from './config.js'
import { createApp } from './server.js'
import { Orchestrator } from './orchestrator.js'
import { OrchestratorControl } from './control.js'
import { CostSnapshotService } from './costs/cost-snapshot.js'
import { CostAlerting } from './costs/cost-alerting.js'
import { createOrchestratorDeps } from './deps.js'

const logger = createLogger({ service: 'orchestrator' })
const config = loadConfig()
const port = parseInt(process.env.PORT || '8080', 10)

// Create operational services (always available, even without full DI)
const control = new OrchestratorControl()
const costService = new CostSnapshotService()
const alerting = new CostAlerting()

const app = createApp(config, { control, costService, alerting })

let orchestrator: Orchestrator | null = null

// Wire up full orchestrator in live mode with real clients
if (config.mode === 'live') {
  const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN })
  const notionClient = new NotionClient({ auth: process.env.NOTION_API_KEY })
  const slackClient = new SlackClient(process.env.SLACK_BOT_TOKEN)
  const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')

  const deps = createOrchestratorDeps(config, { octokit, notionClient, slackClient, redis })
  orchestrator = new Orchestrator(config, deps)

  orchestrator.start().catch((err) => {
    logger.error({ err }, 'Failed to start orchestrator')
  })

  logger.info({}, 'Live mode — orchestrator started with full DI')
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
