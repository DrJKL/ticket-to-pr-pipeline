import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockGitHubIssue } from '@pipeline/shared'
import { CodeRabbitFlow } from './coderabbit-flow.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))

describe('CodeRabbitFlow', () => {
  let flow: CodeRabbitFlow

  beforeEach(() => {
    flow = new CodeRabbitFlow()
  })

  describe('handleIssue', () => {
    it('returns terminal for a simple issue', async () => {
      const issue = createMockGitHubIssue({ title: 'Fix typo in README' })
      const result = await flow.handleIssue(issue)
      expect(result).toBe('terminal')
    })

    it('returns full_pipeline for a complex issue by label', async () => {
      const issue = createMockGitHubIssue({
        title: 'Fix typo',
        labels: [{ name: 'multi-file' }],
      })
      const result = await flow.handleIssue(issue)
      expect(result).toBe('full_pipeline')
    })

    it('returns full_pipeline for a complex issue by title', async () => {
      const issue = createMockGitHubIssue({
        title: 'Refactor the auth module',
      })
      const result = await flow.handleIssue(issue)
      expect(result).toBe('full_pipeline')
    })
  })

  describe('assessComplexity', () => {
    it('returns simple for issue with no complex indicators', async () => {
      const issue = createMockGitHubIssue({ title: 'Fix typo', labels: [] })
      expect(await flow.assessComplexity(issue)).toBe('simple')
    })

    it('returns complex for issue with multi-file label', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'multi-file' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for issue with design label', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'design' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for issue with architecture label', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'architecture' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for issue with refactor label', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'refactor' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for issue with breaking label', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'breaking' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('handles case-insensitive label matching', async () => {
      const issue = createMockGitHubIssue({ labels: [{ name: 'Multi-File' }] })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for issue with complex indicator in title', async () => {
      const issue = createMockGitHubIssue({ title: 'multi-file change needed' })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for title containing Design Review', async () => {
      const issue = createMockGitHubIssue({ title: 'Design Review' })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for title containing Architecture overhaul', async () => {
      const issue = createMockGitHubIssue({ title: 'Architecture overhaul' })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for title containing refactor', async () => {
      const issue = createMockGitHubIssue({ title: 'Refactor the auth module' })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for title containing breaking', async () => {
      const issue = createMockGitHubIssue({ title: 'Fix breaking change in API' })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex with both complex label and title without double-counting', async () => {
      const issue = createMockGitHubIssue({
        title: 'Refactor auth module',
        labels: [{ name: 'refactor' }],
      })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns complex for label that partially contains indicator', async () => {
      const issue = createMockGitHubIssue({
        title: 'Fix something',
        labels: [{ name: 'needs-refactoring' }],
      })
      expect(await flow.assessComplexity(issue)).toBe('complex')
    })

    it('returns simple for issue with empty labels array', async () => {
      const issue = createMockGitHubIssue({ title: 'Fix typo', labels: [] })
      expect(await flow.assessComplexity(issue)).toBe('simple')
    })

    it('returns simple for issue with empty title', async () => {
      const issue = createMockGitHubIssue({ title: '', labels: [{ name: 'bug' }] })
      expect(await flow.assessComplexity(issue)).toBe('simple')
    })
  })
})
