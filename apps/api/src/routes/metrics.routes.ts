import { Router } from 'express';
import type { Pool } from 'pg';
import { buildSuccessResponse } from '@orbitdesk/contracts';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import {
  ensureOrganizationSubscription,
  getMonthlyUsageSummary,
} from '../services/billing.service.js';

export function createMetricsRouter(
  pool: Pool,
  providerMeta?: { aiProvider?: string; embeddingProvider?: string },
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(pool);

  router.get(
    '/dashboard/overview',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const orgId = req.auth!.organizationId;

        const [connRes, wfRes, pendingRes, aiPerfRes, recentWfRes, subscription, usage] =
          await Promise.all([
            pool.query<{ provider: string; status: string; count: string }>(
              `
            SELECT provider, status, COUNT(*)::text AS count
            FROM integration_connections
            WHERE organization_id = $1
            GROUP BY provider, status
            `,
              [orgId],
            ),
            pool.query<{ status: string; count: string }>(
              `
            SELECT status, COUNT(*)::text AS count
            FROM workflow_runs
            WHERE organization_id = $1
            GROUP BY status
            `,
              [orgId],
            ),
            pool.query<{ count: string }>(
              `
            SELECT COUNT(*)::text AS count
            FROM tool_executions
            WHERE organization_id = $1 AND status = 'pending_approval' AND expires_at > NOW()
            `,
              [orgId],
            ),
            pool.query<{ avg_latency: string | null; total_cost: string | null }>(
              `
            SELECT AVG(latency_ms)::text AS avg_latency, COALESCE(SUM(estimated_cost_usd), 0)::text AS total_cost
            FROM messages
            WHERE organization_id = $1 AND role = 'assistant'
            `,
              [orgId],
            ),
            pool.query<{
              id: string;
              workflow_type: string;
              status: string;
              summary_json: unknown;
              latency_ms: number | null;
              created_at: Date;
            }>(
              `
            SELECT id, workflow_type, status, summary_json, latency_ms, created_at
            FROM workflow_runs
            WHERE organization_id = $1
            ORDER BY created_at DESC
            LIMIT 5
            `,
              [orgId],
            ),
            ensureOrganizationSubscription(pool, orgId),
            getMonthlyUsageSummary(pool, orgId),
          ]);

        const wfCounts: Record<string, number> = {};
        let totalWorkflows = 0;
        for (const row of wfRes.rows) {
          const n = Number(row.count);
          wfCounts[row.status] = n;
          totalWorkflows += n;
        }
        const completedCount = wfCounts.completed ?? 0;
        const failedCount = wfCounts.failed ?? 0;

        res.status(200).json(
          buildSuccessResponse(
            {
              connections: connRes.rows.map((r) => ({
                provider: r.provider,
                status: r.status,
                count: Number(r.count),
              })),
              workflows: {
                total: totalWorkflows,
                completed: completedCount,
                failed: failedCount,
                awaitingApproval: wfCounts.awaiting_approval ?? 0,
                cancelled: wfCounts.cancelled ?? 0,
                completionRate:
                  totalWorkflows > 0 ? Number((completedCount / totalWorkflows).toFixed(2)) : 0,
                failureRate:
                  totalWorkflows > 0 ? Number((failedCount / totalWorkflows).toFixed(2)) : 0,
              },
              pendingApprovals: Number(pendingRes.rows[0]?.count ?? '0'),
              aiMetrics: {
                avgLatencyMs: Math.round(Number(aiPerfRes.rows[0]?.avg_latency ?? '0')),
                estimatedCostUsd: Number(aiPerfRes.rows[0]?.total_cost ?? '0'),
                monthlyAiRequests: usage.aiRequests,
                monthlyAiLimit: subscription.limits.aiRequestsPerMonth,
                planCode: subscription.planCode,
                ...(providerMeta?.aiProvider ? { aiProvider: providerMeta.aiProvider } : {}),
                ...(providerMeta?.embeddingProvider
                  ? { embeddingProvider: providerMeta.embeddingProvider }
                  : {}),
              },
              recentWorkflows: recentWfRes.rows.map((w) => ({
                id: w.id,
                workflowType: w.workflow_type,
                status: w.status,
                summary: w.summary_json,
                latencyMs: w.latency_ms,
                createdAt: w.created_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  return router;
}
