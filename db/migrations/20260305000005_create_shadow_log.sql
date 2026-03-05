-- migrate:up
CREATE TABLE shadow_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  target TEXT,
  parameters JSONB DEFAULT '{}',
  decision_context JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- migrate:down
DROP TABLE IF EXISTS shadow_log;
