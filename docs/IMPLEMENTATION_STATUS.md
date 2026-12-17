# OrbitDesk Implementation Status

Update this file as work is completed. Do not mark a milestone complete until its exit criteria pass.

| Milestone | Status | Evidence / notes |
|---|---|---|
| 0. Foundation | Completed | npm workspaces monorepo, `docker-compose.yml` (`pgvector`, `redis`, `rustfs`) healthy, `0001_init_extensions.sql` applied, live API & Worker `/health` and `/ready` returned `200`. |
| 1. Identity and tenancy | Completed | `@orbitdesk/auth`, `0002_identity_tenancy_audit.sql` applied, auth/org/invitation/audit routes, real PostgreSQL integration test passed. |
| 2. Jira integration & retrieval | Completed | Aligned `00_`–`05_` and `08_` specs; `@orbitdesk/integrations`; `0003_integrations_and_knowledge.sql` applied; `jira.integration.test.ts` passed. |
| 3. Grounded AI analysis | Completed | `@orbitdesk/ai` (LLM adapters, untrusted framing, citation verifier, abstention); `0004_assistant_conversations.sql` applied; `assistant.integration.test.ts` passed. |
| 4. MCP tools & human approval | Completed | Allowlisted `ToolRegistry`, Jira read/write tools, `McpServerDispatcher` (JSON-RPC 2.0), `0005_tool_executions_and_workflows.sql` applied, `tools.integration.test.ts` passed. |
| 5. Durable workflows | Completed | `executeJiraTriageWorkflow` with per-step PostgreSQL checkpoints (`workflow_runs`, `workflow_steps`), BullMQ queue + `@orbitdesk/worker` processor, `workflows.integration.test.ts` passed. |
| 6. Slack & Google Drive | Completed | `S3ObjectStorageClient` (`@aws-sdk/client-s3` against live RustFS), SSRF-safe `SlackClient` & `GoogleDriveClient` with channel/file ACL mirroring, `cross-platform.integration.test.ts` passed. |
| 7. Plans, usage, billing | Completed | `0006_billing_and_usage.sql` applied (`plans`, `subscriptions`, `billing_events`, `usage_ledger`), explicit subscription state machine, server-side `assertWithinAiQuota`, raw-body HMAC-SHA256 webhook verification & deduplication (`billing.integration.test.ts`). |
| 8. Hardening, evals & UI | Completed | Versioned AI evaluation suite (`npm run eval`: 8/8 cases passed, 1.00 pass rate), multi-view React workspace (`apps/web`), idempotent demo seed (`npm run seed:demo`), `docs/OPERATIONS_RUNBOOK.md`, updated `README.md`, and `npm run check` passed (49/49 tests across 10 workspaces). |

## Decisions log

- **2026-12-17 — Package manager (`npm workspaces`)**: Selected native npm workspaces (`Node v24.18.0`, `npm 11.16.0`).
- **2026-12-17 — Milestone 0 Core Stack & Object Storage**: TypeScript 5.8 (`NodeNext` ESM), Zod, Pino, `pg`, Express 4, `ioredis` + BullMQ, React 19 + Vite 6 + Vitest 3, and `rustfs/rustfs:latest`.
- **2026-12-17 — Milestone 1 Auth & Encryption**: Node `crypto.scrypt`, opaque SHA-256 session/invitation tokens, AES-256-GCM encryption, server-side RBAC.
- **2026-12-17 — Milestone 2 Alignment & Jira Integration**: Appended integration-first alignment sections to `00_`–`05_` and `08_`; enforced SSRF checks and server-side ACL principal filtering before `pgvector` ranking.
- **2026-12-17 — Milestone 3 Grounded AI & Safety**: Framed retrieved passages in `<untrusted_source>` tags, enforced post-generation citation verification, and enforced deterministic abstention when evidence scores below `0.15`.
- **2026-12-17 — Milestone 4 MCP & Human Approval Gate**: All write tools require `pending_approval` persistence and explicit `workflow:approve` confirmation under `FOR UPDATE` row locking with `idempotency_key` replay protection.
- **2026-12-17 — Milestone 5 Durable Workflows**: Implemented checkpointed multi-step execution over BullMQ + Redis so completed steps are skipped on retry/resume.
- **2026-12-17 — Milestone 6 Cross-Platform Retrieval & Storage**: Archived Drive files into private S3-compatible object storage (`forcePathStyle: true`), mirrored channel/file ACLs into `allowed_principals`, and removed objects on connection deletion.
- **2026-12-17 — Milestone 7 Billing & Quotas**: Captured raw JSON request buffer via `express.json({ verify })` for constant-time HMAC-SHA256 webhook verification, enforced `(provider, provider_event_id)` deduplication, and gated AI/workflow routes on server-side `usage_ledger` totals.
- **2026-12-17 — Milestone 8 Evaluations, UI & Runbooks**: Added versioned deterministic evaluation suite (`packages/ai/src/eval/`), multi-view React workspace (`apps/web`), idempotent demo seed (`scripts/seed-demo.ts`), and `docs/OPERATIONS_RUNBOOK.md`.

## Known limitations

- **Git remote push**: All 9 milestone commits (Milestones 0–8) are committed locally on `main`; pushing requires adding a remote repository (`git remote add origin <url>`) and authenticating with your Git host (`gh` CLI / remote URL is not configured in this environment).
- **LLM & OAuth providers in offline/dev mode**: Configured by default to `LLM_PROVIDER=local_deterministic` unless `LLM_API_KEY` and external OAuth credentials (`JIRA_CLIENT_ID`, etc.) are supplied in `.env`.

- **2026-12-17 — Sprint A Backend/AI Spec Parity**: Applied `0007_parity_upgrades.sql`; added `GitHubClient` + `/integrations/github/*`, Jira project discovery & issue details, `/knowledge/status`, dot-namespaced MCP tools across all 4 providers (`jira.*`, `slack.*`, `drive.*`, `github.*`), typed `verifiedFacts`/`inferences`/`recommendations`/`unknowns` evidence separation, `expires_at` approval expiry, workflow cancellation (`POST /workflows/:runId/cancel`), profile/org/team management routes, `/dashboard/overview` metrics & model cost/latency tracking, expanded AI eval suite (`10/10` cases passing), and `parity.integration.test.ts` (`51/51` workspace tests passing).
- **2026-12-17 — Sprint B Enterprise Frontend & Real-Browser Playwright E2E**: Upgraded `apps/web` to Tailwind CSS v4, React Router v7 (13 enterprise screens across Auth, Onboarding, Dashboard, AI Assistant, Connected Apps, Knowledge & Sync, Workflows, Approval Center, Evidence Reports, Organization/Profile/Team Settings, Usage & Billing, and Audit Logs), TanStack Query v5, React Hook Form + Zod; rewrote `apps/web/src/App.test.tsx`; added `playwright.config.ts` and `e2e/orbitdesk.spec.ts` exercising register -> Jira connect -> sync -> workflow triage -> approval confirmation -> Evidence Reports -> Audit Logs in headless Chrome. Verified with `npm run check` (`52/52` tests across 20 files in 10 workspaces), `npm run eval` (`10/10` cases passing), and `npm run test:e2e` (`1/1` Playwright Chrome E2E suite passing in 14.2s).
