# OrbitDesk — Environment and Deployment

## Local development

Use Docker Compose for PostgreSQL with pgvector, Redis, and any local object-storage emulator selected by the team. Keep application processes runnable locally for debugging.

## Environment variables

Create `.env.example` with placeholders only. Suggested variables:

```dotenv
NODE_ENV=development
PORT=4000
WEB_ORIGIN=http://localhost:5173
DATABASE_URL=
REDIS_URL=
SESSION_SECRET=
ACCESS_TOKEN_SECRET=
OBJECT_STORAGE_ENDPOINT=
OBJECT_STORAGE_BUCKET=
OBJECT_STORAGE_ACCESS_KEY=
OBJECT_STORAGE_SECRET_KEY=
LLM_PROVIDER=
LLM_API_KEY=
LLM_MODEL=
EMBEDDING_MODEL=
PAYMENT_PROVIDER=
PAYMENT_API_KEY=
PAYMENT_WEBHOOK_SECRET=
OTEL_EXPORTER_OTLP_ENDPOINT=
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
```

Never commit real `.env` files or credentials. Validate required variables at process startup.

## Deployment progression

1. Local Docker Compose.
2. CI: lint, typecheck, unit tests, integration tests, build.
3. Staging deployment with isolated database and test payment credentials.
4. Smoke tests and migration verification.
5. Production deployment with secrets manager, TLS, backups, alarms, and rollback plan.

## Operational requirements

- API health and readiness endpoints
- worker health and queue-depth monitoring
- database backup and restore test
- object storage lifecycle and deletion policy
- model-provider timeout and rate-limit alarms
- webhook failure queue and replay procedure
- migration rollback or forward-fix procedure
