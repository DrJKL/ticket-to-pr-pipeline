export const SKILL_MAP: Record<string, string> = {
  INTAKE: 'ticket-intake',
  RESEARCH: 'research-orchestrator',
  PLANNING: 'plan-generator',
  IMPLEMENTATION: 'executing-plans',
  QA: 'quality-gates-runner',
  REVIEW: 'review-orchestrator',
  PR_CREATION: 'pr-creator',
}

export function getSkillForState(state: string): string | null {
  return SKILL_MAP[state] ?? null
}
