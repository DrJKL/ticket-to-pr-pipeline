import { execSync } from 'child_process'
import os from 'os'
import type { AgentContext } from '@pipeline/shared'

/**
 * Captures the current agent context including hostname, VM ID, working directory, and git repo path.
 * This context is automatically attached to ticket creation and state transitions.
 *
 * @returns AgentContext object with current machine/directory information
 */
export function captureAgentContext(): AgentContext {
  const cwd = process.cwd()

  let repoPath = cwd
  try {
    repoPath = execSync('git rev-parse --show-toplevel', {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
  } catch {
    // Not in a git repo, use cwd as fallback
  }

  const context: AgentContext = {
    hostname: os.hostname(),
    cwd,
    repo_path: repoPath,
    timestamp: new Date().toISOString(),
  }

  // Only include vm_id if set
  if (process.env.VM_ID) {
    context.vm_id = process.env.VM_ID
  }

  return context
}

/**
 * Gets a display name for the current agent context.
 * Prefers VM_ID if set, otherwise uses hostname.
 *
 * @returns Friendly display name for the current machine
 */
export function getAgentDisplayName(): string {
  return process.env.VM_ID || os.hostname()
}
