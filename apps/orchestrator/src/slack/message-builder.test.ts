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
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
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

  describe('edge cases and content validation', () => {
    // --- Plan Approval edge cases ---

    it('plan approval with empty plan summary produces a section with empty text', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-1',
        ticketTitle: 'Empty plan',
        source: 'github',
        planSummary: '',
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text !== undefined && !b.fields
      )
      expect(summaryBlock).toBeDefined()
      expect(summaryBlock!.text!.text).toBe('')
    })

    it('plan approval with >4000 char plan is truncated to ≤3000 with ellipsis', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-2',
        ticketTitle: 'Huge plan',
        source: 'notion',
        planSummary: 'A'.repeat(4500),
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text && b.text.text.length > 100
      )
      expect(summaryBlock!.text!.text.length).toBe(3000)
      expect(summaryBlock!.text!.text.endsWith('...')).toBe(true)
      expect(summaryBlock!.text!.text.slice(0, 2997)).toBe('A'.repeat(2997))
    })

    it('plan approval with special characters preserves markdown, emoji, and code blocks', () => {
      const plan = '## Heading\n```ts\nconst x = 1;\n```\n✅ Done :rocket:'
      const input: PlanApprovalInput = {
        ticketId: 'TKT-3',
        ticketTitle: 'Special *chars* & <things>',
        source: 'github',
        planSummary: plan,
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('```')
      )
      expect(summaryBlock).toBeDefined()
      expect(summaryBlock!.text!.text).toBe(plan)
    })

    it('plan approval with HTML entities passes them through unescaped', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-4',
        ticketTitle: 'HTML &amp; entities',
        source: 'notion',
        planSummary: 'Use &lt;div&gt; and &amp; symbols',
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('&lt;')
      )
      expect(summaryBlock).toBeDefined()
      expect(summaryBlock!.text!.text).toContain('&lt;div&gt;')
    })

    it('plan approval with URLs in summary preserves them verbatim', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-5',
        ticketTitle: 'URL test',
        source: 'github',
        planSummary: 'See https://example.com/path?q=1&r=2 for details',
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('https://')
      )
      expect(summaryBlock!.text!.text).toContain('https://example.com/path?q=1&r=2')
    })

    it('plan approval blocks array is never empty', () => {
      const input: PlanApprovalInput = {
        ticketId: '',
        ticketTitle: '',
        source: 'notion',
        planSummary: '',
      }
      const result = buildPlanApprovalMessage(input)
      expect(result.blocks.length).toBeGreaterThan(0)
    })

    it('plan approval includes required Block Kit structure: header, section, divider, actions', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-6',
        ticketTitle: 'Structure test',
        source: 'notion',
        planSummary: 'Plan',
      }
      const result = buildPlanApprovalMessage(input)
      const types = result.blocks.map((b) => b.type)
      expect(types).toContain('header')
      expect(types).toContain('section')
      expect(types).toContain('divider')
      expect(types).toContain('actions')
    })

    it('plan approval action buttons carry correct action_ids', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-7',
        ticketTitle: 'Action ID test',
        source: 'github',
        planSummary: 'x',
      }
      const result = buildPlanApprovalMessage(input)
      const actionIds = findAllActions(result.blocks).map((e) => e.action_id)
      expect(actionIds).toContain('plan_approve')
      expect(actionIds).toContain('plan_reject')
    })

    it('plan approval section blocks always have text or fields', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-8',
        ticketTitle: 'Sections',
        source: 'notion',
        planSummary: 'hello',
      }
      const result = buildPlanApprovalMessage(input)
      const sections = result.blocks.filter((b) => b.type === 'section')
      for (const section of sections) {
        expect(section.text !== undefined || (section.fields && section.fields.length > 0)).toBe(
          true
        )
      }
    })

    it('plan approval actions blocks always have elements', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-9',
        ticketTitle: 'Actions',
        source: 'notion',
        planSummary: 'test',
      }
      const result = buildPlanApprovalMessage(input)
      const actionsBlocks = result.blocks.filter((b) => b.type === 'actions')
      for (const ab of actionsBlocks) {
        expect(ab.elements).toBeDefined()
        expect(ab.elements!.length).toBeGreaterThan(0)
      }
    })

    it('plan approval text at exactly 3000 chars is not truncated', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-10',
        ticketTitle: 'Boundary',
        source: 'notion',
        planSummary: 'B'.repeat(3000),
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text && b.text.text.length === 3000
      )
      expect(summaryBlock).toBeDefined()
      expect(summaryBlock!.text!.text).toBe('B'.repeat(3000))
    })

    it('plan approval text at 3001 chars is truncated', () => {
      const input: PlanApprovalInput = {
        ticketId: 'TKT-11',
        ticketTitle: 'Just over',
        source: 'notion',
        planSummary: 'C'.repeat(3001),
      }
      const result = buildPlanApprovalMessage(input)
      const summaryBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text && b.text.text.length <= 3000
      )
      expect(summaryBlock).toBeDefined()
      expect(summaryBlock!.text!.text.length).toBe(3000)
      expect(summaryBlock!.text!.text.endsWith('...')).toBe(true)
    })

    // --- Review Findings edge cases ---

    it('review findings with 0 findings still includes checkbox section with empty options', () => {
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/1',
        prTitle: 'No findings PR',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings: [],
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      expect(checkboxBlock).toBeDefined()
      expect(checkboxBlock!.accessory!.options).toHaveLength(0)
    })

    it('review findings with 20 findings shows all without context overflow message', () => {
      const findings = Array.from({ length: 20 }, (_, i) =>
        createMockReviewFinding({ index: i, body: `Finding ${i}` })
      )
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/2',
        prTitle: 'Exactly 20',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      expect(checkboxBlock!.accessory!.options).toHaveLength(20)
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock).toBeUndefined()
    })

    it('review findings with 21 findings shows 20 and "+1 more" context', () => {
      const findings = Array.from({ length: 21 }, (_, i) =>
        createMockReviewFinding({ index: i, body: `Finding ${i}` })
      )
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/3',
        prTitle: '21 findings',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      expect(checkboxBlock!.accessory!.options).toHaveLength(20)
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock).toBeDefined()
      const contextText = contextBlock!.elements![0].text!.text
      expect(contextText).toContain('+1')
    })

    it('review findings with 30+ findings reports correct overflow count', () => {
      const findings = Array.from({ length: 35 }, (_, i) =>
        createMockReviewFinding({ index: i, body: `Finding ${i}` })
      )
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/4',
        prTitle: '35 findings',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock!.elements![0].text!.text).toContain('+15')
    })

    it('review findings checkbox values encode the original finding index', () => {
      const findings = [
        createMockReviewFinding({ index: 10, body: 'A' }),
        createMockReviewFinding({ index: 42, body: 'B' }),
      ]
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/5',
        prTitle: 'Custom indices',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      const values = checkboxBlock!.accessory!.options!.map((o) => o.value)
      expect(values).toEqual(['finding_10', 'finding_42'])
    })

    it('review findings include severity in option text', () => {
      const findings = [
        createMockReviewFinding({ index: 0, severity: 'critical', body: 'Crash' }),
        createMockReviewFinding({ index: 1, severity: 'suggestion', body: 'Nit' }),
      ]
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/6',
        prTitle: 'Severity display',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      const texts = checkboxBlock!.accessory!.options!.map((o) => o.text.text)
      expect(texts[0]).toContain('critical')
      expect(texts[1]).toContain('suggestion')
    })

    it('review findings include file and line in option text', () => {
      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/main.ts', line: 99, body: 'Fix' }),
      ]
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/7',
        prTitle: 'File/line display',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings,
      }
      const result = buildReviewFindingsMessage(input)
      const checkboxBlock = result.blocks.find((b) => b.accessory?.type === 'checkboxes')
      const text = checkboxBlock!.accessory!.options![0].text.text
      expect(text).toContain('src/main.ts')
      expect(text).toContain('99')
    })

    it('review findings PR URL is rendered as Slack link in metadata', () => {
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/99',
        prTitle: 'Link test',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings: [],
      }
      const result = buildReviewFindingsMessage(input)
      const metaBlock = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const prField = metaBlock!.fields!.find((f) => f.text.includes('PR'))
      expect(prField!.text).toContain('<https://github.com/owner/repo/pull/99|Link test>')
    })

    it('review findings blocks array is never empty', () => {
      const input: ReviewFindingsInput = {
        prUrl: '',
        prTitle: '',
        prAuthor: '',
        repo: '',
        findings: [],
      }
      const result = buildReviewFindingsMessage(input)
      expect(result.blocks.length).toBeGreaterThan(0)
    })

    it('review findings fallback text includes PR title', () => {
      const input: ReviewFindingsInput = {
        prUrl: 'https://github.com/owner/repo/pull/1',
        prTitle: 'My Cool PR',
        prAuthor: 'dev',
        repo: 'owner/repo',
        findings: [],
      }
      const result = buildReviewFindingsMessage(input)
      expect(result.text).toContain('My Cool PR')
    })

    // --- Escalation edge cases ---

    it('escalation with empty issueDescription produces section with empty text', () => {
      const input: EscalationInput = {
        issueDescription: '',
        ticketId: 'TKT-100',
        workerId: 'w1',
        sessionName: 's1',
      }
      const result = buildEscalationMessage(input)
      const section = result.blocks.find((b) => b.type === 'section')
      expect(section).toBeDefined()
      expect(section!.text!.text).toBe('')
    })

    it('escalation with error stack trace preserves multiline content', () => {
      const stack = 'Error: ENOENT\n  at fs.readFileSync (node:fs:1234)\n  at main (app.ts:42)'
      const input: EscalationInput = {
        issueDescription: stack,
        ticketId: 'TKT-101',
        workerId: 'w2',
        sessionName: 's2',
      }
      const result = buildEscalationMessage(input)
      const section = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('ENOENT')
      )
      expect(section).toBeDefined()
      expect(section!.text!.text).toContain('at fs.readFileSync')
      expect(section!.text!.text).toContain('at main (app.ts:42)')
    })

    it('escalation deeplink format is "amp attach {workerId} {sessionName}"', () => {
      const input: EscalationInput = {
        issueDescription: 'Problem',
        ticketId: 'TKT-102',
        workerId: 'worker-special_123',
        sessionName: 'session-with-dashes',
      }
      const result = buildEscalationMessage(input)
      const openSession = findActionById(result.blocks, 'escalation_open_session')
      expect(openSession!.value).toBe('amp attach worker-special_123 session-with-dashes')
    })

    it('escalation includes all three action buttons', () => {
      const input: EscalationInput = {
        issueDescription: 'Fail',
        ticketId: 'TKT-103',
        workerId: 'w',
        sessionName: 's',
      }
      const result = buildEscalationMessage(input)
      const actions = findAllActions(result.blocks)
      expect(actions).toHaveLength(3)
      const actionIds = actions.map((a) => a.action_id)
      expect(actionIds).toContain('escalation_open_session')
      expect(actionIds).toContain('escalation_retry')
      expect(actionIds).toContain('escalation_skip')
    })

    it('escalation "Open Session" button has primary style', () => {
      const input: EscalationInput = {
        issueDescription: 'x',
        ticketId: 'TKT-104',
        workerId: 'w',
        sessionName: 's',
      }
      const result = buildEscalationMessage(input)
      const openSession = findActionById(result.blocks, 'escalation_open_session')
      expect(openSession!.style).toBe('primary')
    })

    it('escalation fallback text contains the issue description', () => {
      const input: EscalationInput = {
        issueDescription: 'CI broke on step 3',
        ticketId: 'TKT-105',
        workerId: 'w',
        sessionName: 's',
      }
      const result = buildEscalationMessage(input)
      expect(result.text).toContain('CI broke on step 3')
    })

    it('escalation blocks array is never empty', () => {
      const input: EscalationInput = {
        issueDescription: '',
        ticketId: '',
        workerId: '',
        sessionName: '',
      }
      const result = buildEscalationMessage(input)
      expect(result.blocks.length).toBeGreaterThan(0)
    })

    // --- Cross-cutting Block Kit structure validation ---

    it('all message types have a non-empty fallback text field', () => {
      const planMsg = buildPlanApprovalMessage({
        ticketId: 'T1',
        ticketTitle: 'Title',
        source: 'notion',
        planSummary: 'Plan',
      })
      const reviewMsg = buildReviewFindingsMessage({
        prUrl: 'https://github.com/o/r/pull/1',
        prTitle: 'PR',
        prAuthor: 'dev',
        repo: 'o/r',
        findings: [],
      })
      const escalationMsg = buildEscalationMessage({
        issueDescription: 'Issue',
        ticketId: 'T2',
        workerId: 'w',
        sessionName: 's',
      })
      const briefingMsg = buildMorningBriefing({
        pendingReviews: 0,
        pendingApprovals: 0,
        activeMaintenanceLoops: 0,
        inProgressTickets: 0,
        completedToday: 0,
      })
      const threadMsg = buildThreadUpdate({
        prUrl: 'https://github.com/o/r/pull/1',
        ciStatus: 'pending',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      const weeklyMsg = buildWeeklyRetrospective({
        prsMerged: 0,
        avgCycleTimeHours: 0,
        escalationCount: 0,
        topFailureModes: [],
        totalTicketsCompleted: 0,
      })

      for (const msg of [planMsg, reviewMsg, escalationMsg, briefingMsg, threadMsg, weeklyMsg]) {
        expect(typeof msg.text).toBe('string')
        expect(msg.blocks.length).toBeGreaterThan(0)
      }
    })

    it('thread update uses ✅ for passing, ❌ for failing, ⏳ for pending CI status', () => {
      const passing = buildThreadUpdate({
        prUrl: '',
        ciStatus: 'passing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      const failing = buildThreadUpdate({
        prUrl: '',
        ciStatus: 'failing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      const pending = buildThreadUpdate({
        prUrl: '',
        ciStatus: 'pending',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })

      expect(findBlockByType(passing.blocks, 'section')!.text!.text).toContain('✅')
      expect(findBlockByType(failing.blocks, 'section')!.text!.text).toContain('❌')
      expect(findBlockByType(pending.blocks, 'section')!.text!.text).toContain('⏳')
    })

    it('thread update does not include "ready to merge" when readyToMerge is false', () => {
      const result = buildThreadUpdate({
        prUrl: '',
        ciStatus: 'passing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      expect(findBlockByType(result.blocks, 'section')!.text!.text).not.toContain('ready to merge')
      expect(result.text).not.toContain('ready to merge')
    })

    it('thread update includes context block with PR URL when provided', () => {
      const result = buildThreadUpdate({
        prUrl: 'https://github.com/owner/repo/pull/55',
        ciStatus: 'passing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock).toBeDefined()
      expect(contextBlock!.elements![0].text!.text).toBe('https://github.com/owner/repo/pull/55')
    })

    it('thread update omits context block when prUrl is empty', () => {
      const result = buildThreadUpdate({
        prUrl: '',
        ciStatus: 'passing',
        unresolvedComments: 0,
        maintenanceCycle: 1,
        readyToMerge: false,
      })
      const contextBlock = result.blocks.find((b) => b.type === 'context')
      expect(contextBlock).toBeUndefined()
    })

    it('weekly retrospective with no failure modes shows "_None_"', () => {
      const result = buildWeeklyRetrospective({
        prsMerged: 5,
        avgCycleTimeHours: 2,
        escalationCount: 0,
        topFailureModes: [],
        totalTicketsCompleted: 5,
      })
      const failureBlock = result.blocks.find(
        (b) => b.type === 'section' && b.text?.text.includes('Failure Modes')
      )
      expect(failureBlock!.text!.text).toContain('_None_')
    })

    it('weekly retrospective with zero stats renders all zeros', () => {
      const result = buildWeeklyRetrospective({
        prsMerged: 0,
        avgCycleTimeHours: 0,
        escalationCount: 0,
        topFailureModes: [],
        totalTicketsCompleted: 0,
      })
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      const prField = section!.fields!.find((f) => f.text.includes('PRs Merged'))
      expect(prField!.text).toContain('0')
    })

    it('morning briefing with all-zero stats renders all zeros', () => {
      const result = buildMorningBriefing({
        pendingReviews: 0,
        pendingApprovals: 0,
        activeMaintenanceLoops: 0,
        inProgressTickets: 0,
        completedToday: 0,
      })
      const section = result.blocks.find((b) => b.fields && b.fields.length > 0)
      expect(section).toBeDefined()
      expect(section!.fields!.length).toBe(5)
    })

    it('morning briefing fallback text includes key counts', () => {
      const result = buildMorningBriefing({
        pendingReviews: 3,
        pendingApprovals: 1,
        activeMaintenanceLoops: 0,
        inProgressTickets: 2,
        completedToday: 0,
      })
      expect(result.text).toContain('3')
      expect(result.text).toContain('1')
      expect(result.text).toContain('2')
    })

    it('morning briefing includes dashboard and process queue action_ids', () => {
      const result = buildMorningBriefing({
        pendingReviews: 0,
        pendingApprovals: 0,
        activeMaintenanceLoops: 0,
        inProgressTickets: 0,
        completedToday: 0,
      })
      const actionIds = findAllActions(result.blocks).map((e) => e.action_id)
      expect(actionIds).toContain('briefing_dashboard')
      expect(actionIds).toContain('briefing_process_queue')
    })
  })
})
