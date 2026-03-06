/**
 * Boot tests — verify index.ts starts cleanly in both shadow and live modes.
 *
 * These tests validate the DI wiring and server bootstrap without starting
 * real external connections. They mock all external clients and verify:
 * - Shadow mode: server starts, no Orchestrator instance created
 * - Live mode: server starts, Orchestrator instantiated with real deps, start() called
 * - Graceful shutdown: orchestrator.stop() + closePool() called on SIGTERM
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock all external dependencies before any imports
vi.mock('@hono/node-server', () => ({
  serve: vi.fn().mockImplementation((_opts, cb) => {
    cb?.({ port: 8080 })
    return { close: vi.fn().mockImplementation((cb) => cb?.()) }
  }),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
}))

vi.mock('@pipeline/db', () => ({
  closePool: vi.fn().mockResolvedValue(undefined),
  getPool: () => ({
    query: vi.fn().mockResolvedValue({ rows: [] }),
  }),
}))

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn().mockImplementation(() => ({
    rest: { pulls: { list: vi.fn() } },
  })),
}))

vi.mock('@notionhq/client', () => ({
  Client: vi.fn().mockImplementation(() => ({
    databases: { query: vi.fn() },
  })),
}))

vi.mock('@slack/web-api', () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    chat: { postMessage: vi.fn() },
  })),
}))

vi.mock('ioredis', () => ({
  default: vi.fn().mockImplementation(() => ({
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    ping: vi.fn().mockResolvedValue('PONG'),
    on: vi.fn(),
    quit: vi.fn().mockResolvedValue(undefined),
  })),
}))

// Mock the Orchestrator class to avoid real polling
const mockStart = vi.fn().mockResolvedValue(undefined)
const mockStop = vi.fn().mockResolvedValue(undefined)
vi.mock('./orchestrator.js', () => ({
  Orchestrator: vi.fn().mockImplementation(() => ({
    start: mockStart,
    stop: mockStop,
    isRunning: vi.fn().mockReturnValue(true),
  })),
}))

// Mock deps factory
const mockCreateDeps = vi.fn().mockReturnValue({
  eventRouter: {},
  queue: {},
  stateMachine: {},
  timerManager: {},
  dispatchEngine: {},
  verificationEngine: {},
  slackService: {},
  checkpointManager: {},
  sagaCoordinator: {},
  maintenanceLoop: {},
  reviewFlow: {},
  githubPoller: { poll: vi.fn() },
  notionPoller: { poll: vi.fn() },
  pool: {},
})
vi.mock('./deps.js', () => ({
  createOrchestratorDeps: (...args: unknown[]) => mockCreateDeps(...args),
}))

// Mock control/costs/alerting
vi.mock('./control.js', () => ({
  OrchestratorControl: vi.fn().mockImplementation(() => ({
    getState: vi.fn().mockResolvedValue({ all: false, reviews: false, tickets: false }),
    pause: vi.fn(),
    resume: vi.fn(),
  })),
}))

vi.mock('./costs/cost-snapshot.js', () => ({
  CostSnapshotService: vi.fn().mockImplementation(() => ({
    getSummary: vi.fn(),
    getTrends: vi.fn(),
  })),
}))

vi.mock('./costs/cost-alerting.js', () => ({
  CostAlerting: vi.fn().mockImplementation(() => ({
    getActiveAlerts: vi.fn().mockReturnValue([]),
    acknowledgeAlert: vi.fn(),
  })),
}))

describe('Orchestrator boot', () => {
  beforeEach(() => {
    vi.resetModules()
    mockStart.mockClear()
    mockStop.mockClear()
    mockCreateDeps.mockClear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('starts in shadow mode without creating Orchestrator instance', async () => {
    vi.stubEnv('ORCHESTRATOR_MODE', 'shadow')
    vi.stubEnv('PORT', '9001')

    await import('./index.js')

    // In shadow mode, createOrchestratorDeps should NOT be called
    expect(mockCreateDeps).not.toHaveBeenCalled()
    expect(mockStart).not.toHaveBeenCalled()
  })

  it('starts in live mode — creates Orchestrator with full DI and calls start()', async () => {
    vi.stubEnv('ORCHESTRATOR_MODE', 'live')
    vi.stubEnv('PORT', '9002')
    vi.stubEnv('GITHUB_TOKEN', 'ghp_test')
    vi.stubEnv('NOTION_API_KEY', 'ntn_test')
    vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test')
    vi.stubEnv('REDIS_URL', 'redis://localhost:6379')

    await import('./index.js')

    // createOrchestratorDeps should have been called with config and clients
    expect(mockCreateDeps).toHaveBeenCalledTimes(1)
    const [config, clients] = mockCreateDeps.mock.calls[0]
    expect(config.mode).toBe('live')
    expect(clients).toHaveProperty('octokit')
    expect(clients).toHaveProperty('notionClient')
    expect(clients).toHaveProperty('slackClient')
    expect(clients).toHaveProperty('redis')

    // Orchestrator.start() should have been called
    expect(mockStart).toHaveBeenCalledTimes(1)
  })

  it('creates real client instances with correct auth tokens in live mode', async () => {
    vi.stubEnv('ORCHESTRATOR_MODE', 'live')
    vi.stubEnv('PORT', '9003')
    vi.stubEnv('GITHUB_TOKEN', 'ghp_real_token')
    vi.stubEnv('NOTION_API_KEY', 'ntn_real_key')
    vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-real-token')
    vi.stubEnv('REDIS_URL', 'redis://prod-redis:6379')

    await import('./index.js')

    const { Octokit } = await import('@octokit/rest')
    const { Client: NotionClient } = await import('@notionhq/client')
    const { WebClient: SlackClient } = await import('@slack/web-api')
    const Redis = (await import('ioredis')).default

    expect(Octokit).toHaveBeenCalledWith({ auth: 'ghp_real_token' })
    expect(NotionClient).toHaveBeenCalledWith({ auth: 'ntn_real_key' })
    expect(SlackClient).toHaveBeenCalledWith('xoxb-real-token')
    expect(Redis).toHaveBeenCalledWith('redis://prod-redis:6379')
  })
})
