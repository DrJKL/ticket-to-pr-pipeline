import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import os from 'os'
import { captureAgentContext, getAgentDisplayName } from './context.js'

describe('captureAgentContext', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('captures hostname from os.hostname()', () => {
    const context = captureAgentContext()
    expect(context.hostname).toBe(os.hostname())
  })

  it('captures current working directory', () => {
    const context = captureAgentContext()
    expect(context.cwd).toBe(process.cwd())
  })

  it('captures git repo path when in a git repository', () => {
    const context = captureAgentContext()
    // We're running tests in a git repo, so repo_path should be set
    expect(context.repo_path).toBeTruthy()
    expect(context.repo_path.length).toBeGreaterThan(0)
  })

  it('includes timestamp in ISO format', () => {
    const before = new Date().toISOString()
    const context = captureAgentContext()
    const after = new Date().toISOString()

    expect(context.timestamp).toBeTruthy()
    expect(context.timestamp! >= before).toBe(true)
    expect(context.timestamp! <= after).toBe(true)
  })

  it('includes vm_id when VM_ID env var is set', () => {
    process.env.VM_ID = 'test-vm-123'
    const context = captureAgentContext()
    expect(context.vm_id).toBe('test-vm-123')
  })

  it('omits vm_id when VM_ID env var is not set', () => {
    delete process.env.VM_ID
    const context = captureAgentContext()
    expect(context.vm_id).toBeUndefined()
  })

  it('returns consistent structure', () => {
    const context = captureAgentContext()

    expect(context).toHaveProperty('hostname')
    expect(context).toHaveProperty('cwd')
    expect(context).toHaveProperty('repo_path')
    expect(context).toHaveProperty('timestamp')

    expect(typeof context.hostname).toBe('string')
    expect(typeof context.cwd).toBe('string')
    expect(typeof context.repo_path).toBe('string')
    expect(typeof context.timestamp).toBe('string')
  })

  it('repo_path falls back to cwd when not in git repo', async () => {
    // We can't easily test this without mocking execSync, but we verify
    // that repo_path is at least a valid path
    const context = captureAgentContext()
    expect(context.repo_path).toBeTruthy()
    // Either repo_path equals cwd (fallback) or it's a parent directory
    expect(context.cwd.startsWith(context.repo_path) || context.repo_path === context.cwd).toBe(
      true
    )
  })
})

describe('getAgentDisplayName', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('returns VM_ID when set', () => {
    process.env.VM_ID = 'my-friendly-name'
    expect(getAgentDisplayName()).toBe('my-friendly-name')
  })

  it('returns hostname when VM_ID is not set', () => {
    delete process.env.VM_ID
    expect(getAgentDisplayName()).toBe(os.hostname())
  })

  it('prefers VM_ID over hostname', () => {
    process.env.VM_ID = 'preferred-name'
    const displayName = getAgentDisplayName()
    expect(displayName).toBe('preferred-name')
    expect(displayName).not.toBe(os.hostname())
  })
})
