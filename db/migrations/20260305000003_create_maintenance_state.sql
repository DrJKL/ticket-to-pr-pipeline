-- migrate:up
CREATE TABLE maintenance_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_run_id UUID REFERENCES pipeline_runs (id),
  pr_url TEXT NOT NULL,
  cycle_count INT DEFAULT 0,
  last_check_at TIMESTAMPTZ,
  issues_found JSONB DEFAULT '[]',
  status TEXT DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- migrate:down
DROP TABLE IF EXISTS maintenance_state;
