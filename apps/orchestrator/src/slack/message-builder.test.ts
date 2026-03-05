import { describe, it, expect } from 'vitest'
import { createMockReviewFinding } from '@pipeline/shared'
import {
  buildPlanApprovalMessage,
  buildReviewFindingsMessage,
  buildEscalationMessage,
  buildMorningBriefing,
  buildThreadUpdate,
  buildWeeklyRetrospective,
} from './message-builder.js'
import type {
  PlanApprovalInput,
  ReviewFindingsInput,
  EscalationInput,
  BriefingStats,
  ThreadUpdateInput,
  WeeklyStats,
  SlackBlock,
  SlackElement,
} from './message-builder.js'

function findBlockByType(blocks: SlackBlock[], type: string): SlackBlock | undefined {
  return blocks.find((b) => b.type === type)
}

function findAllActions(blocks: SlackBlock[]): SlackElement[] {
  return blocks.filter((b) => b.type === 'actions').flatMap((b) => b.elements ?? [])
}

function findActionById(blocks: SlackBlock[], actionId: string): SlackElement | undefined {
  return findAllActions(blocks).find((e) => e.action_id === actionId)
}

describe('MessageBuilder', () => {
  describe('planApproval', () => {
    const input: PlanApprovalInput = {
      ticketId: 'TKT-42',
      ticketTitle: 'Add user authentication',
      source: 'notion',
      planSummary: 'Step 1: Add login page\nStep 2: Add JWT middleware',
    }

    it('builds Block Kit message with plan summary', () => {
      const result = buildPlanApprovalMessage(input)
      expect(result.blocks).toBeDefined()
      expect(result.text).toContain(input.ticketTitle)
      const sectionWithSummary = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('Step 1')
      )
      expect(sectionWithSummary).toBeDefined()
    })

    it('includes approve and reject buttons with action_ids', () => {
      const result = buildPlanApprovalMessage(input)
      const approve = findActionById(result.blocks, 'plan_approve')
      const reject = findActionById(result.blocks, 'plan_reject')
      expect(approve).toBeDefined()
      expect(approve!.style).toBe('primary')
      expect(reject).toBeDefined()
      expect(reject!.style).toBe('danger')
    })

    it('includes ticket metadata (title, ID, source)', () => {
      const result = buildPlanApprovalMessage(input)
      const metaBlock = result.blocks.find((b) => b.fields && b.fields.length > 0)
      expect(metaBlock).toBeDefined()
      const fieldTexts = metaBlock!.fields!.map((f) => f.text)
      expect(fieldTexts.some((t) => t.includes(input.ticketTitle))).toBe(true)
      expect(fieldTexts.some((t) => t.includes(input.ticketId))).toBe(true)
      expect(fieldTexts.some((t) => t.includes(input.source))).toBe(true)
    })

    it('plan summary is truncated at 3000 chars (Slack limit)', () => {
      const longInput = { ...input, planSummary: 'x'.repeat(4000) }
      const result = buildPlanApprovalMessage(longInput)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text && b.text.text.length > 100
      )
      expect(summaryBlock!.text!.text.length).toBeLessThanOrEqual(3000)
      expect(summaryBlock!.text!.text).toMatch(/\.{3}$/)
    })

    it('buttons include ticket_id in callback value', () => {
      const result = buildPlanApprovalMessage(input)
      const approve = findActionById(result.blocks, 'plan_approve')
      const reject = findActionById(result.blocks, 'plan_reject')
      expect(approve!.value).toBe('TKT-42')
      expect(reject!.value).toBe('TKT-42')
    })
  })

  describe('reviewFindings', () => {
    function makeInput(count: number): ReviewFindingsInput {
      return {
        prUrl: 'https://github.com/owner/repo/pull/1',
        prTitle: 'Fix auth bug',
        prAuthor: 'dev-user',
        repo: 'owner/repo',
        findings: Array.from({ length: count }, (_, i) =>
          createMockReviewFinding({ index: i, body: `Finding ${i}` })
        ),
      }
    }

    it('builds numbered list of findings with checkboxes', () => {
      const input = makeInput(3)
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find(
        (b) => b.accessory?.type === 'checkboxes'
      )
      expect(checkboxBlock).toBeDefined()
      expect(checkboxBlock!.accessory!.options).toHaveLength(3)
      expect(checkboxBlock!.accessory!.options![0].text.text).toMatch(/^1\./)
    })

    it('includes event type selector (COMMENT/APPROVE/REQUEST_CHANGES)', () => {
      const input = makeInput(2)
      const result = buildReviewFindingsMessage(input)
      const select = findActionById(result.blocks, 'review_submit')
      expect(select).toBeDefined()
      expect(select!.type).toBe('static_select')
      const values = select!.options!.map((o) => o.value)
      expect(values).toContain('COMMENT')
      expect(values).toContain('APPROVE')
      expect(values).toContain('REQUEST_CHANGES')
    })

    it('includes PR metadata (title, author, repo, URL)', () => {
      const input = makeInput(1)
      const result = buildReviewFindingsMessage(input)
      const metaBlock = result.blocks.find((b) => b.fields && b.fields.length > 0)
      expect(metaBlock).toBeDefined()
      const allText = metaBlock!.fields!.map((f) => f.text).join(' ')
      expect(allText).toContain(input.prTitle)
      expect(allText).toContain(input.prAuthor)
      expect(allText).toContain(input.repo)
    })

    it('truncates individual findings at 500 chars', () => {
      const longFinding = createMockReviewFinding({ index: 0, body: 'y'.repeat(600) })
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/1',
        prTitle: 'PR',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings: [longFinding],
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      expect(checkboxBlock!.accessory!.options![0].text.text.length).toBeLessThanOrEqual(500)
    })

    it('max 20 findings shown (rest summarized)', () => {
      const input = makeInput(25)
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      expect(checkboxBlock!.accessory!.options).toHaveLength(20)
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock).toBeDefined()
    })

    it('each checkbox value encodes finding index', () => {
      const input = makeInput(3)
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      const values = checkboxBlock!.accessory!.options!.map((o) => o.value)
      expect(values).toEqual(['finding_0', 'finding_1', 'finding_2'])
    })
  })

  describe('escalation', () => {
    const input: EscalationInput = {
      issueDescription: 'Build failed after 3 retries',
      ticketId: 'TKT-99',
      workerId: 'worker-1',
      sessionName: 'session-abc',
    }

    it('builds escalation message with issue description', () => {
      const result = buildEscalationMessage(input)
      expect(result.blocks).toBeDefined()
      const section = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('Build failed')
      )
      expect(section).toBeDefined()
    })

    it('includes "Open Session" button with deeplink format: amp attach {worker} {session}', () => {
      const result = buildEscalationMessage(input)
      const openSession = findActionById(result.blocks, 'escalation_open_session')
      expect(openSession).toBeDefined()
      expect(openSession!.value).toBe('amp attach worker-1 session-abc')
    })

    it('includes "Retry" and "Skip" buttons', () => {
      const result = buildEscalationMessage(input)
      const retry = findActionById(result.blocks, 'escalation_retry')
      const skip = findActionById(result.blocks, 'escalation_skip')
      expect(retry).toBeDefined()
      expect(retry!.value).toBe('TKT-99')
      expect(skip).toBeDefined()
      expect(skip!.value).toBe('TKT-99')
    })
  })

  describe('morningBriefing', () => {
    const stats: BriefingStats = {
      pendingReviews: 5,
      pendingApprovals: 2,
      activeMaintenanceLoops: 1,
      inProgressTickets: 3,
      completedToday: 7,
    }

    it('builds daily summary with all counts', () => {
      const result = buildMorningBriefing(stats)
      expect(result.blocks).toBeDefined()
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      expect(section).toBeDefined()
      const allText = section!.fields!.map((f) => f.text).join(' ')
      expect(allText).toContain('5')
      expect(allText).toContain('2')
      expect(allText).toContain('1')
      expect(allText).toContain('3')
    })

    it('includes in-progress ticket count', () => {
      const result = buildMorningBriefing(stats)
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const inProgressField = section!.fields!.find((f) => f.text.includes('In Progress'))
      expect(inProgressField).toBeDefined()
      expect(inProgressField!.text).toContain('3')
    })

    it('includes one-tap command buttons', () => {
      const result = buildMorningBriefing(stats)
      const actions = findAllActions(result.blocks)
      expect(actions.length).toBeGreaterThanOrEqual(2)
      expect(actions.some((a) => a.type === 'button')).toBe(true)
    })
  })

  describe('threadUpdate', () => {
    it('builds thread reply with CI status', () => {
      const input: ThreadUpdateInput = {
        prUrl: 'https://github.com/owner/repo/pull/5',
        ciStatus: 'failing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      }
      const result = buildThreadUpdate(input)
      expect(result.blocks).toBeDefined()
      const section = findBlockByType(result.blocks, 'section')!
      expect(section.text!.text).toContain('failing')
      expect(section.text!.text).toContain('❌')
    })

    it('includes review comment status and maintenance cycle number', () => {
      const input: ThreadUpdateInput = {
        prUrl: 'https://github.com/owner/repo/pull/5',
        ciStatus: 'passing',
        unresolvedComments: 4,
        maintenanceCycle: 3,
        readyToMerge: false,
      }
      const result = buildThreadUpdate(input)
      const section = findBlockByType(result.blocks, 'section')!
      expect(section.text!.text).toContain('4')
      expect(section.text!.text).toContain('Maintenance Cycle')
      expect(section.text!.text).toContain('3')
    })

    it('"ready to merge 🚀" formatting when ready', () => {
      const input: ThreadUpdateInput = {
        prUrl: 'https://github.com/owner/repo/pull/5',
        ciStatus: 'passing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: true,
      }
      const result = buildThreadUpdate(input)
      const section = findBlockByType(result.blocks, 'section')!
      expect(section.text!.text).toContain('ready to merge 🚀')
    })
  })

  describe('weeklyRetrospective', () => {
    const stats: WeeklyStats = {
      prsMerged: 12,
      avgCycleTimeHours: 4.5,
      escalationCount: 3,
      topFailureModes: [
        { mode: 'CI timeout', count: 5 },
        { mode: 'Merge conflict', count: 2 },
      ],
      totalTicketsCompleted: 15,
    }

    it('builds weekly summary with stats', () => {
      const result = buildWeeklyRetrospective(stats)
      expect(result.blocks).toBeDefined()
      expect(findBlockByType(result.blocks, 'header')).toBeDefined()
    })

    it('includes PRs merged count', () => {
      const result = buildWeeklyRetrospective(stats)
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const prField = section!.fields!.find((f) => f.text.includes('PRs Merged'))
      expect(prField).toBeDefined()
      expect(prField!.text).toContain('12')
    })

    it('includes avg cycle time', () => {
      const result = buildWeeklyRetrospective(stats)
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const cycleField = section!.fields!.find((f) => f.text.includes('Cycle Time'))
      expect(cycleField).toBeDefined()
      expect(cycleField!.text).toContain('4.5')
    })

    it('includes escalation count', () => {
      const result = buildWeeklyRetrospective(stats)
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const escField = section!.fields!.find((f) => f.text.includes('Escalation'))
      expect(escField).toBeDefined()
      expect(escField!.text).toContain('3')
    })

    it('includes top failure modes', () => {
      const result = buildWeeklyRetrospective(stats)
      const failureBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('Failure Modes')
      )
      expect(failureBlock).toBeDefined()
      expect(failureBlock!.text!.text).toContain('CI timeout')
      expect(failureBlock!.text!.text).toContain('5')
      expect(failureBlock!.text!.text).toContain('Merge conflict')
      expect(failureBlock!.text!.text).toContain('2')
    })
  })
})
