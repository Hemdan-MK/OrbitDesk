# OrbitDesk Implementation Status

Update this file as work is completed. Do not mark a milestone complete until its exit criteria pass.

| Milestone | Status | Evidence / notes |
|---|---|---|
| 0. Foundation | Completed | npm workspaces monorepo, `docker-compose.yml` (`pgvector`, `redis`, `rustfs`) healthy, `0001_init_extensions.sql` applied, live API & Worker `/health` and `/ready` returned `200`. |
| 1. Identity and tenancy | Completed | `@orbitdesk/auth` (scrypt passwords, AES-256-GCM encryption, SHA-256 opaque tokens, RBAC policy), `0002_identity_tenancy_audit.sql` applied, auth/org/invitation/audit routes implemented, real PostgreSQL integration test + `npm run check` passed (30/30 tests). |
| 2. Jira integration & retrieval | In progress | |
| 3. Grounded AI analysis | Not started | |
| 4. MCP tools & human approval | Not started | |
| 5. Durable workflows | Not started | |
| 6. Slack & Google Drive | Not started | |
| 7. Plans, usage, billing | Not started | |
| 8. Hardening, evals & UI | Not started | |

## Decisions log

- **2026-12-17 — Package manager (`npm workspaces`)**: Selected native npm workspaces (`Node v24.18.0`, `npm 11.16.0`) instead of `pnpm-workspace.yaml` suggested in `02_ARCHITECTURE.md`.
- **2026-12-17 — Milestone 0 Core Stack & Object Storage**: Adopted TypeScript 5.8 (`NodeNext` ESM), Zod (`^3.24.2`), Pino (`^9.6.0`), `pg` (`^8.14.1`), Express 4, `ioredis` + BullMQ, React 19 + Vite 6 + Vitest 3, and `rustfs/rustfs:latest` for local S3-compatible object storage.
- **2026-12-17 — Milestone 1 Auth & Encryption**: Implemented Node `crypto.scrypt` password hashing, opaque SHA-256-hashed session & single-use invitation tokens, AES-256-GCM envelope encryption helper for integration tokens, and server-side RBAC (`owner`, `admin`, `manager`, `member`).

## Known limitations

- **Git remote**: Local Git repository commits are on `main`; remote push requires configuring `origin` URL / credentials.
- **Specification alignment**: `00_`–`05_` and `08_` alignment for Jira-first OAuth/MCP/durable-workflow capabilities will be applied as part of Milestone 2.
