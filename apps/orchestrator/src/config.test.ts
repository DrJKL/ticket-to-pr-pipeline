import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { loadConfig } from './config.js'

describe('loadConfig', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('defaults (no env vars, no overrides)', () => {
    it('returns all default values', () => {
      const config = loadConfig()

      expect(config.mode).toBe('shadow')
      expect(config.githubPollIntervalMs).toBe(300_000)
      expect(config.notionPollIntervalMs).toBe(300_000)
      expect(config.settleTimerMs).toBe(1_800_000)
      expect(config.settleTimerMaxMs).toBe(14_400_000)
      expect(config.maintenanceIntervalMs).toBe(1_200_000)
      expect(config.maxMaintenanceCycles).toBe(3)
      expect(config.maxRetries).toBe(3)
      expect(config.slackChannelId).toBe('')
      expect(config.githubUser).toBe('')
      expect(config.notionDatabaseId).toBe('')
    })
  })

  describe('empty overrides object returns all defaults', () => {
    it('behaves identically to no-arg call', () => {
      const noArg = loadConfig()
      const emptyArg = loadConfig({})

      expect(noArg).toEqual(emptyArg)
    })
  })

  describe('mode field', () => {
    it('defaults to shadow when neither env var nor override is set', () => {
      const config = loadConfig()
      expect(config.mode).toBe('shadow')
    })

    it('env var takes precedence over override', () => {
      vi.stubEnv('ORCHESTRATOR_MODE', 'live')
      const config = loadConfig({ mode: 'shadow' })
      expect(config.mode).toBe('live')
    })

    it('override takes precedence over default', () => {
      const config = loadConfig({ mode: 'live' })
      expect(config.mode).toBe('live')
    })
  })

  describe('env vars take precedence over overrides', () => {
    it('githubPollIntervalMs from env', () => {
      vi.stubEnv('GITHUB_POLL_INTERVAL_MS', '5000')
      const config = loadConfig({ githubPollIntervalMs: 9999 })
      expect(config.githubPollIntervalMs).toBe(5000)
    })

    it('notionPollIntervalMs from env', () => {
      vi.stubEnv('NOTION_POLL_INTERVAL_MS', '7000')
      const config = loadConfig({ notionPollIntervalMs: 9999 })
      expect(config.notionPollIntervalMs).toBe(7000)
    })

    it('settleTimerMs from env', () => {
      vi.stubEnv('SETTLE_TIMER_MS', '60000')
      const config = loadConfig({ settleTimerMs: 9999 })
      expect(config.settleTimerMs).toBe(60000)
    })

    it('settleTimerMaxMs from env', () => {
      vi.stubEnv('SETTLE_TIMER_MAX_MS', '120000')
      const config = loadConfig({ settleTimerMaxMs: 9999 })
      expect(config.settleTimerMaxMs).toBe(120000)
    })

    it('maintenanceIntervalMs from env', () => {
      vi.stubEnv('MAINTENANCE_INTERVAL_MS', '30000')
      const config = loadConfig({ maintenanceIntervalMs: 9999 })
      expect(config.maintenanceIntervalMs).toBe(30000)
    })

    it('maxMaintenanceCycles from env', () => {
      vi.stubEnv('MAX_MAINTENANCE_CYCLES', '10')
      const config = loadConfig({ maxMaintenanceCycles: 5 })
      expect(config.maxMaintenanceCycles).toBe(10)
    })

    it('maxRetries from env', () => {
      vi.stubEnv('MAX_RETRIES', '7')
      const config = loadConfig({ maxRetries: 2 })
      expect(config.maxRetries).toBe(7)
    })

    it('slackChannelId from env', () => {
      vi.stubEnv('SLACK_CHANNEL_ID', 'C-ENV')
      const config = loadConfig({ slackChannelId: 'C-OVERRIDE' })
      expect(config.slackChannelId).toBe('C-ENV')
    })

    it('githubUser from env', () => {
      vi.stubEnv('GITHUB_USER', 'env-user')
      const config = loadConfig({ githubUser: 'override-user' })
      expect(config.githubUser).toBe('env-user')
    })

    it('notionDatabaseId from env', () => {
      vi.stubEnv('NOTION_DATABASE_ID', 'db-env')
      const config = loadConfig({ notionDatabaseId: 'db-override' })
      expect(config.notionDatabaseId).toBe('db-env')
    })
  })

  describe('overrides take precedence over defaults', () => {
    it('applies all overrides', () => {
      const config = loadConfig({
        mode: 'live',
        githubPollIntervalMs: 1000,
        notionPollIntervalMs: 2000,
        settleTimerMs: 3000,
        settleTimerMaxMs: 4000,
        maintenanceIntervalMs: 5000,
        maxMaintenanceCycles: 6,
        maxRetries: 7,
        slackChannelId: 'C-OVER',
        githubUser: 'over-user',
        notionDatabaseId: 'db-over',
      })

      expect(config.mode).toBe('live')
      expect(config.githubPollIntervalMs).toBe(1000)
      expect(config.notionPollIntervalMs).toBe(2000)
      expect(config.settleTimerMs).toBe(3000)
      expect(config.settleTimerMaxMs).toBe(4000)
      expect(config.maintenanceIntervalMs).toBe(5000)
      expect(config.maxMaintenanceCycles).toBe(6)
      expect(config.maxRetries).toBe(7)
      expect(config.slackChannelId).toBe('C-OVER')
      expect(config.githubUser).toBe('over-user')
      expect(config.notionDatabaseId).toBe('db-over')
    })
  })

  describe('number fields: env var is 0 or NaN falls back to override', () => {
    it('empty string env var (Number("") === 0, falsy) falls back to override', () => {
      vi.stubEnv('GITHUB_POLL_INTERVAL_MS', '')
      const config = loadConfig({ githubPollIntervalMs: 42000 })
      expect(config.githubPollIntervalMs).toBe(42000)
    })

    it('NaN env var falls back to override', () => {
      vi.stubEnv('SETTLE_TIMER_MS', 'not-a-number')
      const config = loadConfig({ settleTimerMs: 99000 })
      expect(config.settleTimerMs).toBe(99000)
    })

    it('env var "0" (Number("0") === 0, falsy) falls back to override', () => {
      vi.stubEnv('MAX_RETRIES', '0')
      const config = loadConfig({ maxRetries: 5 })
      expect(config.maxRetries).toBe(5)
    })

    it('NaN env var with no override falls back to default', () => {
      vi.stubEnv('MAX_MAINTENANCE_CYCLES', 'abc')
      const config = loadConfig()
      expect(config.maxMaintenanceCycles).toBe(3)
    })
  })

  describe('string fields: env var ?? override ?? empty string', () => {
    it('undefined env var with no override returns empty string', () => {
      const config = loadConfig()
      expect(config.slackChannelId).toBe('')
      expect(config.githubUser).toBe('')
      expect(config.notionDatabaseId).toBe('')
    })

    it('explicit empty string env var still wins over override (empty string is not nullish)', () => {
      vi.stubEnv('SLACK_CHANNEL_ID', '')
      const config = loadConfig({ slackChannelId: 'C-OVERRIDE' })
      // '' is not nullish, so ?? does NOT fall through
      expect(config.slackChannelId).toBe('')
    })
  })
})
