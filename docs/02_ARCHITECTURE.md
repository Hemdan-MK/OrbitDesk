# OrbitDesk — Technical Architecture

## 1. Architectural approach

Start as a modular monolith with separate API and worker processes from the same TypeScript codebase. This keeps deployment and local development manageable while maintaining clear module boundaries.

```mermaid
flowchart TB
  Browser[React Web App] --> API[Express API]
  API --> Auth[Identity and Tenant Context]
  API --> Workspace[Workspace Module]
  API --> Knowledge[Knowledge Module]
  API --> Assistant[AI Orchestration]
  API --> Billing[Billing and Usage]
  Workspace --> PG[(PostgreSQL)]
  Knowledge --> PG
  Knowledge --> Storage[Private Object Storage]
  Knowledge --> Queue[Redis / BullMQ]
  Queue --> Worker[Background Worker]
  Worker --> Extract[Text Extraction and Chunking]
  Extract --> Embed[Embedding Provider]
  Embed --> PG
  Assistant --> Retriever[Permission-aware Retriever]
  Assistant --> LLM[LLM Provider Adapter]
  Assistant --> Tools[Application Tool Registry]
  Tools --> Workspace
  Billing --> PG
  API --> Telemetry[Logs, Metrics and Traces]
  Worker --> Telemetry
```

## 2. Suggested repository layout

```text
orbitdesk/
  apps/
    web/                 # React application
    api/                 # Express HTTP API
    worker/              # BullMQ workers
  packages/
    contracts/           # Shared Zod schemas and API types
    config/              # Typed configuration
    database/            # Migrations and database client
    auth/                # Authentication and authorization helpers
    ai/                  # Provider adapters, prompts, retrieval, tools
    observability/       # Logging and tracing setup
  docs/
  infra/
  scripts/
  docker-compose.yml
  package.json
  pnpm-workspace.yaml
  AGENTS.md
  CLAUDE.md
```

Use a workspace monorepo only if it helps share contracts and types cleanly. Do not create unnecessary package boundaries.

## 3. Core modules

- Identity: users, sessions, invitations, memberships.
- Tenant context: resolves organization membership for each request.
- Workspace: projects, tasks, comments if needed.
- Knowledge: uploads, extraction, chunks, embeddings, retrieval.
- Assistant: conversations, messages, model adapter, orchestration.
- Tools: typed registry, authorization, validation, execution, confirmation.
- Billing: plans, subscriptions, provider events, usage ledger.
- Audit: immutable event records for security-relevant actions.
- Observability: logs, metrics, traces, model usage.

## 4. AI request lifecycle

1. Authenticate user.
2. Resolve active organization and membership server-side.
3. Validate request and apply rate/usage limits.
4. Load conversation history within the same tenant and authorized scope.
5. Retrieve relevant context using tenant and permission filters.
6. Call the model through a provider adapter.
7. If the model requests a tool, validate the tool name and input.
8. Derive user and tenant identity from trusted server context.
9. Check permission and confirmation requirements.
10. Execute the tool with timeout and idempotency protection.
11. Return tool result to the model if another reasoning step is permitted.
12. Persist assistant response, citations, tool events, and usage.
13. Emit trace and audit events.

Set a maximum number of model/tool iterations to prevent runaway loops.

## 5. RAG ingestion lifecycle

1. Validate file type, size, and organization quota.
2. Store the original file privately.
3. Create a document record with `queued` state.
4. Enqueue an ingestion job.
5. Extract text in a worker.
6. Normalize text and preserve page/section metadata.
7. Split into chunks with overlap and stable chunk identifiers.
8. Generate embeddings in batches.
9. Store chunks and vectors with organization and document access metadata.
10. Mark document `ready`; on failure, record a safe error and retry policy.

Deletion must invalidate vectors and chunks and remove the stored original according to the retention policy.

## 6. Model provider abstraction

Create an interface for:
- chat completion / response generation
- streaming
- tool calling
- embedding generation
- provider usage metadata

Implement one provider first. Add a second provider only after the abstraction is proven by a real use case. Avoid leaking provider-specific types throughout business modules.

## 7. Database and tenancy

Every tenant-owned table must include `organization_id`, directly or through a clearly enforced parent relationship. Add composite indexes and, where appropriate, composite foreign keys to prevent cross-tenant references.

Consider PostgreSQL Row-Level Security as defense in depth, but do not treat it as a substitute for application authorization. If using connection pooling, verify tenant context is set and reset safely for every transaction.

## 8. Failure handling

- Provider timeout: bounded retry only when safe; otherwise return a recoverable error.
- Rate limit: respect provider retry guidance and queue where appropriate.
- Tool failure: expose a typed, sanitized error to the model; never expose secrets or raw stack traces.
- Ingestion failure: preserve status and retry metadata.
- Queue duplication: make jobs idempotent.
- Billing webhook replay: deduplicate by provider event ID.
- Partial AI workflow: persist state so the user can see failure and retry safely.


## Product & Architecture Alignment (2026-12-17)

- **New modular packages**:
  - `packages/auth`: scrypt password hashing, AES-256-GCM credential encryption, opaque SHA-256 tokens, RBAC policy.
  - `packages/integrations`: SSRF-safe external adapters (Jira, Slack, Google Drive), private object storage client (S3/RustFS), text chunking, embeddings, and permission-aware `pgvector` retrieval.
  - `packages/ai`: LLM provider adapter, untrusted context framing, prompt-injection defense, citation verifier, allowlisted tool registry, MCP JSON-RPC dispatcher, and AI evaluation suite.
