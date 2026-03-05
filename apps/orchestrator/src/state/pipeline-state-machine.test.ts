import { describe, it, expect } from 'vitest'
import { PipelineStateMachine, TransitionError } from './pipeline-state-machine.js'
import type { PipelineState, ReviewState, MaintenanceState } from '../types.js'

const sm = new PipelineStateMachine()

describe('PipelineStateMachine', () => {
  describe('ticket lifecycle', () => {
    it('initial state is QUEUED', () => {
      const valid = sm.getValidTransitions('pipeline', 'QUEUED')
      expect(valid).toEqual(['INTAKE'])
    })

    it('QUEUED → INTAKE on dispatch', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE')
      expect(result.state).toBe('INTAKE')
    })

    it('INTAKE → RESEARCH on intake complete', () => {
      const result = sm.transition('pipeline', 'INTAKE', 'RESEARCH')
      expect(result.state).toBe('RESEARCH')
    })

    it('RESEARCH → PLANNING on research complete', () => {
      const result = sm.transition('pipeline', 'RESEARCH', 'PLANNING')
      expect(result.state).toBe('PLANNING')
    })

    it('PLANNING → AWAITING_APPROVAL on plan ready', () => {
      const result = sm.transition('pipeline', 'PLANNING', 'AWAITING_APPROVAL')
      expect(result.state).toBe('AWAITING_APPROVAL')
    })

    it('AWAITING_APPROVAL → IMPLEMENTATION on plan approved', () => {
      const result = sm.transition('pipeline', 'AWAITING_APPROVAL', 'IMPLEMENTATION')
      expect(result.state).toBe('IMPLEMENTATION')
    })

    it('AWAITING_APPROVAL → PLANNING on plan rejected (re-plan)', () => {
      const result = sm.transition('pipeline', 'AWAITING_APPROVAL', 'PLANNING')
      expect(result.state).toBe('PLANNING')
    })

    it('IMPLEMENTATION → QA on code complete', () => {
      const result = sm.transition('pipeline', 'IMPLEMENTATION', 'QA')
      expect(result.state).toBe('QA')
    })

    it('QA → REVIEW on QA pass', () => {
      const result = sm.transition('pipeline', 'QA', 'REVIEW')
      expect(result.state).toBe('REVIEW')
    })

    it('REVIEW → PR_CREATION on review pass', () => {
      const result = sm.transition('pipeline', 'REVIEW', 'PR_CREATION')
      expect(result.state).toBe('PR_CREATION')
    })

    it('PR_CREATION → MAINTENANCE on PR created', () => {
      const result = sm.transition('pipeline', 'PR_CREATION', 'MAINTENANCE')
      expect(result.state).toBe('MAINTENANCE')
    })

    it('MAINTENANCE → DONE on PR merged', () => {
      const result = sm.transition('pipeline', 'MAINTENANCE', 'DONE')
      expect(result.state).toBe('DONE')
    })

    it('any active state → ESCALATED on max retries', () => {
      const activeStates: PipelineState[] = [
        'INTAKE',
        'RESEARCH',
        'PLANNING',
        'AWAITING_APPROVAL',
        'IMPLEMENTATION',
        'QA',
        'REVIEW',
        'PR_CREATION',
        'MAINTENANCE',
      ]
      for (const state of activeStates) {
        const result = sm.transition('pipeline', state, 'ESCALATED')
        expect(result.state).toBe('ESCALATED')
      }
    })

    it('any active state → FAILED on unrecoverable error', () => {
      const activeStates: PipelineState[] = [
        'INTAKE',
        'RESEARCH',
        'PLANNING',
        'AWAITING_APPROVAL',
        'IMPLEMENTATION',
        'QA',
        'REVIEW',
        'PR_CREATION',
        'MAINTENANCE',
      ]
      for (const state of activeStates) {
        const result = sm.transition('pipeline', state, 'FAILED')
        expect(result.state).toBe('FAILED')
      }
    })

    it('rejects invalid transitions (throws TransitionError)', () => {
      expect(() => sm.transition('pipeline', 'QUEUED', 'DONE')).toThrow(TransitionError)
      expect(() => sm.transition('pipeline', 'DONE', 'QUEUED')).toThrow(TransitionError)
      expect(() => sm.transition('pipeline', 'INTAKE', 'MAINTENANCE')).toThrow(TransitionError)
    })
  })

  describe('review lifecycle', () => {
    it('initial state is SETTLE_WAIT', () => {
      const valid = sm.getValidTransitions('review', 'SETTLE_WAIT')
      expect(valid).toContain('SETTLE_WAIT')
      expect(valid).toContain('REVIEWING')
    })

    it('SETTLE_WAIT → SETTLE_WAIT on new commit (timer reset)', () => {
      const result = sm.transition('review', 'SETTLE_WAIT', 'SETTLE_WAIT')
      expect(result.state).toBe('SETTLE_WAIT')
    })

    it('SETTLE_WAIT → REVIEWING on timer expired', () => {
      const result = sm.transition('review', 'SETTLE_WAIT', 'REVIEWING')
      expect(result.state).toBe('REVIEWING')
    })

    it('REVIEWING → FINDINGS_READY on review complete', () => {
      const result = sm.transition('review', 'REVIEWING', 'FINDINGS_READY')
      expect(result.state).toBe('FINDINGS_READY')
    })

    it('FINDINGS_READY → AWAITING_SELECTION on Slack message sent', () => {
      const result = sm.transition('review', 'FINDINGS_READY', 'AWAITING_SELECTION')
      expect(result.state).toBe('AWAITING_SELECTION')
    })

    it('AWAITING_SELECTION → POSTING_REVIEW on comments selected', () => {
      const result = sm.transition('review', 'AWAITING_SELECTION', 'POSTING_REVIEW')
      expect(result.state).toBe('POSTING_REVIEW')
    })

    it('POSTING_REVIEW → DONE on review posted', () => {
      const result = sm.transition('review', 'POSTING_REVIEW', 'DONE')
      expect(result.state).toBe('DONE')
    })

    it('POSTING_REVIEW → RE_REVIEW_WAIT on re-assignment detected', () => {
      const result = sm.transition('review', 'POSTING_REVIEW', 'RE_REVIEW_WAIT')
      expect(result.state).toBe('RE_REVIEW_WAIT')
    })

    it('RE_REVIEW_WAIT → RESOLVING_COMMENTS on re-review triggered', () => {
      const result = sm.transition('review', 'RE_REVIEW_WAIT', 'RESOLVING_COMMENTS')
      expect(result.state).toBe('RESOLVING_COMMENTS')
    })

    it('RESOLVING_COMMENTS → AUTO_APPROVE_CHECK after resolution', () => {
      const result = sm.transition('review', 'RESOLVING_COMMENTS', 'AUTO_APPROVE_CHECK')
      expect(result.state).toBe('AUTO_APPROVE_CHECK')
    })

    it('AUTO_APPROVE_CHECK → DONE on round ≥ 2 + all resolved + CI green', () => {
      const result = sm.transition('review', 'AUTO_APPROVE_CHECK', 'DONE')
      expect(result.state).toBe('DONE')
    })

    it('AUTO_APPROVE_CHECK → ESCALATED on round ≥ 2 + unresolved', () => {
      const result = sm.transition('review', 'AUTO_APPROVE_CHECK', 'ESCALATED')
      expect(result.state).toBe('ESCALATED')
    })
  })

  describe('maintenance lifecycle', () => {
    it('initial state is CHECKING', () => {
      const valid = sm.getValidTransitions('maintenance', 'CHECKING')
      expect(valid).toContain('FIXING')
      expect(valid).toContain('IDLE')
      expect(valid).toContain('DONE')
      expect(valid).toContain('ESCALATED')
    })

    it('CHECKING → FIXING on issues found', () => {
      const result = sm.transition('maintenance', 'CHECKING', 'FIXING')
      expect(result.state).toBe('FIXING')
    })

    it('CHECKING → IDLE on no issues (schedule next check)', () => {
      const result = sm.transition('maintenance', 'CHECKING', 'IDLE')
      expect(result.state).toBe('IDLE')
    })

    it('FIXING → PUSHING on fixes ready', () => {
      const result = sm.transition('maintenance', 'FIXING', 'PUSHING')
      expect(result.state).toBe('PUSHING')
    })

    it('PUSHING → CHECKING on push complete (increment cycle)', () => {
      const result = sm.transition('maintenance', 'PUSHING', 'CHECKING')
      expect(result.state).toBe('CHECKING')
    })

    it('CHECKING → DONE on all green + approved', () => {
      const result = sm.transition('maintenance', 'CHECKING', 'DONE')
      expect(result.state).toBe('DONE')
    })

    it('CHECKING → ESCALATED on cycle > 3', () => {
      const result = sm.transition('maintenance', 'CHECKING', 'ESCALATED')
      expect(result.state).toBe('ESCALATED')
    })

    it('FIXING → ESCALATED on unfixable issue', () => {
      const result = sm.transition('maintenance', 'FIXING', 'ESCALATED')
      expect(result.state).toBe('ESCALATED')
    })
  })

  describe('state persistence', () => {
    it('returns new state after transition', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE')
      expect(result.state).toBe('INTAKE')
    })

    it('includes transition metadata (timestamp, trigger, actor)', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE', {
        trigger: 'dispatch',
        actor: 'orchestrator',
      })
      expect(result.timestamp).toBeDefined()
      expect(typeof result.timestamp).toBe('string')
      expect(() => new Date(result.timestamp)).not.toThrow()
      expect(result.trigger).toBe('dispatch')
      expect(result.actor).toBe('orchestrator')
    })

    it('state is serializable to JSON (for DB storage)', () => {
      const result = sm.transition('pipeline', 'INTAKE', 'RESEARCH', {
        trigger: 'intake_complete',
        actor: 'worker-1',
      })
      const json = JSON.stringify(result)
      const parsed = JSON.parse(json)
      expect(parsed.state).toBe('RESEARCH')
      expect(parsed.timestamp).toBe(result.timestamp)
      expect(parsed.trigger).toBe('intake_complete')
      expect(parsed.actor).toBe('worker-1')
    })
  })
})
