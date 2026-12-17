# OrbitDesk Implementation Status

Update this file as work is completed. Do not mark a milestone complete until its exit criteria pass.

| Milestone | Status | Evidence / notes |
|---|---|---|
| 0. Foundation | Completed | npm workspaces monorepo, `docker-compose.yml` (`pgvector`, `redis`, `rustfs`) healthy, `0001_init_extensions.sql` applied, live API & Worker `/health` and `/ready` returned `200`. |
| 1. Identity and tenancy | Completed | `@orbitdesk/auth`, `0002_identity_tenancy_audit.sql` applied, auth/org/invitation/audit routes, real PostgreSQL integration test passed. |
| 2. Jira integration & retrieval | Completed | Aligned `00_`–`05_` and `08_` specs; `@orbitdesk/integrations`; `0003_integrations_and_knowledge.sql` applied; `jira.integration.test.ts` passed. |
| 3. Grounded AI analysis | Completed | `@orbitdesk/ai` (LLM adapters, untrusted framing, citation verifier, abstention); `0004_assistant_conversations.sql` applied; `assistant.integration.test.ts` passed. |
| 4. MCP tools & human approval | Completed | Allowlisted `ToolRegistry`, Jira read/write tools, `McpServerDispatcher` (JSON-RPC 2.0), `0005_tool_executions_and_workflows.sql` applied, `/api/v1/tool-executions*` + `/api/v1/mcp` routes, `tools.integration.test.ts` + `npm run check` passed (43/43 tests). |
| 5. Durable workflows | In progress | |
| 6. Slack & Google Drive | Not started | |
| 7. Plans, usage, billing | Not started | |
| 8. Hardening, evals & UI | Not started | |

## Decisions log

- **2026-12-17 — Package manager (`npm workspaces`)**: Selected native npm workspaces (`Node v24.18.0`, `npm 11.16.0`).
- **2026-12-17 — Milestone 0 Core Stack & Object Storage**: TypeScript 5.8 (`NodeNext` ESM), Zod, Pino, `pg`, Express 4, `ioredis` + BullMQ, React 19 + Vite 6 + Vitest 3, and `rustfs/rustfs:latest`.
- **2026-12-17 — Milestone 1 Auth & Encryption**: Node `crypto.scrypt`, opaque SHA-256 session/invitation tokens, AES-256-GCM encryption, server-side RBAC.
- **2026-12-17 — Milestone 2 Alignment & Jira Integration**: Appended integration-first alignment sections to `00_`–`05_` and `08_`; enforced SSRF checks and server-side ACL principal filtering before `pgvector` ranking.
- **2026-12-17 — Milestone 3 Grounded AI & Safety**: Framed retrieved passages in `<untrusted_source>` tags, enforced post-generation citation verification, and enforced deterministic abstention when evidence scores below `0.15`.
- **2026-12-17 — Milestone 4 MCP & Human Approval Gate**: All write tools require `pending_approval` persistence and explicit `workflow:approve` confirmation under `FOR UPDATE` row locking with `idempotency_key` replay protection; direct `/api/v1/mcp` write execution is blocked (`-32003`).

## Known limitations

- **Git remote**: Local Git repository commits are on `main`; remote push requires configuring `origin` URL / credentials.
