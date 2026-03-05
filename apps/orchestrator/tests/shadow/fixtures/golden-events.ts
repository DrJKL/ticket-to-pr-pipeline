import type { OrchestratorEvent } from '../../../src/types.js'

/**
 * Golden event fixtures for CI regression testing.
 * These represent real-world event sequences the orchestrator should handle correctly.
 */

/** A new ticket flows from Notion to dispatch */
export const newTaskFlow: OrchestratorEvent[] = [
  {
    id: 'golden-new-task-1',
    type: 'NEW_TASK',
    source: 'notion',
    priority: 3,
    payload: {
      ticketId: 'TICKET-001',
      notionPageId: 'notion-page-001',
      title: 'Fix authentication bug',
    },
    idempotencyKey: 'notion:notion-page-001:new_task',
    createdAt: new Date('2026-03-05T10:00:00Z'),
  },
]

/** CodeRabbit issue triage flow */
export const coderabbitTriageFlow: OrchestratorEvent[] = [
  {
    id: 'golden-coderabbit-1',
    type: 'CODERABBIT_TASK',
    source: 'github',
    priority: 3,
    payload: {
      ticketId: 'CR-001',
      issueUrl: 'https://github.com/org/repo/issues/42',
      title: 'Refactor error handling in auth module',
    },
    idempotencyKey: 'github:issue:42:coderabbit',
    createdAt: new Date('2026-03-05T10:05:00Z'),
  },
]

/** PR review request flow with settle timer */
export const reviewRequestFlow: OrchestratorEvent[] = [
  {
    id: 'golden-review-1',
    type: 'REVIEW_REQUEST',
    source: 'github',
    priority: 1,
    payload: {
      prUrl: 'https://github.com/org/repo/pull/100',
      repo: 'org/repo',
      author: 'developer',
    },
    idempotencyKey: 'github:pr:100:review_request',
    createdAt: new Date('2026-03-05T11:00:00Z'),
  },
]

/** Re-review after new commits */
export const reReviewFlow: OrchestratorEvent[] = [
  {
    id: 'golden-rereview-1',
    type: 'RE_REVIEW',
    source: 'github',
    priority: 1,
    payload: {
      prUrl: 'https://github.com/org/repo/pull/100',
      repo: 'org/repo',
    },
    idempotencyKey: 'github:pr:100:re_review:abc123',
    createdAt: new Date('2026-03-05T12:00:00Z'),
  },
]

/** Plan approval + dispatch flow */
export const planApprovalFlow: OrchestratorEvent[] = [
  {
    id: 'golden-approve-1',
    type: 'PLAN_APPROVED',
    source: 'slack',
    priority: 2,
    payload: {
      ticketId: 'TICKET-001',
      approvedBy: 'user-001',
    },
    idempotencyKey: 'slack:plan_approved:TICKET-001',
    createdAt: new Date('2026-03-05T13:00:00Z'),
  },
]

/** Plan rejection flow */
export const planRejectionFlow: OrchestratorEvent[] = [
  {
    id: 'golden-reject-1',
    type: 'PLAN_REJECTED',
    source: 'slack',
    priority: 2,
    payload: {
      ticketId: 'TICKET-002',
      rejectedBy: 'user-001',
      reason: 'Needs more detail on error handling',
    },
    idempotencyKey: 'slack:plan_rejected:TICKET-002',
    createdAt: new Date('2026-03-05T13:30:00Z'),
  },
]

/** Duplicate event detection */
export const duplicateEventSequence: OrchestratorEvent[] = [
  {
    id: 'golden-dup-1',
    type: 'NEW_TASK',
    source: 'notion',
    priority: 3,
    payload: { ticketId: 'TICKET-DUP' },
    idempotencyKey: 'notion:TICKET-DUP:new_task',
    createdAt: new Date('2026-03-05T14:00:00Z'),
  },
  {
    id: 'golden-dup-2',
    type: 'NEW_TASK',
    source: 'notion',
    priority: 3,
    payload: { ticketId: 'TICKET-DUP' },
    idempotencyKey: 'notion:TICKET-DUP:new_task',
    createdAt: new Date('2026-03-05T14:00:01Z'),
  },
]

/** Mixed priority event burst — tests queue ordering */
export const priorityBurstSequence: OrchestratorEvent[] = [
  {
    id: 'golden-burst-low',
    type: 'NEW_TASK',
    source: 'notion',
    priority: 3,
    payload: { ticketId: 'TICKET-LOW' },
    idempotencyKey: 'notion:TICKET-LOW:new_task',
    createdAt: new Date('2026-03-05T15:00:00Z'),
  },
  {
    id: 'golden-burst-high',
    type: 'REVIEW_REQUEST',
    source: 'github',
    priority: 1,
    payload: { prUrl: 'https://github.com/org/repo/pull/200', repo: 'org/repo' },
    idempotencyKey: 'github:pr:200:review_request',
    createdAt: new Date('2026-03-05T15:00:01Z'),
  },
  {
    id: 'golden-burst-med',
    type: 'PLAN_APPROVED',
    source: 'slack',
    priority: 2,
    payload: { ticketId: 'TICKET-MED' },
    idempotencyKey: 'slack:plan_approved:TICKET-MED',
    createdAt: new Date('2026-03-05T15:00:02Z'),
  },
]

/** Escalation response */
export const escalationFlow: OrchestratorEvent[] = [
  {
    id: 'golden-escalation-1',
    type: 'ESCALATION_RESPONSE',
    source: 'slack',
    priority: 1,
    payload: {
      action: 'retry',
      ticketId: 'TICKET-ESC',
    },
    idempotencyKey: 'slack:escalation:TICKET-ESC',
    createdAt: new Date('2026-03-05T16:00:00Z'),
  },
]

/** Review comments selection */
export const reviewCommentsFlow: OrchestratorEvent[] = [
  {
    id: 'golden-comments-1',
    type: 'REVIEW_COMMENTS_SELECTED',
    source: 'slack',
    priority: 1,
    payload: {
      prUrl: 'https://github.com/org/repo/pull/300',
      selectedIndices: [0, 2, 3],
      eventType: 'COMMENT',
      userId: 'user-001',
    },
    idempotencyKey: 'slack:review_comments:pr:300',
    createdAt: new Date('2026-03-05T17:00:00Z'),
  },
]

/** All golden fixtures combined for full regression */
export const allGoldenEvents = {
  newTaskFlow,
  coderabbitTriageFlow,
  reviewRequestFlow,
  reReviewFlow,
  planApprovalFlow,
  planRejectionFlow,
  duplicateEventSequence,
  priorityBurstSequence,
  escalationFlow,
  reviewCommentsFlow,
}
