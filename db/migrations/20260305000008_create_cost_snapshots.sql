CREATE TABLE IF NOT EXISTS cost_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source VARCHAR(20) NOT NULL CHECK (source IN ('gcp', 'amp', 'dispatch')),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  amount_usd NUMERIC(10, 4) NOT NULL DEFAULT 0,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cost_snapshots_source_period ON cost_snapshots (source, period_start DESC);
CREATE INDEX idx_cost_snapshots_created_at ON cost_snapshots (created_at DESC);

CREATE TABLE IF NOT EXISTS orchestrator_control (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by VARCHAR(100) DEFAULT 'system'
);

-- Seed default control state
INSERT INTO orchestrator_control (key, value) VALUES
  ('pause_state', '{"all": false, "reviews": false, "tickets": false}'),
  ('cost_thresholds', '{"daily_absolute_usd": 50, "daily_multiplier": 2.0, "alert_cooldown_hours": 4}')
ON CONFLICT (key) DO NOTHING;
