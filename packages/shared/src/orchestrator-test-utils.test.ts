import { describe, it, expect, beforeEach } from 'vitest'
import {
  createMockOrchestratorEvent,
  createMockPipelineRun,
  createMockCheckpoint,
  createMockWorker,
  createMockDispatchResult,
  createMockVerificationResult,
  createMockTimer,
  createMockMaintenanceCheckResult,
  createMockReviewFinding,
  createMockPlanApprovalCallback,
  createMockReviewSelectionCallback,
  createMockShadowLogEntry,
  createMockGitHubPR,
  createMockGitHubIssue,
  createMockNotionTask,
  createMockOctokit,
  createMockSlackWebClient,
  createMockRedis,
  resetOrchestratorCounter,
} from './orchestrator-test-utils.js'

describe('orchestrator mock factories', () => {
  beforeEach(() => {
    resetOrchestratorCounter()
  })

  describe('createMockOrchestratorEvent', () => {
    it('creates event with default values', () => {
      const event = createMockOrchestratorEvent()

      expect(event.id).toBe('event-1')
      expect(event.type).toBe('NEW_TASK')
      expect(event.source).toBe('notion')
      expect(event.payload).toEqual({})
      expect(event.priority).toBe(3)
      expect(event.idempotencyKey).toBe('idem-1')
      expect(event.createdAt).toBeInstanceOf(Date)
    })

    it('allows overriding all properties', () => {
      const date = new Date('2026-01-01')
      const event = createMockOrchestratorEvent({
        id: 'custom-id',
        type: 'REVIEW_REQUEST',
        source: 'github',
        payload: { pr: 42 },
        priority: 1,
        idempotencyKey: 'custom-key',
        createdAt: date,
      })

      expect(event.id).toBe('custom-id')
      expect(event.type).toBe('REVIEW_REQUEST')
      expect(event.source).toBe('github')
      expect(event.payload).toEqual({ pr: 42 })
      expect(event.priority).toBe(1)
      expect(event.idempotencyKey).toBe('custom-key')
      expect(event.createdAt).toBe(date)
    })

    it('increments counter for unique IDs', () => {
      const event1 = createMockOrchestratorEvent()
      const event2 = createMockOrchestratorEvent()

      expect(event1.id).toBe('event-1')
      expect(event2.id).toBe('event-2')
    })
  })

  describe('createMockPipelineRun', () => {
    it('creates run with default values', () => {
      const run = createMockPipelineRun()

      expect(run.id).toBe('run-1')
      expect(run.ticketId).toBe('ticket-1')
      expect(run.state).toBe('QUEUED')
      expect(run.currentStep).toBeNull()
      expect(run.workerId).toBeNull()
      expect(run.branch).toBeNull()
      expect(run.cycleCount).toBe(0)
      expect(run.startedAt).toBeInstanceOf(Date)
      expect(run.completedAt).toBeNull()
      expect(run.metadata).toEqual({})
    })

    it('allows overriding all properties', () => {
      const started = new Date('2026-01-01')
      const completed = new Date('2026-01-02')
      const run = createMockPipelineRun({
        id: 'custom-run',
        ticketId: 'custom-ticket',
        state: 'IMPLEMENTATION',
        currentStep: 'coding',
        workerId: 'worker-1',
        branch: 'feature/test',
        cycleCount: 2,
        startedAt: started,
        completedAt: completed,
        metadata: { attempt: 1 },
      })

      expect(run.id).toBe('custom-run')
      expect(run.ticketId).toBe('custom-ticket')
      expect(run.state).toBe('IMPLEMENTATION')
      expect(run.currentStep).toBe('coding')
      expect(run.workerId).toBe('worker-1')
      expect(run.branch).toBe('feature/test')
      expect(run.cycleCount).toBe(2)
      expect(run.startedAt).toBe(started)
      expect(run.completedAt).toBe(completed)
      expect(run.metadata).toEqual({ attempt: 1 })
    })
  })

  describe('createMockCheckpoint', () => {
    it('creates checkpoint with default values', () => {
      const cp = createMockCheckpoint()

      expect(cp.id).toBe('checkpoint-1')
      expect(cp.pipelineRunId).toBe('run-1')
      expect(cp.step).toBe('INTAKE')
      expect(cp.state).toBe('completed')
      expect(cp.idempotencyKey).toBe('cp-idem-1')
      expect(cp.metadata).toEqual({})
      expect(cp.createdAt).toBeInstanceOf(Date)
    })

    it('allows overriding all properties', () => {
      const date = new Date('2026-01-01')
      const cp = createMockCheckpoint({
        id: 'cp-custom',
        pipelineRunId: 'run-custom',
        step: 'RESEARCH',
        state: 'in_progress',
        idempotencyKey: 'custom-idem',
        metadata: { info: 'test' },
        createdAt: date,
      })

      expect(cp.id).toBe('cp-custom')
      expect(cp.pipelineRunId).toBe('run-custom')
      expect(cp.step).toBe('RESEARCH')
      expect(cp.state).toBe('in_progress')
      expect(cp.idempotencyKey).toBe('custom-idem')
      expect(cp.metadata).toEqual({ info: 'test' })
      expect(cp.createdAt).toBe(date)
    })
  })

  describe('createMockWorker', () => {
    it('creates worker with default values', () => {
      const worker = createMockWorker()

      expect(worker.id).toBe('worker-1')
      expect(worker.hostname).toBe('worker-1.internal')
      expect(worker.status).toBe('available')
      expect(worker.currentSessions).toBe(0)
      expect(worker.maxSessions).toBe(4)
    })

    it('allows overriding all properties', () => {
      const worker = createMockWorker({
        id: 'w-custom',
        hostname: 'custom.host',
        status: 'busy',
        currentSessions: 3,
        maxSessions: 8,
      })

      expect(worker.id).toBe('w-custom')
      expect(worker.hostname).toBe('custom.host')
      expect(worker.status).toBe('busy')
      expect(worker.currentSessions).toBe(3)
      expect(worker.maxSessions).toBe(8)
    })
  })

  describe('createMockDispatchResult', () => {
    it('creates dispatch result with default values', () => {
      const result = createMockDispatchResult()

      expect(result.workerId).toBe('worker-1')
      expect(result.sessionName).toBe('session-1')
      expect(result.branch).toBe('ticket/1-test')
      expect(result.success).toBe(true)
      expect(result.error).toBeUndefined()
    })

    it('allows overriding all properties', () => {
      const result = createMockDispatchResult({
        workerId: 'w-1',
        sessionName: 'sess-1',
        branch: 'custom-branch',
        success: false,
        error: 'dispatch failed',
      })

      expect(result.workerId).toBe('w-1')
      expect(result.sessionName).toBe('sess-1')
      expect(result.branch).toBe('custom-branch')
      expect(result.success).toBe(false)
      expect(result.error).toBe('dispatch failed')
    })
  })

  describe('createMockVerificationResult', () => {
    it('creates verification result with default values', () => {
      const result = createMockVerificationResult()

      expect(result.success).toBe(true)
      expect(result.expectedState).toBe('RESEARCH')
      expect(result.actualState).toBe('RESEARCH')
      expect(result.retried).toBe(false)
      expect(result.error).toBeUndefined()
    })

    it('allows overriding all properties', () => {
      const result = createMockVerificationResult({
        success: false,
        expectedState: 'PLANNING',
        actualState: 'RESEARCH',
        retried: true,
        error: 'state mismatch',
      })

      expect(result.success).toBe(false)
      expect(result.expectedState).toBe('PLANNING')
      expect(result.actualState).toBe('RESEARCH')
      expect(result.retried).toBe(true)
      expect(result.error).toBe('state mismatch')
    })
  })

  describe('createMockTimer', () => {
    it('creates timer with default values', () => {
      const timer = createMockTimer()

      expect(timer.id).toBe('timer-1')
      expect(timer.type).toBe('settle')
      expect(timer.targetId).toBe('https://github.com/owner/repo/pull/1')
      expect(timer.expiresAt).toBeInstanceOf(Date)
      expect(timer.metadata).toEqual({})
      expect(timer.resetCount).toBe(0)
    })

    it('allows overriding all properties', () => {
      const expires = new Date('2026-12-31')
      const timer = createMockTimer({
        id: 'timer-custom',
        type: 'maintenance',
        targetId: 'custom-target',
        expiresAt: expires,
        metadata: { reason: 'test' },
        resetCount: 3,
      })

      expect(timer.id).toBe('timer-custom')
      expect(timer.type).toBe('maintenance')
      expect(timer.targetId).toBe('custom-target')
      expect(timer.expiresAt).toBe(expires)
      expect(timer.metadata).toEqual({ reason: 'test' })
      expect(timer.resetCount).toBe(3)
    })
  })

  describe('createMockMaintenanceCheckResult', () => {
    it('creates result with default values', () => {
      const result = createMockMaintenanceCheckResult()

      expect(result.prUrl).toBe('https://github.com/owner/repo/pull/1')
      expect(result.hasConflicts).toBe(false)
      expect(result.ciStatus).toBe('passing')
      expect(result.unresolvedComments).toBe(0)
      expect(result.isApproved).toBe(false)
      expect(result.issues).toEqual([])
    })

    it('allows overriding all properties', () => {
      const issues = [{ type: 'conflict' as const, fixable: true, details: {} }]
      const result = createMockMaintenanceCheckResult({
        prUrl: 'https://github.com/org/repo/pull/99',
        hasConflicts: true,
        ciStatus: 'failing',
        unresolvedComments: 5,
        isApproved: true,
        issues,
      })

      expect(result.prUrl).toBe('https://github.com/org/repo/pull/99')
      expect(result.hasConflicts).toBe(true)
      expect(result.ciStatus).toBe('failing')
      expect(result.unresolvedComments).toBe(5)
      expect(result.isApproved).toBe(true)
      expect(result.issues).toEqual(issues)
    })
  })

  describe('createMockReviewFinding', () => {
    it('creates finding with default values', () => {
      const finding = createMockReviewFinding()

      expect(finding.index).toBe(1)
      expect(finding.file).toBe('src/file-1.ts')
      expect(finding.line).toBe(42)
      expect(finding.body).toBe('Review finding 1')
      expect(finding.severity).toBe('minor')
    })

    it('allows overriding all properties', () => {
      const finding = createMockReviewFinding({
        index: 5,
        file: 'src/main.ts',
        line: 100,
        body: 'Critical bug',
        severity: 'critical',
      })

      expect(finding.index).toBe(5)
      expect(finding.file).toBe('src/main.ts')
      expect(finding.line).toBe(100)
      expect(finding.body).toBe('Critical bug')
      expect(finding.severity).toBe('critical')
    })
  })

  describe('createMockPlanApprovalCallback', () => {
    it('creates callback with default values', () => {
      const cb = createMockPlanApprovalCallback()

      expect(cb.ticketId).toBe('ticket-1')
      expect(cb.approved).toBe(true)
      expect(cb.userId).toBe('user-1')
      expect(cb.modification).toBeUndefined()
    })

    it('allows overriding all properties', () => {
      const cb = createMockPlanApprovalCallback({
        ticketId: 'ticket-custom',
        approved: false,
        userId: 'user-custom',
        modification: 'Please add tests',
      })

      expect(cb.ticketId).toBe('ticket-custom')
      expect(cb.approved).toBe(false)
      expect(cb.userId).toBe('user-custom')
      expect(cb.modification).toBe('Please add tests')
    })
  })

  describe('createMockReviewSelectionCallback', () => {
    it('creates callback with default values', () => {
      const cb = createMockReviewSelectionCallback()

      expect(cb.prUrl).toBe('https://github.com/owner/repo/pull/1')
      expect(cb.selectedIndices).toEqual([0, 1, 2])
      expect(cb.eventType).toBe('COMMENT')
      expect(cb.userId).toBe('user-1')
    })

    it('allows overriding all properties', () => {
      const cb = createMockReviewSelectionCallback({
        prUrl: 'https://github.com/org/repo/pull/5',
        selectedIndices: [3, 4],
        eventType: 'REQUEST_CHANGES',
        userId: 'user-custom',
      })

      expect(cb.prUrl).toBe('https://github.com/org/repo/pull/5')
      expect(cb.selectedIndices).toEqual([3, 4])
      expect(cb.eventType).toBe('REQUEST_CHANGES')
      expect(cb.userId).toBe('user-custom')
    })
  })

  describe('createMockShadowLogEntry', () => {
    it('creates entry with default values', () => {
      const entry = createMockShadowLogEntry()

      expect(entry.actionType).toBe('DISPATCH')
      expect(entry.target).toBe('ticket-1')
      expect(entry.parameters).toEqual({})
      expect(entry.decisionContext).toEqual({})
      expect(entry.createdAt).toBeInstanceOf(Date)
    })

    it('allows overriding all properties', () => {
      const date = new Date('2026-01-01')
      const entry = createMockShadowLogEntry({
        actionType: 'REVIEW',
        target: null,
        parameters: { key: 'val' },
        decisionContext: { reason: 'test' },
        createdAt: date,
      })

      expect(entry.actionType).toBe('REVIEW')
      expect(entry.target).toBeNull()
      expect(entry.parameters).toEqual({ key: 'val' })
      expect(entry.decisionContext).toEqual({ reason: 'test' })
      expect(entry.createdAt).toBe(date)
    })
  })

  describe('createMockGitHubPR', () => {
    it('creates PR with default values', () => {
      const pr = createMockGitHubPR()

      expect(pr.number).toBe(1)
      expect(pr.html_url).toBe('https://github.com/owner/repo/pull/1')
      expect(pr.title).toBe('PR 1')
      expect(pr.user.login).toBe('author')
      expect(pr.state).toBe('open')
      expect(pr.requested_reviewers).toEqual([{ login: 'c-byrne' }])
      expect(pr.labels).toEqual([])
      expect(pr.head.ref).toBe('feature-1')
      expect(pr.head.sha).toBe('sha-1')
      expect(pr.base.ref).toBe('main')
      expect(pr.merged).toBe(false)
      expect(pr.draft).toBe(false)
    })

    it('allows overriding all properties', () => {
      const pr = createMockGitHubPR({
        number: 99,
        html_url: 'https://github.com/org/repo/pull/99',
        title: 'Custom PR',
        user: { login: 'custom-user' },
        state: 'closed',
        requested_reviewers: [],
        labels: [{ name: 'bug' }],
        head: { ref: 'fix/bug', sha: 'abc123' },
        base: { ref: 'develop' },
        merged: true,
        draft: true,
      })

      expect(pr.number).toBe(99)
      expect(pr.html_url).toBe('https://github.com/org/repo/pull/99')
      expect(pr.title).toBe('Custom PR')
      expect(pr.user.login).toBe('custom-user')
      expect(pr.state).toBe('closed')
      expect(pr.requested_reviewers).toEqual([])
      expect(pr.labels).toEqual([{ name: 'bug' }])
      expect(pr.head.ref).toBe('fix/bug')
      expect(pr.head.sha).toBe('abc123')
      expect(pr.base.ref).toBe('develop')
      expect(pr.merged).toBe(true)
      expect(pr.draft).toBe(true)
    })
  })

  describe('createMockGitHubIssue', () => {
    it('creates issue with default values', () => {
      const issue = createMockGitHubIssue()

      expect(issue.number).toBe(1)
      expect(issue.html_url).toBe('https://github.com/owner/repo/issues/1')
      expect(issue.title).toBe('Issue 1')
      expect(issue.user.login).toBe('reporter')
      expect(issue.state).toBe('open')
      expect(issue.assignees).toEqual([{ login: 'c-byrne' }])
      expect(issue.labels).toEqual([])
      expect(issue.pull_request).toBeUndefined()
    })

    it('allows overriding all properties', () => {
      const issue = createMockGitHubIssue({
        number: 50,
        html_url: 'https://github.com/org/repo/issues/50',
        title: 'Custom Issue',
        user: { login: 'custom-reporter' },
        state: 'closed',
        assignees: [],
        labels: [{ name: 'enhancement' }],
        pull_request: { url: 'https://api.github.com/repos/org/repo/pulls/51' },
      })

      expect(issue.number).toBe(50)
      expect(issue.html_url).toBe('https://github.com/org/repo/issues/50')
      expect(issue.title).toBe('Custom Issue')
      expect(issue.user.login).toBe('custom-reporter')
      expect(issue.state).toBe('closed')
      expect(issue.assignees).toEqual([])
      expect(issue.labels).toEqual([{ name: 'enhancement' }])
      expect(issue.pull_request).toEqual({
        url: 'https://api.github.com/repos/org/repo/pulls/51',
      })
    })
  })

  describe('createMockNotionTask', () => {
    it('creates task with default values', () => {
      const task = createMockNotionTask()

      expect(task.id).toBe('notion-task-1')
      expect(task.properties.Name.title[0].plain_text).toBe('Task 1')
      expect(task.properties.Status.status.name).toBe('Not Started')
      expect(task.properties.Priority.select?.name).toBe('Medium')
      expect(task.properties.Assignee.people[0].name).toBe('C Byrne')
      expect(task.created_time).toBeDefined()
      expect(task.last_edited_time).toBeDefined()
    })

    it('allows overriding all properties', () => {
      const task = createMockNotionTask({
        id: 'custom-notion-task',
        properties: {
          Name: { title: [{ plain_text: 'Custom Task' }] },
          Status: { status: { name: 'In Progress' } },
          Priority: { select: null },
          Assignee: { people: [] },
        },
        created_time: '2026-01-01T00:00:00Z',
        last_edited_time: '2026-01-02T00:00:00Z',
      })

      expect(task.id).toBe('custom-notion-task')
      expect(task.properties.Name.title[0].plain_text).toBe('Custom Task')
      expect(task.properties.Status.status.name).toBe('In Progress')
      expect(task.properties.Priority.select).toBeNull()
      expect(task.properties.Assignee.people).toEqual([])
      expect(task.created_time).toBe('2026-01-01T00:00:00Z')
      expect(task.last_edited_time).toBe('2026-01-02T00:00:00Z')
    })
  })

  describe('resetOrchestratorCounter', () => {
    it('resets counter to 0', () => {
      createMockOrchestratorEvent()
      createMockOrchestratorEvent()
      resetOrchestratorCounter()
      const event = createMockOrchestratorEvent()

      expect(event.id).toBe('event-1')
    })
  })

  describe('createMockOctokit', () => {
    it('returns object with correct method shapes', async () => {
      const octokit = createMockOctokit()

      expect(octokit.rest.pulls.list).toBeDefined()
      expect(octokit.rest.pulls.get).toBeDefined()
      expect(octokit.rest.pulls.createReview).toBeDefined()
      expect(octokit.rest.pulls.listReviewComments).toBeDefined()
      expect(octokit.rest.issues.list).toBeDefined()
      expect(octokit.rest.issues.listComments).toBeDefined()
      expect(octokit.rest.repos.getCombinedStatusForRef).toBeDefined()
      expect(octokit.rest.checks.listForRef).toBeDefined()

      const pullsResult = await octokit.rest.pulls.list()
      expect(pullsResult.data).toEqual([])

      const statusResult = await octokit.rest.repos.getCombinedStatusForRef()
      expect(statusResult.data.state).toBe('success')
    })
  })

  describe('createMockSlackWebClient', () => {
    it('returns object with correct method shapes', async () => {
      const slack = createMockSlackWebClient()

      expect(slack.chat.postMessage).toBeDefined()
      expect(slack.chat.update).toBeDefined()
      expect(slack.reactions.add).toBeDefined()

      const postResult = await slack.chat.postMessage()
      expect(postResult.ok).toBe(true)
      expect(postResult.ts).toBe('1234567890.123456')
    })
  })

  describe('createMockRedis', () => {
    it('returns object with correct method shapes', () => {
      const redis = createMockRedis()

      expect(redis.get).toBeDefined()
      expect(redis.set).toBeDefined()
      expect(redis.del).toBeDefined()
      expect(redis.sadd).toBeDefined()
      expect(redis.sismember).toBeDefined()
      expect(redis.smembers).toBeDefined()
      expect(redis.zadd).toBeDefined()
      expect(redis.zpopmin).toBeDefined()
      expect(redis.zrangebyscore).toBeDefined()
      expect(redis.zrem).toBeDefined()
      expect(redis.zcard).toBeDefined()
      expect(redis.quit).toBeDefined()
      expect(redis.disconnect).toBeDefined()
    })

    it('supports basic get/set/del operations', async () => {
      const redis = createMockRedis()

      expect(await redis.get('key')).toBeNull()

      await redis.set('key', 'value')
      expect(await redis.get('key')).toBe('value')

      await redis.del('key')
      expect(await redis.get('key')).toBeNull()
    })
  })
})
