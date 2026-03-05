import type { OrchestratorConfig } from '@pipeline/shared'

export type { OrchestratorConfig }

export function loadConfig(overrides: Partial<OrchestratorConfig> = {}): OrchestratorConfig {
  return {
    mode: (process.env.ORCHESTRATOR_MODE as 'live' | 'shadow') ?? overrides.mode ?? 'shadow',
    githubPollIntervalMs:
      Number(process.env.GITHUB_POLL_INTERVAL_MS) || (overrides.githubPollIntervalMs ?? 300_000),
    notionPollIntervalMs:
      Number(process.env.NOTION_POLL_INTERVAL_MS) || (overrides.notionPollIntervalMs ?? 300_000),
    settleTimerMs: Number(process.env.SETTLE_TIMER_MS) || (overrides.settleTimerMs ?? 1_800_000),
    settleTimerMaxMs:
      Number(process.env.SETTLE_TIMER_MAX_MS) || (overrides.settleTimerMaxMs ?? 14_400_000),
    maintenanceIntervalMs:
      Number(process.env.MAINTENANCE_INTERVAL_MS) || (overrides.maintenanceIntervalMs ?? 1_200_000),
    maxMaintenanceCycles:
      Number(process.env.MAX_MAINTENANCE_CYCLES) || (overrides.maxMaintenanceCycles ?? 3),
    maxRetries: Number(process.env.MAX_RETRIES) || (overrides.maxRetries ?? 3),
    slackChannelId: process.env.SLACK_CHANNEL_ID ?? overrides.slackChannelId ?? '',
    githubUser: process.env.GITHUB_USER ?? overrides.githubUser ?? '',
    notionDatabaseId: process.env.NOTION_DATABASE_ID ?? overrides.notionDatabaseId ?? '',
  }
}
