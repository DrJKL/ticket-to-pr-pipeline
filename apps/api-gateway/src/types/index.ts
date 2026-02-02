import { z } from 'zod';
import { TICKET_STATES } from '@pipeline/shared';

export const TicketStateSchema = z.enum(TICKET_STATES);

export const CreateTicketSchema = z.object({
  notion_page_id: z.string().min(1),
  title: z.string().optional(),
  source: z.enum(['notion', 'github']).default('notion'),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateTicketInput = z.infer<typeof CreateTicketSchema>;

export const TransitionStateSchema = z.object({
  to_state: TicketStateSchema,
  trigger: z.string().optional(),
});

export type TransitionStateInput = z.infer<typeof TransitionStateSchema>;

export const SetPRCreatedSchema = z.object({
  pr_url: z.string().url(),
});

export type SetPRCreatedInput = z.infer<typeof SetPRCreatedSchema>;

export const QueueSyncSchema = z.object({
  ticket_id: z.string().uuid(),
  priority: z.enum(['high', 'normal', 'low']).default('normal'),
});

export type QueueSyncInput = z.infer<typeof QueueSyncSchema>;

export const ListTicketsQuerySchema = z.object({
  state: TicketStateSchema.optional(),
  agent_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListTicketsQuery = z.infer<typeof ListTicketsQuerySchema>;
