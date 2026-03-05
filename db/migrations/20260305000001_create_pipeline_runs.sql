-- migrate:up
CREATE TABLE pipeline_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID REFERENCES tickets (id),
  state TEXT NOT NULL,
  current_step TEXT,
  worker_id TEXT,
  branch TEXT,
  cycle_count INT DEFAULT 0,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  metadata JSONB DEFAULT '{}'
);

-- migrate:down
DROP TABLE IF EXISTS pipeline_runs;
