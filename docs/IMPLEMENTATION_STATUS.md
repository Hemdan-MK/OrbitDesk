# OrbitDesk Implementation Status

Update this file as work is completed. Do not mark a milestone complete until its exit criteria pass.

| Milestone | Status | Evidence / notes |
|---|---|---|
| 0. Foundation | Completed | npm workspaces monorepo, `docker-compose.yml` (`pgvector`, `redis`, `rustfs`) healthy, `0001_init_extensions.sql` applied, live API & Worker `/health` and `/ready` returned `200`. |
| 1. Identity and tenancy | Completed | `@orbitdesk/auth`, `0002_identity_tenancy_audit.sql` applied, auth/org/invitation/audit routes, real PostgreSQL integration test passed. |
| 2. Jira integration & retrieval | Completed | Aligned `00_`–`05_` and `08_` specs; `@orbitdesk/integrations` (SSRF protection, chunking, embeddings, Jira client + PKCE, permission-filtered `pgvector` retrieval); `0003_integrations_and_knowledge.sql` applied; `jira.integration.test.ts` passed. |
| 3. Grounded AI analysis | Completed | `@orbitdesk/ai` (`LlmProvider`, `DeterministicLocalLlmProvider`, `OpenAICompatibleLlmProvider`, untrusted XML framing, prompt-injection detection, deterministic citation verifier, no-evidence abstention); `0004_assistant_conversations.sql` applied; `/api/v1/conversations*` routes + `assistant.integration.test.ts` + `npm run check` passed (40/40 tests). |
| 4. MCP tools & human approval | In progress | |
| 5. Durable workflows | Not started | |
| 6. Slack & Google Drive | Not started | |
| 7. Plans, usage, billing | Not started | |
| 8. Hardening, evals & UI | Not started | |

## Decisions log

- **2026-12-17 — Package manager (`npm workspaces`)**: Selected native npm workspaces (`Node v24.18.0`, `npm 11.16.0`).
- **2026-12-17 — Milestone 0 Core Stack & Object Storage**: TypeScript 5.8 (`NodeNext` ESM), Zod, Pino, `pg`, Express 4, `ioredis` + BullMQ, React 19 + Vite 6 + Vitest 3, and `rustfs/rustfs:latest`.
- **2026-12-17 — Milestone 1 Auth & Encryption**: Node `crypto.scrypt`, opaque SHA-256 session/invitation tokens, AES-256-GCM encryption, server-side RBAC.
- **2026-12-17 — Milestone 2 Alignment & Jira Integration**: Appended integration-first alignment sections to `00_`–`05_` and `08_`; enforced SSRF checks and server-side ACL principal filtering before `pgvector` ranking.
- **2026-12-17 — Milestone 3 Grounded AI & Safety**: Framed retrieved passages in `<untrusted_source>` tags, enforced post-generation citation verification against authorized sources, and enforced deterministic abstention when evidence scores below relevance threshold (`0.15`).

## Known limitations

- **Git remote**: Local Git repository commits are on `main`; remote push requires configuring `origin` URL / credentials.
