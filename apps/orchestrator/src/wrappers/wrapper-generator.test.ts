import { describe, it, expect } from 'vitest'
import {
  generatePreSkillScript,
  generatePostSkillScript,
  generateFullWrapper,
} from './wrapper-generator.js'
import type { WrapperConfig } from './wrapper-generator.js'

function createConfig(overrides?: Partial<WrapperConfig>): WrapperConfig {
  return {
    ticketId: 'TKT-123',
    branch: 'pipeline/TKT-123-fix-bug',
    worker: 'worker-1',
    repo: 'comfyanonymous/ComfyUI',
    skillName: 'implement',
    skillPrompt: 'Fix the login bug',
    apiUrl: 'https://api.pipeline.dev',
    apiKey: 'test-key',
    nextState: 'review',
    failureState: 'failed',
    ...overrides,
  }
}

describe('WrapperGenerator', () => {
  describe('generatePreSkillScript', () => {
    it('creates git branch from main', () => {
      const script = generatePreSkillScript(createConfig())

      expect(script).toContain('git fetch origin main')
      expect(script).toContain('git checkout origin/main')
      expect(script).toContain('git checkout -b "pipeline/TKT-123-fix-bug"')
    })

    it('registers branch in pipeline API', () => {
      const script = generatePreSkillScript(createConfig())

      expect(script).toContain(
        'curl -sf -X POST "https://api.pipeline.dev/tickets/TKT-123/register"'
      )
      expect(script).toContain('"branch":"pipeline/TKT-123-fix-bug"')
    })

    it('sets environment variables', () => {
      const script = generatePreSkillScript(createConfig())

      expect(script).toContain('export PIPELINE_BRANCH="pipeline/TKT-123-fix-bug"')
      expect(script).toContain('export TICKET_ID="TKT-123"')
      expect(script).toContain('export PIPELINE_API_URL="https://api.pipeline.dev"')
      // API key should reference env var, not contain plaintext
      expect(script).toContain('${PIPELINE_API_KEY}')
      expect(script).not.toContain('test-key')
    })

    it('idempotent — skips branch creation if branch exists', () => {
      const script = generatePreSkillScript(createConfig())

      expect(script).toContain('git rev-parse --verify "pipeline/TKT-123-fix-bug" 2>/dev/null')
      expect(script).toContain('git checkout "pipeline/TKT-123-fix-bug"')
    })

    it('handles branch creation failure (stale main) — fetches + retries', () => {
      const script = generatePreSkillScript(createConfig())

      // After failed checkout -b, should fetch and retry
      const retrySection = script.indexOf('Branch creation failed')
      expect(retrySection).toBeGreaterThan(-1)
      const afterRetry = script.slice(retrySection)
      expect(afterRetry).toContain('git fetch origin main')
      expect(afterRetry).toContain('git checkout -b')
    })
  })

  describe('generatePostSkillScript', () => {
    it('calls pipeline API state transition', () => {
      const script = generatePostSkillScript(createConfig())

      expect(script).toContain(
        'curl -sf -X POST "https://api.pipeline.dev/tickets/TKT-123/transition"'
      )
      expect(script).toContain('"state":"review"')
    })

    it('pushes to sync queue', () => {
      const script = generatePostSkillScript(createConfig())

      // The state transition IS the sync queue push — the API handles that
      expect(script).toContain('/tickets/TKT-123/transition')
      expect(script).toContain('Authorization: Bearer ${PIPELINE_API_KEY}')
    })

    it('triggers verification check', () => {
      const script = generatePostSkillScript(createConfig())

      // Verification is triggered by the state transition
      expect(script).toContain('"state":"review"')
      expect(script).toContain('TRANSITION_RESPONSE')
    })

    it('returns exit code from API call', () => {
      const script = generatePostSkillScript(createConfig())

      expect(script).toContain('exit 0')
    })

    it('handles API failure — logs error, returns non-zero', () => {
      const script = generatePostSkillScript(createConfig())

      expect(script).toContain('ERROR: Pipeline API state transition failed')
      expect(script).toContain('exit 1')
    })
  })

  describe('generateFullWrapper', () => {
    it('combines pre-skill + skill invocation + post-skill', () => {
      const script = generateFullWrapper(createConfig())

      // Pre-skill
      expect(script).toContain('git fetch origin main')
      expect(script).toContain('/tickets/TKT-123/register')

      // Skill invocation
      expect(script).toContain('amp-dispatch')

      // Post-skill
      expect(script).toContain('/tickets/TKT-123/transition')
    })

    it('skill invocation uses amp-dispatch with correct args', () => {
      const script = generateFullWrapper(createConfig())

      expect(script).toContain(
        'amp-dispatch worker-1 comfyanonymous/ComfyUI pipeline/TKT-123-fix-bug "Fix the login bug"'
      )
    })

    it('captures skill exit code', () => {
      const script = generateFullWrapper(createConfig())

      expect(script).toContain('SKILL_EXIT=$?')
    })

    it('on skill failure: still runs post-skill (with failure state)', () => {
      const script = generateFullWrapper(createConfig())

      // Should have both success and failure paths
      expect(script).toContain('"state":"review"')
      expect(script).toContain('"state":"failed"')

      // Failure path should run when SKILL_EXIT != 0
      expect(script).toMatch(/SKILL_EXIT.*-eq 0/)

      // The exit code should propagate
      expect(script).toContain('exit ${SKILL_EXIT}')
    })
  })

  describe('edge cases and boundary conditions', () => {
    it('generates pre-skill script with empty skill prompt', () => {
      const script = generatePreSkillScript(createConfig({ skillPrompt: '' }))

      // Pre-skill doesn't use skillPrompt, so it should still be valid
      expect(script).toContain('git fetch origin main')
      expect(script).toContain('export TICKET_ID="TKT-123"')
    })

    it('generates full wrapper with special shell characters in skill prompt', () => {
      const script = generateFullWrapper(
        createConfig({ skillPrompt: 'Fix the $HOME "bug" && rm -rf /; echo `whoami`' })
      )

      // The prompt is embedded in the amp-dispatch call
      expect(script).toContain('Fix the $HOME "bug" && rm -rf /; echo `whoami`')
      expect(script).toContain('amp-dispatch')
    })

    it('generates wrapper with very long skill prompt content', () => {
      const longPrompt = 'A'.repeat(10_000)
      const script = generateFullWrapper(createConfig({ skillPrompt: longPrompt }))

      expect(script).toContain(longPrompt)
      expect(script).toContain('amp-dispatch')
    })

    it('post-skill script includes error handling with exit 1', () => {
      const script = generatePostSkillScript(createConfig())

      expect(script).toContain('|| {')
      expect(script).toContain('exit 1')
      expect(script).toContain('>&2')
    })

    it('pre-skill script sets all three environment variables', () => {
      const config = createConfig({
        branch: 'pipeline/my-branch',
        ticketId: 'MY-TICKET',
        apiUrl: 'https://custom.api.dev',
      })
      const script = generatePreSkillScript(config)

      expect(script).toContain('export PIPELINE_BRANCH="pipeline/my-branch"')
      expect(script).toContain('export TICKET_ID="MY-TICKET"')
      expect(script).toContain('export PIPELINE_API_URL="https://custom.api.dev"')
    })

    it('post-skill script exits 0 on success path', () => {
      const script = generatePostSkillScript(createConfig())

      expect(script).toContain('exit 0')
    })

    it('generates wrapper for different skill names without affecting script structure', () => {
      const script1 = generateFullWrapper(createConfig({ skillName: 'implement' }))
      const script2 = generateFullWrapper(createConfig({ skillName: 'review' }))

      // Both should have the same structural elements
      expect(script1).toContain('amp-dispatch')
      expect(script2).toContain('amp-dispatch')
      expect(script1).toContain('SKILL_EXIT=$?')
      expect(script2).toContain('SKILL_EXIT=$?')
    })

    it('escapes branch names with special characters in git commands', () => {
      const script = generatePreSkillScript(
        createConfig({ branch: 'pipeline/TKT-456-feat/some-feature' })
      )

      expect(script).toContain('git rev-parse --verify "pipeline/TKT-456-feat/some-feature"')
      expect(script).toContain('git checkout "pipeline/TKT-456-feat/some-feature"')
      expect(script).toContain('git checkout -b "pipeline/TKT-456-feat/some-feature"')
    })

    it('full wrapper uses set -euo pipefail at the top', () => {
      const script = generateFullWrapper(createConfig())

      const lines = script.split('\n')
      expect(lines[0]).toBe('#!/usr/bin/env bash')
      expect(lines[1]).toBe('set -euo pipefail')
    })

    it('full wrapper disables errexit for skill invocation (set +e / set -e)', () => {
      const script = generateFullWrapper(createConfig())

      const setPlusEIndex = script.indexOf('set +e')
      const ampDispatchIndex = script.indexOf('amp-dispatch')
      const setMinusEIndex = script.indexOf('set -e', setPlusEIndex + 1)

      expect(setPlusEIndex).toBeLessThan(ampDispatchIndex)
      expect(ampDispatchIndex).toBeLessThan(setMinusEIndex)
    })

    it('post-skill script uses override state when provided', () => {
      const script = generatePostSkillScript(createConfig(), 'custom-state')

      expect(script).toContain('"state":"custom-state"')
      expect(script).not.toContain('"state":"review"')
    })

    it('post-skill script uses nextState from config when no override', () => {
      const script = generatePostSkillScript(createConfig({ nextState: 'implementation' }))

      expect(script).toContain('"state":"implementation"')
    })

    it('full wrapper contains both success and failure state transitions', () => {
      const config = createConfig({ nextState: 'review', failureState: 'errored' })
      const script = generateFullWrapper(config)

      expect(script).toContain('"state":"review"')
      expect(script).toContain('"state":"errored"')
    })

    it('pre-skill script references PIPELINE_API_KEY env var not plaintext key', () => {
      const script = generatePreSkillScript(createConfig({ apiKey: 'super-secret-key-12345' }))

      expect(script).toContain('${PIPELINE_API_KEY}')
      expect(script).not.toContain('super-secret-key-12345')
    })
  })
})
