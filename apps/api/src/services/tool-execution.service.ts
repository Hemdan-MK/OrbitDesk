import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import {
  ToolInputValidationError,
  ToolNotFoundError,
  ToolRegistry,
  registerOrbitDeskTools,
  type ToolExecutionContext,
} from '@orbitdesk/ai';
import { AuthorizationError, assertPermission } from '@orbitdesk/auth';
import type { OrgRole } from '@orbitdesk/contracts';
import {
  JiraClient,
  buildUserPrincipals,
  retrieveAuthorizedContext,
  type EmbeddingProvider,
  type JiraAuthConfig,
} from '@orbitdesk/integrations';
import { AppError } from '../errors.js';
import { recordAuditEvent } from './audit.service.js';
import { loadAuthorizedConnection } from './jira-sync.service.js';

export interface ToolExecutionRecord {
  id: string;
  organizationId: string;
  workflowRunId: string | null;
  conversationId: string | null;
  requestedBy: string;
  approvedBy: string | null;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  status: 'pending_approval' | 'rejected' | 'running' | 'succeeded' | 'failed';
  confirmationStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  idempotencyKey: string;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface ToolExecutionRow {
  id: string;
  organization_id: string;
  workflow_run_id: string | null;
  conversation_id: string | null;
  requested_by: string;
  approved_by: string | null;
  tool_name: string;
  input_json: Record<string, unknown>;
  output_json: unknown;
  status: ToolExecutionRecord['status'];
  confirmation_status: ToolExecutionRecord['confirmationStatus'];
  idempotency_key: string;
  error_message: string | null;
  created_at: Date;
  completed_at: Date | null;
}

function mapToolRow(row: ToolExecutionRow): ToolExecutionRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    workflowRunId: row.workflow_run_id,
    conversationId: row.conversation_id,
    requestedBy: row.requested_by,
    approvedBy: row.approved_by,
    toolName: row.tool_name,
    input: row.input_json,
    output: row.output_json,
    status: row.status,
    confirmationStatus: row.confirmation_status,
    idempotencyKey: row.idempotency_key,
    errorMessage: row.error_message,
    createdAt: row.created_at.toISOString(),
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
  };
}

/**
 * Constructs the allowlisted OrbitDesk ToolRegistry backed by tenant-scoped Postgres and Jira Cloud.
 */
export function buildOrgToolRegistry(
  pool: Pool,
  deps: {
    encryptionMasterKey: string;
    embeddingProvider: EmbeddingProvider;
    allowPrivateForTest?: boolean;
  },
): ToolRegistry {
  const registry = new ToolRegistry();
  const jiraClient = new JiraClient({ allowPrivateForTest: deps.allowPrivateForTest });

  async function resolveJiraAuth(organizationId: string): Promise<JiraAuthConfig> {
    const { connection, credentials } = await loadAuthorizedConnection(pool, {
      organizationId,
      provider: 'jira',
      encryptionMasterKey: deps.encryptionMasterKey,
    });
    return {
      baseUrl: connection.base_url,
      email: credentials.email,
      apiToken: credentials.apiToken,
      accessToken: credentials.accessToken,
    };
  }

  registerOrbitDeskTools(registry, {
    listJiraIssues: async (input, ctx) => {
      const principals = buildUserPrincipals({
        organizationId: ctx.organizationId,
        userId: ctx.actorUserId,
        email: ctx.actorEmail,
        role: ctx.role,
      });

      const params: unknown[] = [ctx.organizationId, principals];
      const clauses = [
        `organization_id = $1`,
        `provider = 'jira'`,
        `(visibility = 'org' OR allowed_principals && $2::text[])`,
      ];
      if (input.priority) {
        params.push(input.priority);
        clauses.push(`LOWER(priority) = LOWER($${params.length})`);
      }
      if (input.status) {
        params.push(input.status);
        clauses.push(`LOWER(status) = LOWER($${params.length})`);
      }
      params.push(input.limit);

      const result = await pool.query<{
        external_id: string;
        title: string;
        status: string | null;
        priority: string | null;
        url: string | null;
      }>(
        `
        SELECT external_id, title, status, priority, url
        FROM external_items
        WHERE ${clauses.join(' AND ')}
        ORDER BY synced_at DESC
        LIMIT $${params.length}
        `,
        params,
      );
      return result.rows;
    },

    searchKnowledge: async (input, ctx) => {
      const principals = buildUserPrincipals({
        organizationId: ctx.organizationId,
        userId: ctx.actorUserId,
        email: ctx.actorEmail,
        role: ctx.role,
      });
      const [embedding] = await deps.embeddingProvider.embed([input.query]);
      return retrieveAuthorizedContext(pool, {
        organizationId: ctx.organizationId,
        userPrincipals: principals,
        query: input.query,
        queryEmbedding: embedding ?? [],
        providers: input.providers,
        limit: input.limit,
      });
    },

    createJiraIssue: async (input, ctx) => {
      const auth = await resolveJiraAuth(ctx.organizationId);
      return jiraClient.createIssue(auth, input);
    },

    addJiraComment: async (input, ctx) => {
      const auth = await resolveJiraAuth(ctx.organizationId);
      return jiraClient.addComment(auth, input.issueKey, input.body);
    },

    updateJiraIssue: async (input, ctx) => {
      const auth = await resolveJiraAuth(ctx.organizationId);
      return jiraClient.updateIssue(auth, input.issueKey, {
        summary: input.summary,
        priority: input.priority,
        labels: input.labels,
      });
    },
  });

  return registry;
}

/**
 * Proposes a tool execution. Write tools remain in pending_approval until explicitly confirmed.
 */
export async function proposeToolExecution(
  pool: Pool,
  registry: ToolRegistry,
  params: {
    organizationId: string;
    actorUserId: string;
    actorEmail: string;
    role: OrgRole;
    requestId: string;
    toolName: string;
    input: Record<string, unknown>;
    idempotencyKey?: string;
    conversationId?: string;
    workflowRunId?: string;
  },
): Promise<ToolExecutionRecord> {
  const tool = registry.get(params.toolName);
  if (!tool) {
    throw new AppError(400, 'VALIDATION_ERROR', `Tool "${params.toolName}" is not allowlisted`);
  }

  let validatedInput: Record<string, unknown>;
  try {
    validatedInput = registry.validateInput(params.toolName, params.input) as Record<
      string,
      unknown
    >;
  } catch (error) {
    if (error instanceof ToolInputValidationError) {
      throw new AppError(400, 'VALIDATION_ERROR', error.message, { issues: error.issues });
    }
    throw error;
  }

  const idempotencyKey = params.idempotencyKey ?? `tool-${randomUUID()}`;

  const existing = await pool.query<ToolExecutionRow>(
    `
    SELECT *
    FROM tool_executions
    WHERE organization_id = $1 AND idempotency_key = $2
    LIMIT 1
    `,
    [params.organizationId, idempotencyKey],
  );
  if (existing.rows[0]) {
    return mapToolRow(existing.rows[0]);
  }

  if (tool.requiresConfirmation) {
    const insertRes = await pool.query<ToolExecutionRow>(
      `
      INSERT INTO tool_executions (
        organization_id,
        workflow_run_id,
        conversation_id,
        requested_by,
        tool_name,
        input_json,
        status,
        confirmation_status,
        idempotency_key
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'pending_approval', 'pending', $7)
      RETURNING *
      `,
      [
        params.organizationId,
        params.workflowRunId ?? null,
        params.conversationId ?? null,
        params.actorUserId,
        params.toolName,
        JSON.stringify(validatedInput),
        idempotencyKey,
      ],
    );
    const created = insertRes.rows[0]!;

    await recordAuditEvent(pool, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      action: 'tool.proposed',
      resourceType: 'tool_execution',
      resourceId: created.id,
      requestId: params.requestId,
      metadata: { toolName: params.toolName, requiresConfirmation: true },
    });

    return mapToolRow(created);
  }

  // Read-only tool: check RBAC and execute immediately
  try {
    assertPermission(params.role, tool.requiredPermission);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      throw new AppError(403, 'FORBIDDEN', error.message);
    }
    throw error;
  }

  const ctx: ToolExecutionContext = {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    role: params.role,
    requestId: params.requestId,
    confirmed: true,
  };

  const output = await registry.execute(params.toolName, validatedInput, ctx);
  const insertRes = await pool.query<ToolExecutionRow>(
    `
    INSERT INTO tool_executions (
      organization_id,
      workflow_run_id,
      conversation_id,
      requested_by,
      tool_name,
      input_json,
      output_json,
      status,
      confirmation_status,
      idempotency_key,
      completed_at
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, 'succeeded', 'not_required', $8, NOW())
    RETURNING *
    `,
    [
      params.organizationId,
      params.workflowRunId ?? null,
      params.conversationId ?? null,
      params.actorUserId,
      params.toolName,
      JSON.stringify(validatedInput),
      JSON.stringify(output),
      idempotencyKey,
    ],
  );
  const created = insertRes.rows[0]!;

  await recordAuditEvent(pool, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: tool.auditAction,
    resourceType: 'tool_execution',
    resourceId: created.id,
    requestId: params.requestId,
  });

  return mapToolRow(created);
}

/**
 * Approves and executes a pending tool call idempotently under row lock.
 */
export async function confirmToolExecution(
  pool: Pool,
  registry: ToolRegistry,
  params: {
    executionId: string;
    organizationId: string;
    actorUserId: string;
    actorEmail: string;
    role: OrgRole;
    requestId: string;
  },
): Promise<{ execution: ToolExecutionRecord; idempotentReplay: boolean }> {
  try {
    assertPermission(params.role, 'workflow:approve');
  } catch (error) {
    if (error instanceof AuthorizationError) {
      throw new AppError(403, 'FORBIDDEN', error.message);
    }
    throw error;
  }

  const client = await pool.connect();
  let lockedRow: ToolExecutionRow;

  try {
    await client.query('BEGIN');
    const rowRes = await client.query<ToolExecutionRow>(
      `
      SELECT *
      FROM tool_executions
      WHERE id = $1 AND organization_id = $2
      FOR UPDATE
      `,
      [params.executionId, params.organizationId],
    );
    const found = rowRes.rows[0];
    if (!found) {
      throw new AppError(404, 'NOT_FOUND', 'Tool execution not found');
    }

    if (found.status === 'succeeded') {
      await client.query('COMMIT');
      return { execution: mapToolRow(found), idempotentReplay: true };
    }

    if (found.status !== 'pending_approval') {
      throw new AppError(
        409,
        'CONFLICT',
        `Cannot confirm tool execution in status "${found.status}"`,
      );
    }

    const tool = registry.get(found.tool_name);
    if (!tool) {
      throw new ToolNotFoundError(found.tool_name);
    }
    assertPermission(params.role, tool.requiredPermission);

    const updated = await client.query<ToolExecutionRow>(
      `
      UPDATE tool_executions
      SET status = 'running', confirmation_status = 'approved', approved_by = $1
      WHERE id = $2
      RETURNING *
      `,
      [params.actorUserId, found.id],
    );
    lockedRow = updated.rows[0]!;
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof AuthorizationError) {
      throw new AppError(403, 'FORBIDDEN', error.message);
    }
    throw error;
  } finally {
    client.release();
  }

  const ctx: ToolExecutionContext = {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    role: params.role,
    requestId: params.requestId,
    confirmed: true,
  };

  try {
    const output = await registry.execute(lockedRow.tool_name, lockedRow.input_json, ctx);
    const doneRes = await pool.query<ToolExecutionRow>(
      `
      UPDATE tool_executions
      SET status = 'succeeded', output_json = $1::jsonb, completed_at = NOW()
      WHERE id = $2
      RETURNING *
      `,
      [JSON.stringify(output), lockedRow.id],
    );
    const completed = doneRes.rows[0]!;

    await recordAuditEvent(pool, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      action: 'tool.confirmed_and_executed',
      resourceType: 'tool_execution',
      resourceId: completed.id,
      requestId: params.requestId,
      metadata: { toolName: completed.tool_name, status: 'succeeded' },
    });

    return { execution: mapToolRow(completed), idempotentReplay: false };
  } catch (error) {
    const safeError = error instanceof Error ? error.message : 'Tool execution failed';
    await pool.query(
      `
      UPDATE tool_executions
      SET status = 'failed', error_message = $1, completed_at = NOW()
      WHERE id = $2
      `,
      [safeError, lockedRow.id],
    );

    await recordAuditEvent(pool, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      action: 'tool.execution_failed',
      resourceType: 'tool_execution',
      resourceId: lockedRow.id,
      requestId: params.requestId,
      metadata: { toolName: lockedRow.tool_name, error: safeError },
    });

    throw new AppError(502, 'SERVICE_UNAVAILABLE', `Tool execution failed: ${safeError}`);
  }
}

/**
 * Rejects a pending tool execution so it can never be executed externally.
 */
export async function rejectToolExecution(
  pool: Pool,
  params: {
    executionId: string;
    organizationId: string;
    actorUserId: string;
    role: OrgRole;
    requestId: string;
  },
): Promise<ToolExecutionRecord> {
  try {
    assertPermission(params.role, 'workflow:approve');
  } catch (error) {
    if (error instanceof AuthorizationError) {
      throw new AppError(403, 'FORBIDDEN', error.message);
    }
    throw error;
  }

  const res = await pool.query<ToolExecutionRow>(
    `
    UPDATE tool_executions
    SET status = 'rejected', confirmation_status = 'rejected', approved_by = $1, completed_at = NOW()
    WHERE id = $2 AND organization_id = $3 AND status = 'pending_approval'
    RETURNING *
    `,
    [params.actorUserId, params.executionId, params.organizationId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Pending tool execution not found');
  }

  await recordAuditEvent(pool, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: 'tool.rejected',
    resourceType: 'tool_execution',
    resourceId: row.id,
    requestId: params.requestId,
    metadata: { toolName: row.tool_name },
  });

  return mapToolRow(row);
}

export async function listToolExecutions(
  pool: Pool,
  organizationId: string,
  limit = 50,
): Promise<ToolExecutionRecord[]> {
  const res = await pool.query<ToolExecutionRow>(
    `
    SELECT *
    FROM tool_executions
    WHERE organization_id = $1
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [organizationId, Math.max(1, Math.min(limit, 100))],
  );
  return res.rows.map(mapToolRow);
}
