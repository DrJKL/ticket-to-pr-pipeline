import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockGitHubPR, createMockRedis, resetOrchestratorCounter } from '@pipeline/shared'
import { GitHubPoller } from './github-poller.js'
import type { GitHubPollerConfig } from './github-poller.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createMockOctokit() {
  return {
    rest: {
      pulls: { list: vi.fn().mockResolvedValue({ data: [] }) },
      issues: { list: vi.fn().mockResolvedValue({ data: [] }) },
      repos: {
        getCombinedStatusForRef: vi.fn().mockResolvedValue({ data: { state: 'success' } }),
      },
    },
  }
}

const DEFAULT_CONFIG: GitHubPollerConfig = {
  githubUser: 'c-byrne',
  repos: ['owner/repo'],
  pollIntervalMs: 30_000,
}

describe('GitHubPoller Integration', () => {
  let octokit: ReturnType<typeof createMockOctokit>

  beforeEach(() => {
    resetOrchestratorCounter()
    octokit = createMockOctokit()
  })

  it('stores and retrieves dedup set from Redis', async () => {
    const sets = new Map<string, Set<string>>()
    const redis = {
      ...createMockRedis(),
      sadd: vi.fn(async (key: string, ...members: string[]) => {
        if (!sets.has(key)) sets.set(key, new Set())
        const s = sets.get(key)!
        let added = 0
        for (const m of members) {
          if (!s.has(m)) {
            s.add(m)
            added++
          }
        }
        return added
      }),
      sismember: vi.fn(async (key: string, member: string) => {
        return sets.get(key)?.has(member) ? 1 : 0
      }),
    }
    const poller = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

    const pr = createMockGitHubPR({
      number: 42,
      requested_reviewers: [{ login: 'c-byrne' }],
    })
    octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

    // First poll adds to Redis
    const events1 = await poller.poll()
    expect(events1).toHaveLength(1)

    // Verify stored in Redis
    const isMember = await redis.sismember('poller:known:prs', 'owner/repo#42')
    expect(isMember).toBe(1)

    // Second poll finds it in Redis, no new events
    const events2 = await poller.poll()
    expect(events2).toHaveLength(0)
  })

  it('survives Redis connection failure (falls back to in-memory)', async () => {
    const failingRedis = {
      sadd: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      sismember: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    }
    const poller = new GitHubPoller({
      octokit,
      redis: failingRedis,
      config: DEFAULT_CONFIG,
    })

    const pr = createMockGitHubPR({
      number: 99,
      requested_reviewers: [{ login: 'c-byrne' }],
    })
    octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

    // Should succeed despite Redis failure
    const events1 = await poller.poll()
    expect(events1).toHaveLength(1)

    // Second poll should still deduplicate via in-memory fallback
    const events2 = await poller.poll()
    expect(events2).toHaveLength(0)
  })

  it('handles concurrent polls without duplicate events', async () => {
    const poller = new GitHubPoller({ octokit, config: DEFAULT_CONFIG })

    const pr = createMockGitHubPR({
      number: 77,
      requested_reviewers: [{ login: 'c-byrne' }],
    })
    octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

    // Launch two polls concurrently — mutex should block second
    const [result1, result2] = await Promise.all([poller.poll(), poller.poll()])

    // One should succeed, one should be empty (mutex skip)
    const totalEvents = result1.length + result2.length
    expect(totalEvents).toBe(1)
  })
})
