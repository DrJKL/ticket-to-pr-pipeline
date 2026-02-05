import { z } from 'zod'
import { TICKET_STATES } from '@pipeline/shared'

export const TicketStateSchema = z.enum(TICKET_STATES)

/**
 * Schema for agent context - captures machine/directory info for tracking
 * where tickets were created and last worked on.
 */
export const AgentContextSchema = z
  .object({
    hostname: z.string(),
    vm_id: z.string().optional(),
    cwd: z.string(),
    repo_path: z.string(),
    timestamp: z.string().optional(),
  })
  .nullable()
  .optional()

export type AgentContextInput = z.infer<typeof AgentContextSchema>

export const CreateTicketSchema = z
  .object({
    notion_page_id: z.string().min(1).optional(),
    github_issue_url: z.string().url().optional(),
    title: z.string().optional(),
    source: z.enum(['notion', 'github']).default('notion'),
    metadata: z.record(z.unknown()).optional(),
    context: AgentContextSchema,
  })
  .refine((data) => data.notion_page_id || data.github_issue_url, {
    message: 'Either notion_page_id or github_issue_url must be provided',
  })

export type CreateTicketInput = z.infer<typeof CreateTicketSchema>

export const TransitionStateSchema = z.object({
  to_state: TicketStateSchema,
  reason: z.string().optional(),
  context: AgentContextSchema,
})

export type TransitionStateInput = z.infer<typeof TransitionStateSchema>

export const SetPRCreatedSchema = z.object({
  pr_url: z.string().url(),
})

export type SetPRCreatedInput = z.infer<typeof SetPRCreatedSchema>

export const QueueSyncSchema = z.object({
  ticket_id: z.string().uuid(),
  action: z.enum(['update_status', 'update_pr_url', 'mark_done']),
  payload: z
    .object({
      status: z.string().optional(),
      prUrl: z.string().optional(),
    })
    .default({}),
  priority: z.enum(['high', 'normal', 'low']).default('normal'),
})

export type QueueSyncInput = z.infer<typeof QueueSyncSchema>

export const ListTicketsQuerySchema = z.object({
  state: TicketStateSchema.optional(),
  agent_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export type ListTicketsQuery = z.infer<typeof ListTicketsQuerySchema>

export const ClaimTicketSchema = z.object({
  preferred_states: z.array(TicketStateSchema).optional(),
  lease_duration: z.string().optional(),
})

export type ClaimTicketInput = z.infer<typeof ClaimTicketSchema>

export const HeartbeatSchema = z.object({
  extension: z.string().optional(),
})

export type HeartbeatInput = z.infer<typeof HeartbeatSchema>

export const ReleaseSchema = z.object({})

export type ReleaseInput = z.infer<typeof ReleaseSchema>

export const RegisterBranchSchema = z.object({
  branch: z
    .string()
    .min(1)
    .regex(/^[^\s~^:?*[\]\\]+$/, 'Invalid git branch name'),
  repo: z.string().regex(/^[^/]+\/[^/]+$/, 'Must be in owner/repo format'),
})

export type RegisterBranchInput = z.infer<typeof RegisterBranchSchema>
