# OrbitDesk Implementation Status

Update this file as work is completed. Do not mark a milestone complete until its exit criteria pass.

| Milestone | Status | Evidence / notes |
|---|---|---|
| 0. Foundation | Completed | npm workspaces monorepo, `docker-compose.yml` (`pgvector`, `redis`, `rustfs`) healthy, `0001_init_extensions.sql` applied, live API & Worker `/health` and `/ready` returned `200`. |
| 1. Identity and tenancy | Completed | `@orbitdesk/auth`, `0002_identity_tenancy_audit.sql` applied, auth/org/invitation/audit routes, real PostgreSQL integration test passed. |
| 2. Jira integration & retrieval | Completed | Aligned `00_`–`05_` and `08_` specs; created `@orbitdesk/integrations` (SSRF protection, chunking, 256-dim embeddings, Jira REST/PKCE client, permission-filtered `pgvector` retrieval); applied `0003_integrations_and_knowledge.sql`; passed `jira.integration.test.ts` + `npm run check` (35/35 tests). |
| 3. Grounded AI analysis | In progress | |
| 4. MCP tools & human approval | Not started | |
| 5. Durable workflows | Not started | |
| 6. Slack & Google Drive | Not started | |
| 7. Plans, usage, billing | Not started | |
| 8. Hardening, evals & UI | Not started | |

## Decisions log

- **2026-12-17 — Package manager (`npm workspaces`)**: Selected native npm workspaces (`Node v24.18.0`, `npm 11.16.0`).
- **2026-12-17 — Milestone 0 Core Stack & Object Storage**: TypeScript 5.8 (`NodeNext` ESM), Zod, Pino, `pg`, Express 4, `ioredis` + BullMQ, React 19 + Vite 6 + Vitest 3, and `rustfs/rustfs:latest`.
- **2026-12-17 — Milestone 1 Auth & Encryption**: Node `crypto.scrypt`, opaque SHA-256 session/invitation tokens, AES-256-GCM encryption, server-side RBAC.
- **2026-12-17 — Milestone 2 Alignment & Jira Integration**: Appended integration-first alignment sections to `00_`–`05_` and `08_`; enforced SSRF checks (`assertSafeExternalUrl`) and server-side ACL principal filtering (`visibility = 'org' OR allowed_principals && $2::text[]`) before `pgvector` ranking.

## Known limitations

- **Git remote**: Local Git repository commits are on `main`; remote push requires configuring `origin` URL / credentials.
