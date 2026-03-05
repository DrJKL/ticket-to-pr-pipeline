export interface WrapperConfig {
  ticketId: string
  branch: string
  worker: string
  repo: string
  skillName: string
  skillPrompt: string
  apiUrl: string
  apiKey: string
  nextState: string
  failureState: string
}

export function generatePreSkillScript(config: WrapperConfig): string {
  const { ticketId, branch, apiUrl } = config

  return `#!/usr/bin/env bash
set -euo pipefail

# Idempotent branch creation
git fetch origin main
if git rev-parse --verify "${branch}" 2>/dev/null; then
  git checkout "${branch}"
else
  git checkout origin/main
  if ! git checkout -b "${branch}"; then
    echo "Branch creation failed — fetching latest main and retrying..."
    git fetch origin main
    git checkout origin/main
    git checkout -b "${branch}"
  fi
fi

# Register branch in pipeline API
curl -sf -X POST "${apiUrl}/tickets/${ticketId}/register" \\
  -H "Authorization: Bearer \${PIPELINE_API_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{"branch":"${branch}"}'

# Set environment variables for downstream scripts
export PIPELINE_BRANCH="${branch}"
export TICKET_ID="${ticketId}"
export PIPELINE_API_URL="${apiUrl}"
`
}

export function generatePostSkillScript(
  config: WrapperConfig,
  state?: string,
): string {
  const { ticketId, apiUrl } = config
  const resolvedState = state ?? config.nextState

  return `#!/usr/bin/env bash

# Transition pipeline state
TRANSITION_RESPONSE=$(curl -sf -X POST "${apiUrl}/tickets/${ticketId}/transition" \\
  -H "Authorization: Bearer \${PIPELINE_API_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{"state":"${resolvedState}"}' 2>&1) || {
  echo "ERROR: Pipeline API state transition failed: \${TRANSITION_RESPONSE}" >&2
  exit 1
}

exit 0
`
}

export function generateFullWrapper(config: WrapperConfig): string {
  const { worker, repo, branch, skillPrompt, nextState, failureState } = config

  const preSkill = generatePreSkillScript(config)
  const postSkillSuccess = generatePostSkillScript(config, nextState)
  const postSkillFailure = generatePostSkillScript(config, failureState)

  return `#!/usr/bin/env bash
set -euo pipefail

# --- Pre-skill setup ---
${preSkill.replace(/^#!\/usr\/bin\/env bash\nset -euo pipefail\n/, '')}

# --- Skill invocation ---
set +e
amp-dispatch ${worker} ${repo} ${branch} "${skillPrompt}"
SKILL_EXIT=$?
set -e

# --- Post-skill cleanup ---
if [ "\${SKILL_EXIT}" -eq 0 ]; then
${indentScript(postSkillSuccess)}
else
  echo "Skill failed with exit code \${SKILL_EXIT} — running post-skill with failure state..."
${indentScript(postSkillFailure)}
fi

exit \${SKILL_EXIT}
`
}

function indentScript(script: string): string {
  return script
    .replace(/^#!\/usr\/bin\/env bash\n/, '')
    .split('\n')
    .map((line) => (line.trim() ? `  ${line}` : ''))
    .join('\n')
    .trim()
}

export const WrapperGenerator = {
  generatePreSkillScript,
  generatePostSkillScript,
  generateFullWrapper,
}
