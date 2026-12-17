import type { Pool, PoolClient } from 'pg';
import type { AuditEvent } from '@orbitdesk/contracts';

export type DbExecutor = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

export interface RecordAuditEventInput {
  organizationId: string;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

interface AuditRow {
  id: string;
  organization_id: string;
  actor_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  request_id: string | null;
  metadata_json: Record<string, unknown>;
  created_at: Date;
}

/**
 * Appends an immutable audit event scoped to an organization.
 */
export async function recordAuditEvent(
  db: DbExecutor,
  input: RecordAuditEventInput,
): Promise<AuditEvent> {
  const result = await db.query<AuditRow>(
    `
    INSERT INTO audit_events (
      organization_id,
      actor_user_id,
      action,
      resource_type,
      resource_id,
      request_id,
      metadata_json
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
    RETURNING id, organization_id, actor_user_id, action, resource_type, resource_id, request_id, metadata_json, created_at
    `,
    [
      input.organizationId,
      input.actorUserId ?? null,
      input.action,
      input.resourceType,
      input.resourceId ?? null,
      input.requestId ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to insert audit event');
  }

  return {
    id: row.id,
    organizationId: row.organization_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    requestId: row.request_id,
    metadata: row.metadata_json,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Lists organization-scoped audit events newest first.
 */
export async function listAuditEvents(
  db: DbExecutor,
  organizationId: string,
  limit = 50,
): Promise<AuditEvent[]> {
  const boundedLimit = Math.max(1, Math.min(limit, 100));
  const result = await db.query<AuditRow>(
    `
    SELECT id, organization_id, actor_user_id, action, resource_type, resource_id, request_id, metadata_json, created_at
    FROM audit_events
    WHERE organization_id = $1
    ORDER BY created_at DESC, id DESC
    LIMIT $2
    `,
    [organizationId, boundedLimit],
  );

  return result.rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    requestId: row.request_id,
    metadata: row.metadata_json,
    createdAt: row.created_at.toISOString(),
  }));
}
