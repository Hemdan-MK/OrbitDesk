-- OrbitDesk Milestone 2: Integrations, Encrypted Credentials, OAuth States, External Items & Vector Knowledge Chunks

CREATE TABLE IF NOT EXISTS integration_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'slack', 'google_drive')),
  external_account_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disconnected', 'error')),
  encrypted_credentials TEXT NOT NULL,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider, external_account_id)
);

CREATE INDEX IF NOT EXISTS idx_integration_connections_org_provider
  ON integration_connections(organization_id, provider);

CREATE TABLE IF NOT EXISTS oauth_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'slack', 'google_drive')),
  state_hash TEXT NOT NULL UNIQUE,
  code_verifier_encrypted TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS external_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'slack', 'google_drive')),
  item_type TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT,
  priority TEXT,
  url TEXT,
  storage_key TEXT,
  visibility TEXT NOT NULL DEFAULT 'org' CHECK (visibility IN ('org', 'restricted')),
  allowed_principals TEXT[] NOT NULL DEFAULT '{}',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_updated_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider, external_id)
);

CREATE INDEX IF NOT EXISTS idx_external_items_org_provider
  ON external_items(organization_id, provider, priority, status);

CREATE INDEX IF NOT EXISTS idx_external_items_principals
  ON external_items USING GIN (allowed_principals);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  external_item_id UUID NOT NULL REFERENCES external_items(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'slack', 'google_drive')),
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  section_title TEXT,
  visibility TEXT NOT NULL DEFAULT 'org' CHECK (visibility IN ('org', 'restricted')),
  allowed_principals TEXT[] NOT NULL DEFAULT '{}',
  embedding vector(256) NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (external_item_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_org_provider
  ON knowledge_chunks(organization_id, provider);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_principals
  ON knowledge_chunks USING GIN (allowed_principals);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_hnsw
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);
