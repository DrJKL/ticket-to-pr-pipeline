-- migrate:up
CREATE TABLE sync_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    queue_item_id UUID REFERENCES sync_queue(id) ON DELETE SET NULL,
    
    action TEXT NOT NULL,
    source TEXT NOT NULL,
    
    request_payload JSONB,
    response_payload JSONB,
    
    result TEXT NOT NULL CHECK (result IN ('SUCCESS', 'FAILURE', 'PARTIAL')),
    error_details TEXT,
    duration_ms INTEGER,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE sync_log IS 'Detailed log of all sync operations for debugging';
COMMENT ON COLUMN sync_log.source IS 'Which system initiated the sync (e.g., notion, github, worker)';
COMMENT ON COLUMN sync_log.duration_ms IS 'How long the operation took in milliseconds';

-- migrate:down
DROP TABLE sync_log;
