-- OrbitDesk Milestone 7: Plans, Subscriptions, Idempotent Billing Events & Usage Ledger

CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  limits_json JSONB NOT NULL,
  features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO plans (code, name, limits_json, features_json, active)
VALUES
  (
    'free',
    'Free Starter',
    '{"aiRequestsPerMonth": 25, "maxSeats": 3, "maxStorageBytes": 52428800}'::jsonb,
    '["jira_integration", "grounded_qa", "approval_workflows"]'::jsonb,
    TRUE
  ),
  (
    'pro',
    'OrbitDesk Pro',
    '{"aiRequestsPerMonth": 5000, "maxSeats": 50, "maxStorageBytes": 10737418240}'::jsonb,
    '["jira_integration", "slack_integration", "google_drive_integration", "durable_workflows", "eval_observability"]'::jsonb,
    TRUE
  )
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'stripe_test',
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  status TEXT NOT NULL CHECK (
    status IN ('trialing', 'active', 'past_due', 'canceled', 'incomplete')
  ),
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_event_id)
);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  usage_type TEXT NOT NULL CHECK (
    usage_type IN (
      'ai_request',
      'tokens_input',
      'tokens_output',
      'storage_bytes',
      'active_seat',
      'workflow_run'
    )
  ),
  quantity BIGINT NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  request_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_org_type_time
  ON usage_ledger(organization_id, usage_type, occurred_at DESC);
