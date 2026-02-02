-- migrate:up
CREATE TABLE sync_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    
    action TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    
    idempotency_key TEXT UNIQUE NOT NULL,
    
    published BOOLEAN NOT NULL DEFAULT FALSE,
    published_at TIMESTAMPTZ,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE sync_outbox IS 'Transactional outbox for reliable event publishing';
COMMENT ON COLUMN sync_outbox.published IS 'Whether this event has been published to external systems';

-- migrate:down
DROP TABLE sync_outbox;
