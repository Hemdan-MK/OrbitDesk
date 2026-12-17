# OrbitDesk

**Ask once. Understand everything. Execute approved actions across your business tools.**

OrbitDesk is an integration-first AI business workflow intelligence platform built as a TypeScript monorepo with strict multi-tenant isolation, permission-aware retrieval, human-approved MCP tool execution, durable BullMQ workflows, usage quotas, and complete auditability.

## Architecture

```mermaid
flowchart TB
  Web[React Web App] --> API[Express REST API]
  API --> Auth[Auth, RBAC & AES-256-GCM]
  API --> Integrations[Jira / Slack / Google Drive]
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
  web/            # React + Vite multi-view SaaS workspace
packages/
  contracts/      # Shared Zod schemas, envelopes, and API contracts
  config/         # Typed environment validation
  observability/  # Structured Pino logging, AsyncLocalStorage context & redaction
  auth/           # scrypt passwords, AES-256-GCM encryption, opaque tokens, RBAC
  database/       # PostgreSQL pool, health checks, and 6 SQL migrations
  integrations/   # SSRF-safe Jira/Slack/Drive clients, S3 storage, pgvector retrieval
  ai/             # LLM providers, safety/citations, MCP tools, workflows, eval suite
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

2. Start PostgreSQL (`pgvector`), Redis, and RustFS object storage:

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

6. Run formatting, linting, build, typecheck, unit/integration tests, and AI evaluations:

   ```bash
   npm run check
   npm run eval
   ```

## Documentation

- [Implementation Plan & Repository Audit](./IMPLEMENTATION_PLAN.md)
- [Implementation Status](./docs/IMPLEMENTATION_STATUS.md)
- [Operations Runbook](./docs/OPERATIONS_RUNBOOK.md)
- [Architecture](./02_ARCHITECTURE.md)
- [Security & AI Reliability](./05_SECURITY_AND_AI_RELIABILITY.md)
- [Implementation Roadmap](./08_IMPLEMENTATION_ROADMAP.md)
