import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { buildSuccessResponse } from '@orbitdesk/contracts';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';

const ReportIdParamSchema = z.object({
  reportId: z.string().uuid(),
});

const SaveReportSchema = z.object({
  title: z.string().trim().min(1).max(200),
  sourceType: z.enum(['assistant', 'workflow']).default('assistant'),
  sourceId: z.string().uuid().optional(),
  model: z.string().trim().max(120).optional(),
  summary: z.record(z.unknown()),
});

export interface ReportsRouterDeps {
  pool: Pool;
}

export function createReportsRouter(deps: ReportsRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);

  router.get('/reports', requireAuth, requirePermission('integration:read'), (req, res, next) => {
    void (async () => {
      const orgId = req.auth!.organizationId;
      const [savedRes, workflowRes] = await Promise.all([
        deps.pool.query<{
          id: string;
          source_type: 'assistant' | 'workflow';
          source_id: string | null;
          title: string;
          summary_json: Record<string, unknown>;
          model: string | null;
          created_at: Date;
        }>(
          `
          SELECT id, source_type, source_id, title, summary_json, model, created_at
          FROM saved_reports
          WHERE organization_id = $1
          ORDER BY created_at DESC
          LIMIT 50
          `,
          [orgId],
        ),
        deps.pool.query<{
          id: string;
          workflow_type: string;
          status: string;
          summary_json: Record<string, unknown>;
          latency_ms: number | null;
          created_at: Date;
        }>(
          `
          SELECT id, workflow_type, status, summary_json, latency_ms, created_at
          FROM workflow_runs
          WHERE organization_id = $1 AND summary_json IS NOT NULL
          ORDER BY created_at DESC
          LIMIT 50
          `,
          [orgId],
        ),
      ]);

      const reports = [
        ...savedRes.rows.map((r) => ({
          id: r.id,
          sourceType: r.source_type,
          sourceId: r.source_id,
          title: r.title,
          status: 'saved',
          model: r.model,
          latencyMs: null as number | null,
          summary: r.summary_json,
          deletable: true,
          createdAt: r.created_at.toISOString(),
        })),
        ...workflowRes.rows.map((w) => ({
          id: w.id,
          sourceType: 'workflow' as const,
          sourceId: w.id,
          title: w.workflow_type,
          status: w.status,
          model: typeof w.summary_json.model === 'string' ? (w.summary_json.model as string) : null,
          latencyMs: w.latency_ms,
          summary: w.summary_json,
          deletable: false,
          createdAt: w.created_at.toISOString(),
        })),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.status(200).json(buildSuccessResponse({ reports }, req.requestId));
    })().catch(next);
  });

  router.post('/reports', requireAuth, requirePermission('assistant:use'), (req, res, next) => {
    void (async () => {
      const input = SaveReportSchema.parse(req.body ?? {});
      const inserted = await deps.pool.query<{
        id: string;
        source_type: 'assistant' | 'workflow';
        source_id: string | null;
        title: string;
        summary_json: Record<string, unknown>;
        model: string | null;
        created_at: Date;
      }>(
        `
        INSERT INTO saved_reports (
          organization_id, created_by, source_type, source_id, title, summary_json, model
        )
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
        RETURNING id, source_type, source_id, title, summary_json, model, created_at
        `,
        [
          req.auth!.organizationId,
          req.auth!.userId,
          input.sourceType,
          input.sourceId ?? null,
          input.title,
          JSON.stringify(input.summary),
          input.model ?? null,
        ],
      );

      const row = inserted.rows[0]!;
      await recordAuditEvent(deps.pool, {
        organizationId: req.auth!.organizationId,
        actorUserId: req.auth!.userId,
        action: 'report.saved',
        resourceType: 'saved_report',
        resourceId: row.id,
        requestId: req.requestId,
        metadata: { sourceType: row.source_type, title: row.title },
      });

      res.status(201).json(
        buildSuccessResponse(
          {
            report: {
              id: row.id,
              sourceType: row.source_type,
              sourceId: row.source_id,
              title: row.title,
              status: 'saved',
              model: row.model,
              latencyMs: null,
              summary: row.summary_json,
              deletable: true,
              createdAt: row.created_at.toISOString(),
            },
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  router.delete(
    '/reports/:reportId',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const { reportId } = ReportIdParamSchema.parse(req.params);
        const deleted = await deps.pool.query<{ id: string }>(
          'DELETE FROM saved_reports WHERE id = $1 AND organization_id = $2 RETURNING id',
          [reportId, req.auth!.organizationId],
        );
        if (!deleted.rows[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Saved report not found');
        }
        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'report.deleted',
          resourceType: 'saved_report',
          resourceId: reportId,
          requestId: req.requestId,
        });
        res.status(200).json(buildSuccessResponse({ deleted: true, id: reportId }, req.requestId));
      })().catch(next);
    },
  );

  return router;
}
