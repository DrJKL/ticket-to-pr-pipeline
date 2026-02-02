-- migrate:up
CREATE TABLE tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notion_page_id TEXT UNIQUE NOT NULL,
    
    github_pr_url TEXT,
    github_pr_number INTEGER,
    github_repo TEXT,
    
    state TEXT NOT NULL DEFAULT 'INTAKE' CHECK (state IN (
        'INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION',
        'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED'
    )),
    previous_state TEXT CHECK (previous_state IS NULL OR previous_state IN (
        'INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION',
        'PR_CREATED', 'DONE', 'BLOCKED', 'ABANDONED', 'FAILED'
    )),
    state_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    notion_status TEXT,
    notion_synced_at TIMESTAMPTZ,
    notion_sync_error TEXT,
    
    title TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'notion',
    agent_vm_id TEXT,
    
    metadata JSONB NOT NULL DEFAULT '{}',
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE tickets IS 'Main tickets table tracking work items through the pipeline';
COMMENT ON COLUMN tickets.state IS 'Current state in the pipeline state machine';
COMMENT ON COLUMN tickets.metadata IS 'Flexible JSONB storage for additional ticket data';

-- migrate:down
DROP TABLE tickets;
