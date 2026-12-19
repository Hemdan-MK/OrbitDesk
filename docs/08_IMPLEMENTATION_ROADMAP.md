# OrbitDesk — Implementation Roadmap

Execute one milestone at a time. Do not proceed if the previous milestone's acceptance criteria fail.

## Milestone 0 — Repository and engineering foundation
- initialize TypeScript workspace and scripts
- configure formatting, linting, typecheck, tests
- add Docker Compose for PostgreSQL/pgvector and Redis
- add configuration validation and structured logging
- create CI workflow
- document local setup

Exit criteria: a clean clone can start dependencies, run checks, and boot a health endpoint.

## Milestone 1 — Identity and tenancy
- users, organizations, memberships, invitations
- authentication and session strategy
- active organization context
- RBAC policy module
- audit events

Exit criteria: tenant isolation and role tests pass.

## Milestone 2 — Workspace
- projects and tasks
- pagination, filtering, validation
- audit events and concurrency strategy
- React screens and error/loading states

Exit criteria: user can create and manage tenant-scoped projects and tasks.

## Milestone 3 — Knowledge ingestion
- private file upload
- document records and lifecycle
- worker queue
- text extraction and chunking
- embeddings and vector persistence
- deletion/reprocessing

Exit criteria: supported sample files ingest reliably and tenant-filtered retrieval works.

## Milestone 4 — RAG assistant
- provider adapter
- retrieval service
- citation contract
- conversation persistence
- streaming response if justified
- no-evidence behavior

Exit criteria: benchmark questions return grounded answers with correct citations and abstain when evidence is missing.

## Milestone 5 — Permission-aware tools
- tool registry
- list/read tools
- write tools with confirmation
- authorization and idempotency
- tool audit trail

Exit criteria: forbidden actions are blocked even when explicitly requested by the model.

## Milestone 6 — Plans, usage, billing
- plan configuration
- usage ledger and quotas
- checkout flow
- signed webhooks and deduplication
- subscription state machine

Exit criteria: provider test events and replay tests behave correctly.

## Milestone 7 — Production hardening
- AI evaluation suite
- security tests
- tracing, metrics, cost dashboard
- rate limiting and retries
- backup and deployment documentation

Exit criteria: staging smoke tests and documented operational runbooks pass.

## Milestone 8 — Portfolio presentation
- architecture diagram
- demo organization and seeded data
- short demo video/GIF
- README with setup and screenshots
- measured evaluation and performance results
- Medium technical case study

Exit criteria: a reviewer can understand the problem, run the project, and inspect the engineering evidence.


## Product & Architecture Alignment (2026-12-17)

Aligned execution sequence from Milestone 2 onward:
- Milestone 2: Jira OAuth2/API integration, encrypted credentials, and permission-aware retrieval.
- Milestone 3: Evidence-backed AI analysis, grounded summaries, citations, and no-evidence abstention.
- Milestone 4: Allowlisted MCP tool registry, human approval gate, and idempotent external execution.
- Milestone 5: Durable BullMQ multi-step workflows and checkpoint failure recovery.
- Milestone 6: Progressive Slack & Google Drive integrations with private object storage (S3/RustFS) and cross-platform search.
- Milestone 7: Plans, usage ledger quotas, and idempotent signed billing webhooks.
- Milestone 8: AI evaluation suite, full multi-view React workspace, demo seed, and operational runbooks.
