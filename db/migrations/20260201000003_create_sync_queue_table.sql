-- migrate:up
CREATE TABLE sync_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    
    action TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN (
        'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD'
    )),
    
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3,
    next_retry_at TIMESTAMPTZ,
    
    error_message TEXT,
    processed_by TEXT,
    
    idempotency_key TEXT UNIQUE,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE sync_queue IS 'Queue for sync operations with retry support';
COMMENT ON COLUMN sync_queue.status IS 'DEAD means max retries exceeded';
COMMENT ON COLUMN sync_queue.processed_by IS 'Worker ID that claimed this item';
COMMENT ON COLUMN sync_queue.idempotency_key IS 'Prevents duplicate queue entries for same operation';

-- migrate:down
DROP TABLE sync_queue;
