-- OrbitDesk Parity Upgrade: GitHub Provider, Approval Expiration, Granular Workflow Stages, Cancellation & Latency/Cost Metrics

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname, conrelid::regclass AS tbl
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid IN (
        'integration_connections'::regclass,
        'oauth_states'::regclass,
        'external_items'::regclass,
        'knowledge_chunks'::regclass
      )
      AND pg_get_constraintdef(oid) LIKE '%provider%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE integration_connections
  ADD CONSTRAINT chk_integration_connections_provider
  CHECK (provider IN ('jira', 'slack', 'google_drive', 'github'));

ALTER TABLE oauth_states
  ADD CONSTRAINT chk_oauth_states_provider
  CHECK (provider IN ('jira', 'slack', 'google_drive', 'github'));

ALTER TABLE external_items
  ADD CONSTRAINT chk_external_items_provider
  CHECK (provider IN ('jira', 'slack', 'google_drive', 'github'));

ALTER TABLE knowledge_chunks
  ADD CONSTRAINT chk_knowledge_chunks_provider
  CHECK (provider IN ('jira', 'slack', 'google_drive', 'github'));

ALTER TABLE integration_connections
  ADD COLUMN IF NOT EXISTS sync_cursor TEXT;

ALTER TABLE tool_executions
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours');

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid = 'workflow_runs'::regclass
      AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE workflow_runs DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE workflow_runs
  ADD CONSTRAINT chk_workflow_runs_status
  CHECK (
    status IN (
      'queued',
      'planning',
      'retrieving_context',
      'analyzing',
      'generating_report',
      'preparing_actions',
      'running',
      'awaiting_approval',
      'executing',
      'completed',
      'failed',
      'cancelled'
    )
  );

ALTER TABLE workflow_runs
  ADD COLUMN IF NOT EXISTS latency_ms INTEGER,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS latency_ms INTEGER,
  ADD COLUMN IF NOT EXISTS estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0;
