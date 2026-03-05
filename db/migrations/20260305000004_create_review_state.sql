-- migrate:up
CREATE TABLE review_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_url TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  settle_started_at TIMESTAMPTZ,
  last_commit_at TIMESTAMPTZ,
  review_round INT DEFAULT 0,
  findings JSONB DEFAULT '[]',
  slack_thread_ts TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- migrate:down
DROP TABLE IF EXISTS review_state;
