# OrbitDesk

> **Hiiiii guys, it's me [Hemdan](https://hemdan-iota.vercel.app/)!** Welcome to **OrbitDesk** — my integration-first AI business workflow intelligence platform. Check out my portfolio at [hemdan-iota.vercel.app](https://hemdan-iota.vercel.app/).

> **Live Demo**: [orbit-desk-taupe.vercel.app](https://orbit-desk-taupe.vercel.app/) _(hosted on a free tier — the first visit after idle automatically wakes the backend in ~20–40s)_

> **Live Demo**: [orbit-desk-taupe.vercel.app](https://orbit-desk-taupe.vercel.app/) *(hosted on a free tier — the first visit after idle automatically wakes the backend in ~20–40s)*

**Ask once. Understand everything. Execute approved actions across your business tools.**

OrbitDesk is an integration-first **AI Business Workflow Intelligence Platform** engineered as a production-grade TypeScript monorepo. It connects Jira, Slack, Google Drive, and GitHub with AES-256-GCM encrypted credentials, builds a permission-aware `pgvector` knowledge index, synthesizes citation-backed intelligence with deterministic abstention, and orchestrates durable BullMQ workflows gated by a human-in-the-loop Approval Center and append-only audit log.

> **Interactive Screenshot Gallery**: Open [`docs/screenshots/showcase.html`](./docs/screenshots/showcase.html) in any browser for the full-resolution Retina (2×) portfolio & LinkedIn showcase with click-to-zoom lightbox and PNG downloads.

---

## Visual Showcase

### Sign In — macOS Tahoe Liquid Glass

![OrbitDesk Login in macOS Tahoe Liquid Glass](./docs/screenshots/00-login-liquid-glass.png)

### Operations Dashboard

![OrbitDesk Operations Dashboard in macOS Tahoe Liquid Glass](./docs/screenshots/01-dashboard-liquid-glass.png)

### AI Workflow Assistant Studio

![OrbitDesk AI Workflow Assistant Studio](./docs/screenshots/02-ai-assistant-studio.png)

<details>
<summary><strong>More Screenshots: Workflows &amp; Reports, Synced Jira History, Approval Center, GraphQL, Embedded Checkout &amp; Graphite Dark</strong></summary>

| View                                  | Preview                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------- |
| **Workflows &amp; Evidence Reports**  | ![Workflows & Reports](./docs/screenshots/03-workflows-and-reports.png)    |
| **Synced Jira History Explorer**      | ![Synced Jira History](./docs/screenshots/04-jira-sync-history.png)        |
| **Human Approval Center**             | ![Approval Center](./docs/screenshots/05-approval-center.png)              |
| **Knowledge Index &amp; GraphQL API** | ![Knowledge & GraphQL](./docs/screenshots/06-knowledge-graphql.png)        |
| **Billing &amp; Embedded Checkout**   | ![Usage & Billing](./docs/screenshots/07-billing-embedded-checkout.png)    |
| **Linear Graphite Dark Theme**        | ![Linear Graphite Dark](./docs/screenshots/08-dashboard-graphite-dark.png) |

</details>

---

## Key Capabilities

- **Multi-Tenant SaaS Foundation &amp; RBAC**: Organization switching (`#org-switcher`), single-use team invitations, server-enforced Owner / Admin / Manager / Member permissions, cross-tab `localStorage` session synchronization, and append-only audit logging (`GET /api/v1/audit-events`).
- **4 Live &amp; SSRF-Protected Integrations**: Jira Cloud (`REST v3`), Slack (`Web API`), Google Drive (Docs/Sheets/Slides export + RustFS S3 archival), and GitHub repositories/PRs — encrypted with AES-256-GCM at rest and automatically synchronized by `@orbitdesk/worker` on a configurable BullMQ schedule (`AUTO_SYNC_INTERVAL_MINUTES=15`).
- **Synced Jira History (`/workflows/jira-history`)**: Forensic sub-view under Workflows &amp; Reports with keyword search, project/status/priority/person (`Assignee`, `Reporter`, `Creator`)/ACL visibility/date window filters, sorting, expandable payload inspection, and CSV export.
- **Permission-Aware Hybrid RAG**: Principal-scoped `pgvector` (`HNSW` 256-dim MRL) + PostgreSQL full-text search enforcing source-level visibility (`org` vs `restricted` principals) **before** context reaches the model.
- **Grounded AI Workflow Assistant Studio**: Split-pane chat workbench separating **Verified Facts**, **Inferences**, **Recommendations**, **Unknowns**, and clickable **Citations**, with prompt-injection XML fencing, one-click **Save to Reports**, and deterministic abstention when evidence is missing.
- **Durable BullMQ Workflows &amp; Approval Center**: Project-scoped Jira triage workflows (`project = "<KEY>"` JQL prioritization + cross-platform correlation) with step checkpointing, resume/cancel recovery, expiring human approvals for external writes, and idempotent tool execution.
- **Tenant-Isolated GraphQL + REST APIs**: Versioned Express REST API (`/api/v1/*`) alongside `POST /api/v1/graphql` + an interactive GraphQL Explorer tab on **Knowledge &amp; Sync**.
- **Usage, Quotas &amp; Stripe Embedded Checkout**: Server-side monthly usage enforcement (`free` / `pro`), `@stripe/react-stripe-js` Embedded Checkout (with live `sk_test_`/`pk_test_` support or interactive local test card mode), AI provider/latency/cost telemetry on **Usage &amp; Billing**, and both period-end (`POST /api/v1/billing/cancel`) and immediate (`POST /api/v1/billing/cancel-now`) cancellation.
- **3-Theme Enterprise Design System**: Fixed non-scrolling sidebar &amp; top command dock (`Ctrl+K`) supporting **Apple Liquid Glass** (default), **Linear Graphite**, and **Editorial Paper**, plus interactive `Recharts` telemetry visualizations.

---

## Architecture

```mermaid
flowchart TB
  Web["React 19 Web Workspace (Liquid Glass / Graphite / Paper)"] --> API["Express REST & GraphQL API (/api/v1/*)"]
  API --> Auth["Auth, RBAC & AES-256-GCM Vault"]
  API --> Integrations["Jira / Slack / Google Drive / GitHub Adapters"]
  API --> AI["Grounded AI Orchestrator & MCP Registry"]
  API --> Billing["Usage Quotas, Stripe Embedded Checkout & Webhooks"]
  API --> PG[("PostgreSQL 16 + pgvector")]
  API --> Redis[("Redis 7 / BullMQ")]
  Integrations --> S3[("Private S3 / RustFS")]
  Redis --> Worker["BullMQ Durable Workflow & Auto-Sync Worker"]
  Worker --> AI
  Worker --> PG
```

## Repository Structure

```text
apps/
  api/            # Express API (/api/v1/*, /api/v1/graphql, /health, /ready) & integration tests
  worker/         # BullMQ durable workflow worker, periodic integration sync, & health server
  web/            # React 19 + Vite + Tailwind v4 + TanStack Query + Recharts + Stripe Embedded Checkout
packages/
  contracts/      # Shared Zod schemas, envelopes, and API contracts
  config/         # Typed environment configuration
  observability/  # Structured Pino logging, AsyncLocalStorage request context & secret redaction
  auth/           # scrypt password hashing, AES-256-GCM vault, opaque tokens, RBAC guards
  database/       # PostgreSQL pool, health checks, and 8 SQL migrations (pgvector, HNSW, saved_reports)
  integrations/   # SSRF-safe Jira/Slack/Drive/GitHub clients, RustFS S3 storage, Gemini embeddings & RAG
  ai/             # Bounded LLM adapters, citation/injection guardrails, dot-MCP tools, triage workflow & evals
e2e/
  helpers/             # Ephemeral mock Jira/Slack/Drive/GitHub servers & full-stack Playwright harness
  regression.spec.ts   # Full-application 6-test Chromium regression suite
  capture-screenshots.spec.ts # Opt-in Retina screenshot + docs/screenshots/showcase.html generator
  record-demos.spec.ts # Opt-in .webm walkthrough video recorder
  live-smoke.spec.ts   # Opt-in read-only smoke test for real external credentials (ORBITDESK_LIVE_E2E=1)
scripts/
  seed-demo.ts         # Idempotent demo organization & user seed script
  reembed-knowledge.ts # Re-embed existing knowledge chunks using the active embedding provider
  capture-screenshots.mjs # Cross-platform launcher for high-DPI HTML screenshot generation
  record-demos.mjs     # Cross-platform launcher for .webm walkthrough recording
```

## Prerequisites

- Node.js &gt;= 22 (verified on Node v24 + npm 11)
- Docker &amp; Docker Compose (PostgreSQL 16 with `pgvector`, Redis 7, RustFS S3)

## Local Setup &amp; Quickstart

1. Copy `.env.example` to `.env` (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   To enable live **Gemini LLM &amp; RAG vector embeddings** (instead of `local_deterministic`), configure in `.env`:

   ```env
   GEMINI_API_KEY=<your-gemini-api-key>
   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-4-hydrogen
   EMBEDDING_PROVIDER=gemini
   EMBEDDING_MODEL=gemini-embedding-001
   ```

   To enable live **Stripe Embedded Checkout** iframe mode (instead of interactive `stripe_test` card mode):

   ```env
   PAYMENT_PROVIDER=stripe_test
   PAYMENT_API_KEY=sk_test_...
   STRIPE_PUBLISHABLE_KEY=pk_test_...
   VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
   ```

   Restart the API and worker after changing `.env`, and run `npm run db:reembed` (or click **Sync All Now** in `/integrations`) to re-embed existing chunks with 256-dim vectors.

2. Start PostgreSQL (`pgvector`), Redis, and RustFS object storage (S3 on host port `9010`, console on `9011`):

   ```bash
   docker compose up -d
   ```

3. Install dependencies, build workspaces, and apply all 8 database migrations:

   ```bash
   npm install
   npm run build
   npm run db:migrate
   ```

4. Optionally seed demo data (`Acme Demo Org` with `owner@orbitdesk.demo` / `DemoPassword123!`):

   ```bash
   npm run seed:demo
   ```

5. Start API, worker, and web app in separate terminals:

   ```bash
   npm run dev:api
   npm run dev:worker
   npm run dev:web
   ```

## Verification &amp; Portfolio Media Commands

```bash
npm run check               # Prettier format:check + ESLint + full TS/Vite build + typecheck + Vitest suites (62/62 tests)
npm run eval                # AI safety, citation, abstention, RBAC & prompt-injection evaluation suite (10/10 cases)
npm run test:regression     # Real-browser Chromium Playwright full regression suite (6/6 tests)
npm run screenshots:capture # Capture 8 Retina (2x) PNGs + interactive docs/screenshots/showcase.html
npm run record:demos        # Record 6 .webm walkthrough videos into gitignored demo-videos/
```

To optionally run the read-only live integration smoke test against real external credentials:

```powershell
$env:ORBITDESK_LIVE_E2E = "1"
# Set LIVE_JIRA_URL, LIVE_JIRA_EMAIL, LIVE_JIRA_API_TOKEN (and optionally LIVE_SLACK_BOT_TOKEN,
# LIVE_GOOGLE_DRIVE_ACCESS_TOKEN, LIVE_GITHUB_OWNER, LIVE_GITHUB_REPO, LIVE_GITHUB_TOKEN)
npx playwright test e2e/live-smoke.spec.ts
```

## Free Cloud Hosting (Vercel + Neon + Redis Cloud + Render)

OrbitDesk includes ready-to-deploy free-tier configuration files:

- **[`render.yaml`](./render.yaml) &amp; [`scripts/start-combined.mjs`](./scripts/start-combined.mjs)** (`npm run start:combined`): Runs idempotent SQL migrations and starts both `apps/api` and `apps/worker` together in one free Render Web Service container. Supports TLS (`rediss://`) + username Redis URLs and extended Neon Postgres connection timeouts.
- **[`apps/web/vercel.json`](./apps/web/vercel.json)**: SPA rewrite rules for React Router deep links on Vercel.
- **Free-Tier Cold-Start Loader (`ColdStartGate.tsx`)**: Automatically displays a Liquid Glass wake-up overlay (`"Waking Up OrbitDesk Server…"`) whenever the frontend targets a non-local backend URL that is cold-starting (or when `VITE_ENABLE_COLD_START_LOADER=true`), polling `/health` until ready with zero flicker for warm servers or local dev.

## Frontend Routes (`apps/web`)

- `/login` &amp; `/register` — authentication and pre-auth System Health &amp; Readiness check
- `/` — Operations Dashboard (KPIs, Recharts telemetry, chunk mix, Recent Workflows, Connected Sync Pulse, Pending Approval Queue, Playbooks, recent Audit Activity)
- `/assistant` — AI Workflow Assistant split chat studio (thread search, source scope pills, evidence-separated answers, Save to Reports)
- `/workflows` &amp; `/reports` — tabbed Workflows &amp; Evidence Reports hub (scrollable Runs list + Checkpointed detail + saved Assistant/Workflow archive)
- `/workflows/jira-history` — Synced Jira History forensic explorer under Workflows &amp; Reports (filters by search/project/status/priority/who/ACL/date window, payload inspector, CSV export)
- `/approvals` — Human-in-the-Loop Approval Center (`Approve & Execute` / `Reject` with expiration &amp; idempotency)
- `/integrations` — Connected Apps management (Jira, Slack, Google Drive, GitHub, manual &amp; auto-sync)
- `/knowledge` — Indexed Corpus distribution, ACL-enforced Vector Search, and GraphQL Explorer
- `/settings`, `/onboarding`, `/settings/organization`, `/settings/profile` — Settings Hub (Organization, Profile, Onboarding, System Health tabs)
- `/settings/team` — Organization membership, invitations, and RBAC roles
- `/billing` — Usage &amp; Subscription Dashboard, AI Usage/Latency/Provider telemetry, Stripe Embedded Checkout, Period-End Cancel, and Immediate `Subscription Cancel Now`
- `/audit` — Append-only workspace audit logs

## Documentation

All project specifications and operational guides live cleanly in [`./docs`](./docs):

- [Project Brief](./docs/00_PROJECT_BRIEF.md)
- [Product Requirements](./docs/01_PRODUCT_REQUIREMENTS.md)
- [Architecture](./docs/02_ARCHITECTURE.md)
- [Data Model](./docs/03_DATA_MODEL.md)
- [API &amp; AI Contracts](./docs/04_API_AND_AI_CONTRACTS.md)
- [Security &amp; AI Reliability](./docs/05_SECURITY_AND_AI_RELIABILITY.md)
- [Testing &amp; Acceptance](./docs/06_TESTING_AND_ACCEPTANCE.md)
- [Environment &amp; Deployment](./docs/07_ENVIRONMENT_AND_DEPLOYMENT.md)
- [Implementation Roadmap](./docs/08_IMPLEMENTATION_ROADMAP.md)
- [Implementation Status](./docs/IMPLEMENTATION_STATUS.md)
- [Operations Runbook](./docs/OPERATIONS_RUNBOOK.md)
- [Portfolio Screenshot Showcase (HTML)](./docs/screenshots/showcase.html)
