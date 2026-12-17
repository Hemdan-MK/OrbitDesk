# OrbitDesk — Product Requirements

## 1. Product scope

OrbitDesk consists of a React web application, a TypeScript API, background workers, PostgreSQL, Redis, object storage, and an AI orchestration module.

## 2. User roles

### Platform-level roles
- `platform_admin`: operational access across the installation; tightly restricted and audited.
- `support_readonly`: optional support role with explicitly limited access.

### Organization roles
- `owner`: manages organization, members, billing, and all workspace resources.
- `admin`: manages members and workspace configuration, but cannot transfer ownership or access platform administration.
- `manager`: manages projects and tasks within the organization.
- `member`: accesses permitted workspace resources and uses allowed assistant features.

Do not rely only on frontend role checks. Enforce authorization on every API and every AI tool execution.

## 3. Functional requirements

### Identity and organization
- Users can register, sign in, sign out, and recover access.
- A user can belong to multiple organizations.
- Every request that accesses organization data must resolve an active organization membership.
- Organization switching must update the active tenant context.
- Membership invitations must be expiring, single-use, and revocable.

### Workspace
- Organization members can create and view projects according to role.
- Projects contain tasks with title, description, status, priority, assignee, due date, and timestamps.
- Task transitions must follow a documented state model.
- List endpoints support pagination, filtering, and stable sorting.
- Mutations produce audit events.

### Documents and knowledge
- Authorized users can upload supported documents.
- The application stores original files in private object storage.
- Ingestion runs asynchronously and reports states: `queued`, `processing`, `ready`, `failed`.
- The initial supported formats should be explicitly selected (recommended: PDF, TXT, Markdown; add DOCX only after reliable extraction tests).
- Users can delete documents; deletion must also remove or invalidate derived chunks and embeddings.
- Search and AI answers must respect document-level permissions.

### AI assistant
- Users can ask questions about workspace data and uploaded documents.
- Answers grounded in documents include citations to source document and page/section where available.
- The assistant may call only registered tools.
- Tool execution must use the authenticated user's identity and active tenant context from the server—not identity claims supplied by the model.
- Read tools can run automatically when permitted.
- Write tools require explicit confirmation in the UI for MVP.
- Tool inputs are validated with schemas before execution.
- The assistant must state when evidence is insufficient rather than inventing facts.

### Initial tool catalogue
- `search_documents`: retrieve authorized document passages.
- `list_projects`: list projects visible to the user.
- `list_tasks`: list tasks visible to the user with filters.
- `create_task`: create a task after confirmation.
- `update_task_status`: change status after confirmation.
- `generate_project_summary`: produce a summary from authorized records.

Each tool must have a description, Zod input schema, authorization policy, audit event, timeout, and error mapping.

### Plans and usage
Define configurable plans, initially:
- `free`: limited seats, storage, and AI usage.
- `pro`: higher limits and selected premium capabilities.

Meter at minimum:
- model input/output tokens where provider usage is available
- AI requests
- document storage
- active seats

Never trust a client-provided usage value. Usage is recorded server-side. Enforce limits before expensive work and reconcile final usage after provider responses.

### Billing
- Maintain an internal subscription state machine.
- Process provider webhooks idempotently.
- Verify webhook signatures.
- Persist webhook event IDs and processing status.
- Handle payment success, failure, cancellation, renewal, and plan changes.
- Do not assume a browser redirect proves payment succeeded.
- Start with one payment provider and test-mode credentials.

### Administration and observability
- Organization owners can view plan and usage.
- Operators can inspect failed ingestion jobs and AI request failures without exposing unnecessary document content.
- Audit sensitive actions.
- Track request IDs and trace IDs across API, worker, and model calls.

## 4. Non-functional requirements

- Tenant isolation is mandatory at the service and data-access layers.
- Validate all external input.
- Use parameterized database queries or a safe ORM.
- Apply rate limits to authentication, uploads, and AI endpoints.
- Set request, model, and tool timeouts.
- Use bounded retries with backoff only for retryable errors.
- Prevent duplicate task creation from retried tool calls using idempotency keys where appropriate.
- Keep secrets out of source control and logs.
- Provide structured logs and health/readiness endpoints.
- Ensure keyboard accessibility and meaningful loading/error states.

## 5. MVP acceptance criteria

- A user from Organization A cannot read or mutate Organization B's resources by changing IDs or request payloads.
- A member cannot execute admin-only actions by asking the AI to do so.
- A RAG answer includes citations that point to retrieved source material.
- The assistant declines to answer when retrieval evidence is insufficient.
- A write tool cannot execute until the user confirms it.
- Replayed billing webhooks do not duplicate subscription or payment effects.
- Usage limits are enforced server-side.
- Automated tests cover tenant isolation, RBAC, ingestion lifecycle, tool permissions, and webhook idempotency.


## Product & Architecture Alignment (2026-12-17)

- **Integrations**: Support OAuth2 3LO and scoped API token connections starting with Jira Cloud, then Slack and Google Drive.
- **Permission-aware retrieval**: Synced items and knowledge chunks mirror source visibility (`org` vs `restricted` + `allowed_principals`) and are filtered server-side before reaching any model prompt.
- **Durable workflows**: Long-running multi-step workflows (fetch -> analyze -> propose -> approve -> execute) persist run/step checkpoints in PostgreSQL and run asynchronously via BullMQ.
