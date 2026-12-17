# OrbitDesk

**Ask once. Understand everything. Execute approved actions across your business tools.**

OrbitDesk is an integration-first AI business workflow intelligence platform built as a TypeScript monorepo with strict multi-tenant isolation, permission-aware retrieval, human-approved tool execution, durable background workflows, and complete auditability.

## Repository Structure

```text
apps/
  api/        # Express HTTP API (/health, /ready, /api/v1/*)
  worker/     # Background worker runtime & health server
  web/        # React + Vite frontend application
packages/
  contracts/  # Shared Zod schemas, envelopes, and API contracts
  config/     # Typed environment configuration validation
  observability/ # Structured Pino logging, AsyncLocalStorage request context & redaction
  database/   # PostgreSQL pool, health checks, and SQL migration runner
```

## Prerequisites

- Node.js >= 22 (tested on Node v24.18.0 + npm 11.16.0)
- Docker & Docker Compose (for local PostgreSQL with `pgvector`, Redis, and MinIO)

## Local Setup

1. Copy `.env.example` to `.env` and adjust values if needed:

   ```bash
   cp .env.example .env
   ```

2. Start local infrastructure dependencies:

   ```bash
   docker compose up -d
   ```

3. Install workspace dependencies and build shared packages:

   ```bash
   npm install
   npm run build
   ```

4. Run database migrations:

   ```bash
   npm run db:migrate
   ```

5. Start the API, worker, and web app in separate terminals:

   ```bash
   npm run dev:api
   npm run dev:worker
   npm run dev:web
   ```

6. Verify formatting, linting, build, typecheck, and tests:

   ```bash
   npm run check
   ```

## Documentation

- [Implementation Plan & Repository Audit](./IMPLEMENTATION_PLAN.md)
- [Implementation Status](./docs/IMPLEMENTATION_STATUS.md)
- [Architecture](./02_ARCHITECTURE.md)
- [Security & AI Reliability](./05_SECURITY_AND_AI_RELIABILITY.md)
- [Implementation Roadmap](./08_IMPLEMENTATION_ROADMAP.md)
