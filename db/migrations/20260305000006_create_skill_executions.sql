-- migrate:up
CREATE TABLE skill_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_run_id UUID REFERENCES pipeline_runs (id),
  skill_name TEXT NOT NULL,
  worker_id TEXT,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  duration_ms INT,
  success BOOLEAN,
  error_type TEXT,
  retry_count INT DEFAULT 0,
  escalated BOOLEAN DEFAULT FALSE,
  metadata JSONB DEFAULT '{}'
);

-- migrate:down
DROP TABLE IF EXISTS skill_executions;
