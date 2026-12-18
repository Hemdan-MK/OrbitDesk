import { Router } from 'express';
import { buildSchema, graphql } from 'graphql';
import type { Pool } from 'pg';
import { z } from 'zod';
import { buildSuccessResponse } from '@orbitdesk/contracts';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import {
  ensureOrganizationSubscription,
  getMonthlyUsageSummary,
} from '../services/billing.service.js';

const GraphqlBodySchema = z.object({
  query: z.string().trim().min(1).max(16_384),
  variables: z.record(z.unknown()).optional(),
  operationName: z.string().max(120).optional(),
});

const ORBITDESK_GRAPHQL_SCHEMA = buildSchema(`
  type Viewer {
    userId: ID!
    email: String!
    role: String!
    organizationId: ID!
  }

  type ConnectionSummary {
    id: ID!
    provider: String!
    displayName: String!
    status: String!
    lastSyncedAt: String
  }

  type ProviderCount {
    provider: String!
    items: Int!
    chunks: Int!
  }

  type WorkflowItem {
    id: ID!
    workflowType: String!
    status: String!
    latencyMs: Int
    createdAt: String!
  }

  type ApprovalItem {
    id: ID!
    toolName: String!
    status: String!
    expiresAt: String!
    createdAt: String!
  }

  type ReportItem {
    id: ID!
    sourceType: String!
    title: String!
    status: String!
    model: String
    createdAt: String!
  }

  type WorkspaceOverview {
    planCode: String!
    monthlyAiRequests: Int!
    monthlyAiLimit: Int!
    workflowRuns: Int!
    pendingApprovals: Int!
    activeConnections: Int!
  }

  type KnowledgeStatusSummary {
    totalItems: Int!
    totalChunks: Int!
    providers: [ProviderCount!]!
  }

  type Query {
    viewer: Viewer!
    overview: WorkspaceOverview!
    connections: [ConnectionSummary!]!
    workflows(limit: Int): [WorkflowItem!]!
    approvals(limit: Int): [ApprovalItem!]!
    reports(limit: Int): [ReportItem!]!
    knowledgeStatus: KnowledgeStatusSummary!
  }
`);

export interface GraphqlRouterDeps {
  pool: Pool;
}

export function createGraphqlRouter(deps: GraphqlRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);

  router.post('/graphql', requireAuth, requirePermission('integration:read'), (req, res, next) => {
    void (async () => {
      const parsed = GraphqlBodySchema.parse(req.body ?? {});
      const auth = req.auth!;
      const orgId = auth.organizationId;

      const rootValue = {
        viewer: () => ({
          userId: auth.userId,
          email: auth.email,
          role: auth.role,
          organizationId: orgId,
        }),

        overview: async () => {
          const [sub, usage, pendingRes, connRes] = await Promise.all([
            ensureOrganizationSubscription(deps.pool, orgId),
            getMonthlyUsageSummary(deps.pool, orgId),
            deps.pool.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM tool_executions WHERE organization_id = $1 AND status = 'pending_approval'`,
              [orgId],
            ),
            deps.pool.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM integration_connections WHERE organization_id = $1 AND status = 'active'`,
              [orgId],
            ),
          ]);
          return {
            planCode: sub.planCode,
            monthlyAiRequests: usage.aiRequests,
            monthlyAiLimit: sub.limits.aiRequestsPerMonth,
            workflowRuns: usage.workflowRuns,
            pendingApprovals: Number(pendingRes.rows[0]?.count ?? '0'),
            activeConnections: Number(connRes.rows[0]?.count ?? '0'),
          };
        },

        connections: async () => {
          const rows = await deps.pool.query<{
            id: string;
            provider: string;
            display_name: string;
            status: string;
            last_synced_at: Date | null;
          }>(
            `SELECT id, provider, display_name, status, last_synced_at FROM integration_connections WHERE organization_id = $1 ORDER BY created_at DESC`,
            [orgId],
          );
          return rows.rows.map((c) => ({
            id: c.id,
            provider: c.provider,
            displayName: c.display_name,
            status: c.status,
            lastSyncedAt: c.last_synced_at ? c.last_synced_at.toISOString() : null,
          }));
        },

        workflows: async ({ limit }: { limit?: number }) => {
          const capped = Math.max(1, Math.min(limit ?? 20, 50));
          const rows = await deps.pool.query<{
            id: string;
            workflow_type: string;
            status: string;
            latency_ms: number | null;
            created_at: Date;
          }>(
            `SELECT id, workflow_type, status, latency_ms, created_at FROM workflow_runs WHERE organization_id = $1 ORDER BY created_at DESC LIMIT $2`,
            [orgId, capped],
          );
          return rows.rows.map((w) => ({
            id: w.id,
            workflowType: w.workflow_type,
            status: w.status,
            latencyMs: w.latency_ms,
            createdAt: w.created_at.toISOString(),
          }));
        },

        approvals: async ({ limit }: { limit?: number }) => {
          const capped = Math.max(1, Math.min(limit ?? 20, 50));
          const rows = await deps.pool.query<{
            id: string;
            tool_name: string;
            status: string;
            expires_at: Date;
            created_at: Date;
          }>(
            `SELECT id, tool_name, status, expires_at, created_at FROM tool_executions WHERE organization_id = $1 ORDER BY created_at DESC LIMIT $2`,
            [orgId, capped],
          );
          return rows.rows.map((t) => ({
            id: t.id,
            toolName: t.tool_name,
            status: t.status,
            expiresAt: t.expires_at.toISOString(),
            createdAt: t.created_at.toISOString(),
          }));
        },

        reports: async ({ limit }: { limit?: number }) => {
          const capped = Math.max(1, Math.min(limit ?? 20, 50));
          const [savedRes, wfRes] = await Promise.all([
            deps.pool.query<{
              id: string;
              source_type: string;
              title: string;
              model: string | null;
              created_at: Date;
            }>(
              `SELECT id, source_type, title, model, created_at FROM saved_reports WHERE organization_id = $1 ORDER BY created_at DESC LIMIT $2`,
              [orgId, capped],
            ),
            deps.pool.query<{
              id: string;
              workflow_type: string;
              status: string;
              summary_json: Record<string, unknown>;
              created_at: Date;
            }>(
              `SELECT id, workflow_type, status, summary_json, created_at FROM workflow_runs WHERE organization_id = $1 AND summary_json IS NOT NULL ORDER BY created_at DESC LIMIT $2`,
              [orgId, capped],
            ),
          ]);
          return [
            ...savedRes.rows.map((r) => ({
              id: r.id,
              sourceType: r.source_type,
              title: r.title,
              status: 'saved',
              model: r.model,
              createdAt: r.created_at.toISOString(),
            })),
            ...wfRes.rows.map((w) => ({
              id: w.id,
              sourceType: 'workflow',
              title: w.workflow_type,
              status: w.status,
              model: typeof w.summary_json.model === 'string' ? w.summary_json.model : null,
              createdAt: w.created_at.toISOString(),
            })),
          ]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, capped);
        },

        knowledgeStatus: async () => {
          const [itemsRes, chunksRes] = await Promise.all([
            deps.pool.query<{ provider: string; count: string }>(
              `SELECT provider, COUNT(*)::text AS count FROM external_items WHERE organization_id = $1 GROUP BY provider`,
              [orgId],
            ),
            deps.pool.query<{ provider: string; count: string }>(
              `SELECT provider, COUNT(*)::text AS count FROM knowledge_chunks WHERE organization_id = $1 GROUP BY provider`,
              [orgId],
            ),
          ]);
          const itemMap = new Map(itemsRes.rows.map((r) => [r.provider, Number(r.count)]));
          const chunkMap = new Map(chunksRes.rows.map((r) => [r.provider, Number(r.count)]));
          const providers = (['jira', 'slack', 'google_drive', 'github'] as const).map(
            (provider) => ({
              provider,
              items: itemMap.get(provider) ?? 0,
              chunks: chunkMap.get(provider) ?? 0,
            }),
          );
          return {
            totalItems: providers.reduce((s, p) => s + p.items, 0),
            totalChunks: providers.reduce((s, p) => s + p.chunks, 0),
            providers,
          };
        },
      };

      const result = await graphql({
        schema: ORBITDESK_GRAPHQL_SCHEMA,
        source: parsed.query,
        rootValue,
        variableValues: parsed.variables,
        operationName: parsed.operationName,
      });

      if (result.errors && result.errors.length > 0 && !result.data) {
        throw new AppError(400, 'VALIDATION_ERROR', result.errors[0]!.message);
      }

      res.status(200).json(buildSuccessResponse(result, req.requestId));
    })().catch(next);
  });

  return router;
}
