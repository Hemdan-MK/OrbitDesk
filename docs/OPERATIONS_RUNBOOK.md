# OrbitDesk — Operations & Incident Runbook

## 1. Health & Readiness Monitoring

- **API Liveness**: `GET /health` and `GET /api/v1/health` (expected `200`, `data.status = "ok"`).
- **API Readiness**: `GET /ready` and `GET /api/v1/ready` (expected `200`, `postgres: ok`, `redis: ok`). Returns `503` with sanitized dependency status on failure.
- **Worker Health/Readiness**: `GET http://localhost:4001/health` and `GET http://localhost:4001/ready`.
- **BullMQ Queue Inspection**:
  ```bash
  docker exec orbitdesk-redis redis-cli LLEN bull:orbitdesk-workflows:wait
  docker exec orbitdesk-redis redis-cli ZCARD bull:orbitdesk-workflows:failed
  ```

## 2. Database Backup & Restore

- **Create Logical Backup**:
  ```bash
  docker exec orbitdesk-postgres pg_dump -U orbitdesk -Fc orbitdesk > orbitdesk_backup.dump
  ```
- **Restore Into Clean Database**:
  ```bash
  docker exec -i orbitdesk-postgres pg_restore -U orbitdesk -d orbitdesk --clean --if-exists < orbitdesk_backup.dump
  ```

## 3. Migration Rollback & Forward-Fix Policy

- Migrations live in `packages/database/migrations/NNNN_*.sql` and execute transactionally via `npm run db:migrate`.
- **Production rule**: Never edit an already-applied migration file.
- If a migration introduces a defect:
  1. Halt traffic or worker deployments.
  2. Restore from pre-migration backup (`pg_restore`) if data corruption occurred, OR author a forward-fix migration (`NNNN+1_fix_*.sql`) and run `npm run db:migrate`.

## 4. Billing Webhook Failure & Replay Procedure

1. Verify `PAYMENT_WEBHOOK_SECRET` matches the payment provider endpoint secret.
2. Inspect failed/ignored events in PostgreSQL:
   ```sql
   SELECT id, provider, provider_event_id, event_type, status, created_at
   FROM billing_events
   ORDER BY created_at DESC
   LIMIT 25;
   ```
3. To re-deliver a failed event safely, remove only `status = 'failed'` rows (never delete `'processed'` rows) and re-trigger delivery from the provider dashboard.

## 5. Security Incident Checklist

1. Rotate compromised `SESSION_SECRET`, `ACCESS_TOKEN_SECRET`, or `ENCRYPTION_MASTER_KEY` immediately.
2. Revoke affected sessions:
   ```sql
   UPDATE sessions SET revoked_at = NOW() WHERE user_id = '<USER_ID>' AND revoked_at IS NULL;
   ```
3. Inspect `audit_events` for the affected `organization_id` and `request_id`.
4. Confirm all external integration URLs pass `assertSafeExternalUrl` and no secrets appear in Pino logs.
