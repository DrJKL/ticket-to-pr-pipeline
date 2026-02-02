-- migrate:up
CREATE TABLE state_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    
    from_state TEXT CHECK (from_state IS NULL OR from_state IN (
        'INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION',
        'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED'
    )),
    to_state TEXT NOT NULL CHECK (to_state IN (
        'INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION',
        'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED'
    )),
    
    trigger TEXT NOT NULL,
    actor TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}',
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE state_history IS 'Audit log of all state transitions for tickets';
COMMENT ON COLUMN state_history.trigger IS 'What triggered this transition (e.g., api_call, cron, manual)';
COMMENT ON COLUMN state_history.actor IS 'Who/what performed the transition (e.g., user_id, system, agent)';

-- migrate:down
DROP TABLE state_history;
