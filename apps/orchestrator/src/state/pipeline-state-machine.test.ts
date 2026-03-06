import { describe, it, expect } from 'vitest'
import { PipelineStateMachine, TransitionError } from './pipeline-state-machine.js'
import type { PipelineState } from '../types.js'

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

  describe('getValidTransitions edge cases', () => {
    it('returns ["INTAKE"] for pipeline QUEUED state', () => {
      expect(sm.getValidTransitions('pipeline', 'QUEUED')).toEqual(['INTAKE'])
    })

    it('returns [] for pipeline DONE state (terminal)', () => {
      expect(sm.getValidTransitions('pipeline', 'DONE')).toEqual([])
    })

    it('returns [] for pipeline ESCALATED state (terminal)', () => {
      expect(sm.getValidTransitions('pipeline', 'ESCALATED')).toEqual([])
    })

    it('returns ["QUEUED"] for pipeline FAILED state (can retry)', () => {
      expect(sm.getValidTransitions('pipeline', 'FAILED')).toEqual(['QUEUED'])
    })

    it('returns ["SETTLE_WAIT", "REVIEWING"] for review SETTLE_WAIT', () => {
      expect(sm.getValidTransitions('review', 'SETTLE_WAIT')).toEqual(['SETTLE_WAIT', 'REVIEWING'])
    })

    it('returns [] for review DONE (terminal)', () => {
      expect(sm.getValidTransitions('review', 'DONE')).toEqual([])
    })

    it('returns ["FIXING", "IDLE", "DONE", "ESCALATED"] for maintenance CHECKING', () => {
      expect(sm.getValidTransitions('maintenance', 'CHECKING')).toEqual([
        'FIXING',
        'IDLE',
        'DONE',
        'ESCALATED',
      ])
    })

    it('returns [] for maintenance DONE (terminal)', () => {
      expect(sm.getValidTransitions('maintenance', 'DONE')).toEqual([])
    })

    it('returns empty array for unknown state', () => {
      expect(sm.getValidTransitions('pipeline', 'NONEXISTENT' as PipelineState)).toEqual([])
    })
  })

  describe('canTransition', () => {
    it('returns true for valid pipeline transitions', () => {
      expect(sm.canTransition('pipeline', 'QUEUED', 'INTAKE')).toBe(true)
      expect(sm.canTransition('pipeline', 'INTAKE', 'RESEARCH')).toBe(true)
    })

    it('returns false for invalid pipeline transitions', () => {
      expect(sm.canTransition('pipeline', 'QUEUED', 'DONE')).toBe(false)
      expect(sm.canTransition('pipeline', 'INTAKE', 'MAINTENANCE')).toBe(false)
    })

    it('returns true for valid review transitions', () => {
      expect(sm.canTransition('review', 'SETTLE_WAIT', 'REVIEWING')).toBe(true)
      expect(sm.canTransition('review', 'REVIEWING', 'FINDINGS_READY')).toBe(true)
    })

    it('returns false for invalid review transitions', () => {
      expect(sm.canTransition('review', 'SETTLE_WAIT', 'DONE')).toBe(false)
      expect(sm.canTransition('review', 'REVIEWING', 'DONE')).toBe(false)
    })

    it('returns true for valid maintenance transitions', () => {
      expect(sm.canTransition('maintenance', 'CHECKING', 'FIXING')).toBe(true)
      expect(sm.canTransition('maintenance', 'FIXING', 'PUSHING')).toBe(true)
    })

    it('returns false for invalid maintenance transitions', () => {
      expect(sm.canTransition('maintenance', 'CHECKING', 'PUSHING')).toBe(false)
      expect(sm.canTransition('maintenance', 'IDLE', 'DONE')).toBe(false)
    })

    it('returns false for terminal states (DONE → anything)', () => {
      expect(sm.canTransition('pipeline', 'DONE', 'QUEUED')).toBe(false)
      expect(sm.canTransition('review', 'DONE', 'SETTLE_WAIT')).toBe(false)
      expect(sm.canTransition('maintenance', 'DONE', 'CHECKING')).toBe(false)
    })

    it('returns false for invalid state name', () => {
      expect(sm.canTransition('pipeline', 'NONEXISTENT' as PipelineState, 'INTAKE')).toBe(false)
    })
  })

  describe('transition edge cases', () => {
    it('TransitionError has correct from, to, and lifecycle properties', () => {
      try {
        sm.transition('pipeline', 'QUEUED', 'DONE')
        expect.fail('should have thrown')
      } catch (e) {
        expect(e).toBeInstanceOf(TransitionError)
        const err = e as TransitionError
        expect(err.from).toBe('QUEUED')
        expect(err.to).toBe('DONE')
        expect(err.lifecycle).toBe('pipeline')
        expect(err.message).toBe('Invalid transition: QUEUED → DONE in pipeline lifecycle')
      }
    })

    it('metadata is optional (trigger and actor not included when undefined)', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE')
      expect(result.trigger).toBeUndefined()
      expect(result.actor).toBeUndefined()
      expect('trigger' in result).toBe(false)
      expect('actor' in result).toBe(false)
    })

    it('metadata with only trigger (no actor)', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE', {
        trigger: 'dispatch',
      })
      expect(result.trigger).toBe('dispatch')
      expect(result.actor).toBeUndefined()
      expect('actor' in result).toBe(false)
    })

    it('metadata with only actor (no trigger)', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE', {
        actor: 'worker-1',
      })
      expect(result.actor).toBe('worker-1')
      expect(result.trigger).toBeUndefined()
      expect('trigger' in result).toBe(false)
    })

    it('timestamp is a valid ISO string', () => {
      const result = sm.transition('pipeline', 'QUEUED', 'INTAKE')
      const parsed = new Date(result.timestamp)
      expect(parsed.toISOString()).toBe(result.timestamp)
      expect(Math.abs(parsed.getTime() - Date.now())).toBeLessThan(5000)
    })

    it('FAILED → QUEUED is a valid pipeline transition (retry)', () => {
      const result = sm.transition('pipeline', 'FAILED', 'QUEUED', {
        trigger: 'retry',
        actor: 'orchestrator',
      })
      expect(result.state).toBe('QUEUED')
      expect(result.trigger).toBe('retry')
    })
  })

  describe('cross-lifecycle', () => {
    it('all three lifecycles work independently', () => {
      const p = sm.transition('pipeline', 'QUEUED', 'INTAKE')
      const r = sm.transition('review', 'SETTLE_WAIT', 'REVIEWING')
      const m = sm.transition('maintenance', 'CHECKING', 'FIXING')
      expect(p.state).toBe('INTAKE')
      expect(r.state).toBe('REVIEWING')
      expect(m.state).toBe('FIXING')
    })

    it('terminal states have no valid transitions in any lifecycle', () => {
      expect(sm.getValidTransitions('pipeline', 'DONE')).toEqual([])
      expect(sm.getValidTransitions('pipeline', 'ESCALATED')).toEqual([])
      expect(sm.getValidTransitions('review', 'DONE')).toEqual([])
      expect(sm.getValidTransitions('review', 'ESCALATED')).toEqual([])
      expect(sm.getValidTransitions('maintenance', 'DONE')).toEqual([])
      expect(sm.getValidTransitions('maintenance', 'ESCALATED')).toEqual([])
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
