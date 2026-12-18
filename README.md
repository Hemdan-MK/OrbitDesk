# OrbitDesk

**Ask once. Understand everything. Execute approved actions across your business tools.**

OrbitDesk is an integration-first AI business workflow intelligence platform built as a TypeScript monorepo with strict multi-tenant isolation, permission-aware retrieval, human-approved MCP tool execution, durable BullMQ workflows, usage quotas, and complete auditability.

## Architecture

```mermaid
flowchart TB
  Web[React Web App] --> API[Express REST API]
  API --> Auth[Auth, RBAC & AES-256-GCM]
  API --> Integrations[Jira / Slack / Google Drive / GitHub]
  API --> AI[AI Orchestrator & MCP Registry]
  API --> Billing[Plans, Usage Ledger & Webhooks]
  API --> PG[(PostgreSQL + pgvector)]
  API --> Redis[(Redis / BullMQ)]
  Integrations --> S3[(Private S3 / RustFS)]
  Redis --> Worker[BullMQ Workflow Worker]
  Worker --> AI
  Worker --> PG
```

## Repository Structure

```text
apps/
  api/            # Express API (/api/v1/*, /health, /ready)
  worker/         # BullMQ durable workflow worker & health server
  web/            # Modular React 19 + Vite + Tailwind + Router + TanStack Query workspace (components/ui, feature modules, 13 pages)
packages/
  contracts/      # Shared Zod schemas, envelopes, and API contracts
  config/         # Typed environment validation
  observability/  # Structured Pino logging, AsyncLocalStorage context & redaction
  auth/           # scrypt passwords, AES-256-GCM encryption, opaque tokens, RBAC
  database/       # PostgreSQL pool, health checks, and 7 SQL migrations
  integrations/   # SSRF-safe Jira/Slack/Drive/GitHub clients, S3 storage, pgvector retrieval
  ai/             # LLM providers, safety/citations, dot-MCP tools, workflows, eval suite
e2e/
  helpers/          # Ephemeral mock Jira/Slack/Drive/GitHub servers & stack runner
  regression.spec.ts # Full-application 6-test Playwright browser regression suite
  live-smoke.spec.ts # Opt-in read-only smoke test for real external credentials (ORBITDESK_LIVE_E2E=1)
scripts/
  seed-demo.ts    # Idempotent demo organization & user seed script
```

## Prerequisites

- Node.js >= 22 (verified on Node v24.18.0 + npm 11.16.0)
- Docker & Docker Compose (PostgreSQL 16 + `pgvector`, Redis 7, RustFS S3)

## Local Setup & Verification

1. Copy `.env.example` to `.env` (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   To enable live **Gemini LLM & RAG vector embeddings** (instead of `local_deterministic`), set in `.env`:

   ```env
   GEMINI_API_KEY=<your-gemini-api-key>
   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-4-hydrogen
   EMBEDDING_PROVIDER=gemini
   EMBEDDING_MODEL=gemini-embedding-001
   ```

   Restart the API and worker after changing `.env`, and run `npm run db:reembed` (or click **Sync All Now** in `/integrations`) so previously stored deterministic vectors are re-embedded with 256-dim Gemini MRL vectors (`RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY`). Background auto-sync runs automatically in `@orbitdesk/worker` every `AUTO_SYNC_INTERVAL_MINUTES` minutes (default `15`).

2. Start PostgreSQL (`pgvector`), Redis, and RustFS object storage (S3 on host port `9010`, console on `9011`):

   ```bash
   docker compose up -d
   ```

3. Install dependencies, build workspaces, and run migrations:

   ```bash
   npm install
   npm run build
   npm run db:migrate
   ```

4. Optionally seed demo data (`Acme Demo Org` with `owner@orbitdesk.demo` / `DemoPassword123!`):

   ```bash
   npm run seed:demo
   ```

5. Start API, worker, and web app:

   ```bash
   npm run dev:api
   npm run dev:worker
   npm run dev:web
   ```

6. Run formatting, linting, build, typecheck, unit/integration tests, AI evaluations, and the real-browser Playwright full regression suite:

   ```bash
   npm run check
   npm run eval
   npm run test:regression
   ```

   To optionally run the read-only live integration smoke test against real accounts (supplying credentials only via environment variables, never committed to Git):

   ```powershell
   $env:ORBITDESK_LIVE_E2E = "1"
   # Set LIVE_JIRA_URL, LIVE_JIRA_EMAIL, LIVE_JIRA_API_TOKEN (and optionally LIVE_SLACK_BOT_TOKEN,
   # LIVE_GOOGLE_DRIVE_ACCESS_TOKEN, LIVE_GITHUB_OWNER, LIVE_GITHUB_REPO, LIVE_GITHUB_TOKEN)
   npx playwright test e2e/live-smoke.spec.ts
   ```

   GitHub Actions CI ([.github/workflows/ci.yml](./.github/workflows/ci.yml)) also executes `verify` (`format:check`, `lint`, `build`, `typecheck`, `eval`) followed by `e2e-regression` against live PostgreSQL, Redis, and RustFS service containers.

7. Generate paced `1280x720` `.webm` module walkthrough videos (saved to gitignored `demo-videos/`):

   ```bash
   npm run record:demos
   ```

## Frontend Routes (`apps/web`)

The React 19 workspace (`React Router`, `TanStack Query`, `Recharts`, `@stripe/react-stripe-js`, `Tailwind CSS`) features three selectable themes (**Apple Liquid Glass**, **Linear Graphite**, **Editorial Paper**), a collapsible sidebar with `Ctrl+K` Command Palette, cross-tab `localStorage` session persistence, Stripe Embedded Checkout, unified Workflows & Evidence Reports (with Save-from-Assistant support), and a GraphQL Explorer:

- `/login` & `/register` — authentication and organization onboarding
- `/`, `/assistant` — operational telemetry dashboard & multi-turn AI Assistant (with `Save to Reports`)
- `/workflows`, `/approvals`, `/reports` — unified BullMQ triage runs (`project = <PROJECT>` JQL scoping) + Evidence Reports hub & Human Approval Center
- `/integrations`, `/knowledge` — Jira, Slack, Google Drive, GitHub sync (manual & periodic BullMQ auto-sync), vector search, and `POST /api/v1/graphql` Explorer
- `/settings`, `/settings/organization`, `/settings/profile`, `/onboarding`, `/settings/team`, `/billing`, `/audit` — Settings Hub, Team RBAC, Stripe Embedded Checkout, and Audit Logs

## Documentation

- [Implementation Plan & Repository Audit](./IMPLEMENTATION_PLAN.md)
- [Implementation Status](./docs/IMPLEMENTATION_STATUS.md)
- [Operations Runbook](./docs/OPERATIONS_RUNBOOK.md)
- [Architecture](./02_ARCHITECTURE.md)
- [Security & AI Reliability](./05_SECURITY_AND_AI_RELIABILITY.md)
- [Implementation Roadmap](./08_IMPLEMENTATION_ROADMAP.md)
