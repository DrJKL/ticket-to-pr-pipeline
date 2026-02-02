import { describe, it, expect } from 'vitest';
import { TICKET_STATES, VALID_TRANSITIONS, type TicketState } from './types.js';

describe('TICKET_STATES', () => {
  it('should contain all expected states', () => {
    expect(TICKET_STATES).toContain('INTAKE');
    expect(TICKET_STATES).toContain('RESEARCH');
    expect(TICKET_STATES).toContain('PLANNING');
    expect(TICKET_STATES).toContain('IMPLEMENTATION');
    expect(TICKET_STATES).toContain('PR_CREATED');
    expect(TICKET_STATES).toContain('DONE');
    expect(TICKET_STATES).toContain('BLOCKED');
    expect(TICKET_STATES).toContain('ABANDONED');
    expect(TICKET_STATES).toContain('FAILED');
  });

  it('should have exactly 9 states', () => {
    expect(TICKET_STATES).toHaveLength(9);
  });
});

describe('VALID_TRANSITIONS', () => {
  it('should have transitions defined for every state', () => {
    for (const state of TICKET_STATES) {
      expect(VALID_TRANSITIONS).toHaveProperty(state);
      expect(Array.isArray(VALID_TRANSITIONS[state])).toBe(true);
    }
  });

  it('should only allow valid states in transitions', () => {
    for (const state of TICKET_STATES) {
      const transitions = VALID_TRANSITIONS[state];
      for (const targetState of transitions) {
        expect(TICKET_STATES).toContain(targetState);
      }
    }
  });

  describe('INTAKE state', () => {
    it('can transition to RESEARCH, BLOCKED, or ABANDONED', () => {
      expect(VALID_TRANSITIONS.INTAKE).toEqual(['RESEARCH', 'BLOCKED', 'ABANDONED']);
    });
  });

  describe('RESEARCH state', () => {
    it('can transition to PLANNING, BLOCKED, ABANDONED, or FAILED', () => {
      expect(VALID_TRANSITIONS.RESEARCH).toEqual([
        'PLANNING',
        'BLOCKED',
        'ABANDONED',
        'FAILED',
      ]);
    });
  });

  describe('PLANNING state', () => {
    it('can transition to IMPLEMENTATION, RESEARCH (back), BLOCKED, or ABANDONED', () => {
      expect(VALID_TRANSITIONS.PLANNING).toEqual([
        'IMPLEMENTATION',
        'RESEARCH',
        'BLOCKED',
        'ABANDONED',
      ]);
    });
  });

  describe('IMPLEMENTATION state', () => {
    it('can transition to PR_CREATED, PLANNING (back), BLOCKED, ABANDONED, or FAILED', () => {
      expect(VALID_TRANSITIONS.IMPLEMENTATION).toEqual([
        'PR_CREATED',
        'PLANNING',
        'BLOCKED',
        'ABANDONED',
        'FAILED',
      ]);
    });
  });

  describe('PR_CREATED state', () => {
    it('can transition to DONE, IMPLEMENTATION (back), ABANDONED, or FAILED', () => {
      expect(VALID_TRANSITIONS.PR_CREATED).toEqual([
        'DONE',
        'IMPLEMENTATION',
        'ABANDONED',
        'FAILED',
      ]);
    });
  });

  describe('DONE state', () => {
    it('is a terminal state with no transitions', () => {
      expect(VALID_TRANSITIONS.DONE).toEqual([]);
    });
  });

  describe('BLOCKED state', () => {
    it('can transition back to any active state or ABANDONED', () => {
      expect(VALID_TRANSITIONS.BLOCKED).toEqual([
        'INTAKE',
        'RESEARCH',
        'PLANNING',
        'IMPLEMENTATION',
        'ABANDONED',
      ]);
    });
  });

  describe('ABANDONED state', () => {
    it('can only transition back to INTAKE (restart)', () => {
      expect(VALID_TRANSITIONS.ABANDONED).toEqual(['INTAKE']);
    });
  });

  describe('FAILED state', () => {
    it('can transition to INTAKE (restart) or RESEARCH (retry)', () => {
      expect(VALID_TRANSITIONS.FAILED).toEqual(['INTAKE', 'RESEARCH']);
    });
  });

  describe('state machine invariants', () => {
    it('should not allow transitioning directly from INTAKE to DONE', () => {
      expect(VALID_TRANSITIONS.INTAKE).not.toContain('DONE');
    });

    it('should not allow transitioning directly from INTAKE to PR_CREATED', () => {
      expect(VALID_TRANSITIONS.INTAKE).not.toContain('PR_CREATED');
    });

    it('should ensure happy path exists: INTAKE -> RESEARCH -> PLANNING -> IMPLEMENTATION -> PR_CREATED -> DONE', () => {
      expect(VALID_TRANSITIONS.INTAKE).toContain('RESEARCH');
      expect(VALID_TRANSITIONS.RESEARCH).toContain('PLANNING');
      expect(VALID_TRANSITIONS.PLANNING).toContain('IMPLEMENTATION');
      expect(VALID_TRANSITIONS.IMPLEMENTATION).toContain('PR_CREATED');
      expect(VALID_TRANSITIONS.PR_CREATED).toContain('DONE');
    });

    it('should allow recovery from BLOCKED state to resume progress', () => {
      const blockedTransitions = VALID_TRANSITIONS.BLOCKED;
      expect(blockedTransitions).toContain('INTAKE');
      expect(blockedTransitions).toContain('RESEARCH');
      expect(blockedTransitions).toContain('PLANNING');
      expect(blockedTransitions).toContain('IMPLEMENTATION');
    });
  });
});

describe('isValidTransition helper', () => {
  function isValidTransition(from: TicketState, to: TicketState): boolean {
    return VALID_TRANSITIONS[from].includes(to);
  }

  it('returns true for valid transitions', () => {
    expect(isValidTransition('INTAKE', 'RESEARCH')).toBe(true);
    expect(isValidTransition('RESEARCH', 'PLANNING')).toBe(true);
    expect(isValidTransition('PR_CREATED', 'DONE')).toBe(true);
  });

  it('returns false for invalid transitions', () => {
    expect(isValidTransition('INTAKE', 'DONE')).toBe(false);
    expect(isValidTransition('DONE', 'INTAKE')).toBe(false);
    expect(isValidTransition('RESEARCH', 'PR_CREATED')).toBe(false);
  });
});
