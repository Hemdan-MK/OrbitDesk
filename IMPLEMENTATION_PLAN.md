# OrbitDesk — Implementation Plan & Repository Audit

## 1. Repository Audit Summary

**Inspected on**: 2026-12-17  
**Repository state**: Documentation-only baseline.

### What Already Exists

- Product, architecture, data model, API/AI contract, security, testing, environment, and roadmap specifications (`00_PROJECT_BRIEF.md` through `08_IMPLEMENTATION_ROADMAP.md`).
- Agent instructions (`AGENTS.md`, `CLAUDE.md`) and `docs/IMPLEMENTATION_STATUS.md` (all milestones marked `Not started`).

### What Is Partially Implemented

- Nothing in application code, infrastructure, or CI is partially implemented.

### What Is Missing

- Workspace monorepo configuration (`package.json`, `tsconfig.base.json`, lint/format config, `.gitignore`, `.env.example`).
- Local infrastructure definition (`docker-compose.yml` for PostgreSQL/pgvector, Redis, and MinIO).
- CI workflow (`.github/workflows/ci.yml`).
- Shared TypeScript packages (`contracts`, `config`, `observability`, `database`).
- Backend HTTP API (`apps/api`), background worker (`apps/worker`), and React web frontend (`apps/web`).
- Database migrations (`0001_init_extensions.sql` and subsequent domain tables).
- Authentication, tenant context, RBAC, Jira/Slack/Drive integrations, MCP tool execution, durable workflows, billing, and evaluation suite.
- Git repository initialization (`.git` directory is absent).

---

## 2. Architectural & Product Positioning Conflicts (Preserved for Decision)

Per `AGENTS.md` and project instructions, existing `00_`–`08_` specifications were **not** silently rewritten. The following conflicts must be resolved before Milestone 2:

1. **Product Positioning & MVP Scope Conflict**:
   - _Existing docs_: `00_PROJECT_BRIEF.md`–`04_API_AND_AI_CONTRACTS.md` and `08_IMPLEMENTATION_ROADMAP.md` describe an internal projects/tasks workspace plus uploaded-document RAG and explicitly defer marketplace integrations (`00_PROJECT_BRIEF.md`).
   - _Updated product identity_: OrbitDesk is an **integration-first AI business workflow intelligence platform** ("Ask once. Understand everything. Execute approved actions across your business tools"), starting with **Jira** (then Slack and Google Drive), MCP-based integrations, durable multi-step workflow execution/recovery, and human approval before external writes.
   - _Recommended resolution_: Complete **Milestone 0** (Foundation) and **Milestone 1** (Identity, Multi-Tenancy, RBAC, Audit) first since they are 100% shared. Before Milestone 2, update `00_`–`05_` and `08_` (with explicit user approval) to replace the internal Jira-clone workspace with Jira integration, cross-platform retrieval, durable workflows, and MCP-backed action execution.

2. **Missing Security & Data Model Requirements for External Integrations**:
   - `03_DATA_MODEL.md`, `04_API_AND_AI_CONTRACTS.md`, and `05_SECURITY_AND_AI_RELIABILITY.md` do not yet specify:
     - OAuth2 3LO integration connections and envelope-encrypted credential storage at rest.
     - OAuth state/PKCE CSRF protection and SSRF controls for external API calls.
     - Permission-mirroring ACLs (e.g. Jira project/issue visibility per user).
     - MCP server allowlisting, tool authorization policies, and external action approval records.
     - Durable workflow runs, steps, and checkpoints for failure recovery.
   - _Recommended resolution_: Add these tables, contracts, and security controls to `03_`, `04_`, and `05_` alongside the Milestone 2 alignment update.

3. **Documentation Path Mismatch**:
   - `AGENTS.md`, `CLAUDE.md`, and `02_ARCHITECTURE.md` reference `docs/`, while `00_`–`08_` currently reside in the repository root and only `docs/IMPLEMENTATION_STATUS.md` resides in `docs/`.
   - _Recommended resolution_: Leave root docs in place until explicit user approval to relocate or symlink.

4. **Workspace Package Manager Selection**:
   - `02_ARCHITECTURE.md` suggests `pnpm-workspace.yaml`. On this host, `pnpm` is not installed (`node v24.18.0`, `npm 11.16.0` are installed).
   - _Resolution_: Use native **npm workspaces** (`"workspaces": ["apps/*", "packages/*"]`) to avoid unnecessary global tooling side effects while maintaining strict workspace isolation.

5. **Git Initialization**:
   - The workspace is not yet a Git repository. `.gitignore` is created now, and Git initialization is left to the user.

---

## 3. Ordered Implementation Roadmap & Acceptance Criteria

### Milestone 0 — Repository & Engineering Foundation (Current Milestone)

- **Scope**: npm workspaces monorepo (`apps/api`, `apps/worker`, `apps/web`, `packages/contracts`, `packages/config`, `packages/observability`, `packages/database`), strict TypeScript config, ESLint 9 + Prettier, `.env.example`, `docker-compose.yml` (`pgvector`, `redis`, `minio`), initial extension migration (`0001_init_extensions.sql`), structured Pino logger with request/trace context & secret redaction, API & Worker `/health` and `/ready` endpoints, React shell showing live system status, GitHub Actions CI workflow, and unit/integration tests.
- **Acceptance Criteria**:
  - `npm run format:check`, `npm run lint`, `npm run build`, `npm run typecheck`, `npm test` all pass.
  - `docker compose config` validates cleanly; clean clone with Docker running can start dependencies, run migrations, and boot `/health` and `/ready`.

### Milestone 1 — Identity, Multi-Tenancy, RBAC & Audit (Next Safe Milestone)

- **Scope**: Database migrations for `users`, `organizations`, `memberships`, `invitations`, `audit_events`, and session tokens; auth routes (`register`, `login`, `logout`, `me`, `organizations`, `invitations`); Argon2/scrypt password hashing; signed HTTP-only sessions/tokens; server-side active tenant context resolver; RBAC policy engine (`owner`, `admin`, `manager`, `member`); append-only audit service; minimal auth & org switcher UI.
- **Acceptance Criteria**:
  - Cross-tenant access tests prove Org A cannot read/mutate Org B resources by altering IDs or headers.
  - Role enforcement tests prove `member` cannot perform `admin`/`owner` mutations.
  - All sensitive mutations write `audit_events` with `organization_id`, `actor_user_id`, and `request_id`.

### Milestone 2 Alignment Checkpoint (Documentation Sync)

- Update `00_`–`05_` and `08_` (with user approval) to codify Jira-first integration, OAuth security, permission-aware retrieval, MCP tool contracts, and durable workflow schemas before building Milestone 2.

### Milestone 2 — Jira Integration & Permission-Aware Retrieval (Vertical Slice Part 1)

- **Scope**: OAuth2 3LO flow for Jira Cloud with PKCE/state CSRF protection, envelope-encrypted token storage, SSRF-safe Jira REST adapter, synced/on-demand Jira issue retrieval scoped to tenant + user permissions, and connection management UI.
- **Acceptance Criteria**:
  - User can connect a Jira Cloud site via OAuth, view connection status, and retrieve unresolved high-priority issues respecting tenant and Jira permission boundaries.

### Milestone 3 — Evidence-Backed Analysis & Grounded Summary (Vertical Slice Part 2)

- **Scope**: LLM provider adapter (`packages/ai`), structured output schemas, prompt-injection-resistant context framing (retrieved Jira issues/comments marked untrusted), recurring-problem clustering/analysis, citation verification, no-evidence abstention, and conversation persistence.
- **Acceptance Criteria**:
  - Analysis produces an evidence-backed summary with verified Jira issue key citations; abstains when no relevant issues exist; resists prompt injection embedded in issue descriptions/comments.

### Milestone 4 — Human-Approved Actions & MCP Tool Execution (Vertical Slice Part 3)

- **Scope**: Allowlisted tool registry + Jira MCP/adapter tools (`create_jira_issue`, `add_jira_comment`, `update_jira_issue`), strict Zod validation of model tool arguments, explicit pending-approval state (`tool_executions`), `confirm`/`reject` endpoints + UI approval cards, idempotency keys, and full audit trail.
- **Acceptance Criteria**:
  - Proposed follow-up Jira tasks cannot execute until an authorized user explicitly confirms them; replayed confirmations are idempotent; denied/forbidden tool calls are blocked server-side and audited.

### Milestone 5 — Durable Workflows & Failure Recovery

- **Scope**: Persistent workflow runs/steps/checkpoints in PostgreSQL + BullMQ workers, bounded retries with backoff, safe resume/retry from failed steps, and workflow status UI.
- **Acceptance Criteria**:
  - Simulated transient Jira or LLM failures pause/retry cleanly without duplicating previously completed side effects.

### Milestone 6 — Progressive Integrations (Slack & Google Drive)

- **Scope**: Slack OAuth + channel/thread context retrieval with channel ACL filtering; Google Drive OAuth + permission-aware document ingestion (`pgvector` chunks with source ACLs); cross-platform synthesis.
- **Acceptance Criteria**:
  - Cross-platform queries cite Jira, Slack, and Drive sources while enforcing per-user source visibility.

### Milestone 7 — Plans, Usage Quotas & Billing

- **Scope**: Plan definitions, server-side usage ledger (tokens, AI requests, storage, seats), pre-execution quota enforcement, payment provider checkout, raw-body webhook signature verification, and deduplicated `billing_events` + subscription state machine.
- **Acceptance Criteria**:
  - Replayed webhooks produce a single state transition; over-quota AI requests are blocked server-side.

### Milestone 8 — Production Hardening, AI Evaluation Suite & Portfolio Readiness

- **Scope**: Versioned AI evaluation suite (groundedness, citations, abstention, cross-tenant & prompt-injection resistance, unauthorized tool block rate), OpenTelemetry tracing & cost observability, rate limiting hardening, backup/restore runbooks, and portfolio documentation.
- **Acceptance Criteria**:
  - Evaluation suite, security test suite, and staging smoke checks pass with measured, non-fabricated metrics.
