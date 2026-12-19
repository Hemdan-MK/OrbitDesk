# OrbitDesk — Initial Data Model

This is a logical starting model. Finalize field types, constraints, indexes, and migration syntax during implementation.

## Identity and tenancy

### users
- id (UUID, PK)
- email (unique, normalized)
- password_hash or external identity mapping
- display_name
- created_at, updated_at

### organizations
- id (UUID, PK)
- name
- slug (unique)
- created_at, updated_at

### memberships
- id (UUID, PK)
- organization_id (FK)
- user_id (FK)
- role (`owner`, `admin`, `manager`, `member`)
- status (`invited`, `active`, `suspended`)
- unique organization_id + user_id

### invitations
- id, organization_id, email, role
- token_hash, expires_at, accepted_at, revoked_at
- created_by, created_at

## Workspace

### projects
- id, organization_id, name, description, status
- created_by, created_at, updated_at

### tasks
- id, organization_id, project_id, title, description
- status, priority, assignee_user_id, due_at
- created_by, created_at, updated_at, version

Use a version column or another concurrency strategy for conflict-aware updates.

## Knowledge

### documents
- id, organization_id, uploaded_by
- filename, mime_type, size_bytes, storage_key
- status, checksum, error_code
- visibility/access policy
- created_at, updated_at, deleted_at

### document_chunks
- id, organization_id, document_id
- chunk_index, content, page_number, section_title
- embedding (pgvector)
- metadata JSONB, created_at

Add indexes for tenant/document filters and vector search. Ensure retrieval always applies authorization filters before returning content.

## Assistant

### conversations
- id, organization_id, user_id, title, created_at, updated_at

### messages
- id, organization_id, conversation_id
- role, content, status, model
- token_input, token_output, created_at

### tool_executions
- id, organization_id, conversation_id, message_id
- tool_name, input_json, output_summary
- status, confirmation_status, idempotency_key
- started_at, completed_at

Avoid storing secrets or unnecessary sensitive payloads in tool inputs/outputs.

## Billing and usage

### plans
- id, code, name, limits_json, features_json, active

### subscriptions
- id, organization_id, plan_id, provider
- provider_customer_id, provider_subscription_id
- status, current_period_start, current_period_end
- cancel_at_period_end, created_at, updated_at

### billing_events
- id, provider, provider_event_id (unique per provider)
- event_type, payload_reference, status, processed_at

### usage_ledger
- id, organization_id, user_id, usage_type
- quantity, unit, provider, model
- request_id, occurred_at, metadata_json

## Audit

### audit_events
- id, organization_id, actor_user_id
- action, resource_type, resource_id
- request_id, metadata_json, created_at

Treat audit records as append-only for normal application roles.


## Product & Architecture Alignment (2026-12-17)

Additional tenant-scoped tables for integration-first workflows:
- `integration_connections`: `(id, organization_id, provider, external_account_id, base_url, status, encrypted_credentials, scopes_json, created_by, last_synced_at)`
- `oauth_states`: `(id, organization_id, user_id, provider, state_hash, code_verifier_encrypted, redirect_uri, expires_at, consumed_at)`
- `external_items`: `(id, organization_id, connection_id, provider, item_type, external_id, title, content, status, priority, url, visibility, allowed_principals, metadata_json)`
- `knowledge_chunks`: `(id, organization_id, external_item_id, provider, chunk_index, content, source_ref, section_title, visibility, allowed_principals, embedding vector(256))`
- `workflow_runs` & `workflow_steps`: durable step checkpoints (`pending`, `running`, `completed`, `failed`, `awaiting_approval`).
