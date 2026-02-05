-- migrate:up

-- Add JSONB columns for context tracking
-- origin_context: captured when ticket is first created
-- last_context: updated on every state transition
ALTER TABLE tickets ADD COLUMN origin_context JSONB;
ALTER TABLE tickets ADD COLUMN last_context JSONB;

-- Add to state_history for full audit trail of which machine performed each transition
ALTER TABLE state_history ADD COLUMN agent_context JSONB;

-- Backfill origin_context from existing agent_vm_id where available
UPDATE tickets 
SET origin_context = jsonb_build_object('vm_id', agent_vm_id, 'hostname', agent_vm_id)
WHERE agent_vm_id IS NOT NULL AND origin_context IS NULL;

-- Create indexes for querying by hostname/vm_id
CREATE INDEX idx_tickets_origin_hostname ON tickets ((origin_context->>'hostname'));
CREATE INDEX idx_tickets_origin_vm_id ON tickets ((origin_context->>'vm_id'));
CREATE INDEX idx_tickets_last_hostname ON tickets ((last_context->>'hostname'));
CREATE INDEX idx_tickets_last_vm_id ON tickets ((last_context->>'vm_id'));

COMMENT ON COLUMN tickets.origin_context IS 'Context from when ticket was created: {hostname, vm_id, cwd, repo_path, timestamp}';
COMMENT ON COLUMN tickets.last_context IS 'Context from last state transition: {hostname, vm_id, cwd, repo_path, timestamp}';
COMMENT ON COLUMN state_history.agent_context IS 'Context of agent performing this transition';

-- migrate:down
DROP INDEX IF EXISTS idx_tickets_origin_hostname;
DROP INDEX IF EXISTS idx_tickets_origin_vm_id;
DROP INDEX IF EXISTS idx_tickets_last_hostname;
DROP INDEX IF EXISTS idx_tickets_last_vm_id;
ALTER TABLE tickets DROP COLUMN IF EXISTS origin_context;
ALTER TABLE tickets DROP COLUMN IF EXISTS last_context;
ALTER TABLE state_history DROP COLUMN IF EXISTS agent_context;
