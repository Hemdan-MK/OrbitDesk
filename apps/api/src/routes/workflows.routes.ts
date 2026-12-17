import { Router } from 'express';
import type { Queue } from 'bullmq';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  executeJiraTriageWorkflow,
  type JiraTriageJobPayload,
  type LlmProvider,
} from '@orbitdesk/ai';
import { StartJiraTriageWorkflowRequestSchema, buildSuccessResponse } from '@orbitdesk/contracts';
import type { EmbeddingProvider } from '@orbitdesk/integrations';
import type { AppLogger } from '@orbitdesk/observability';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';
import { assertWithinAiQuota, recordUsageEvent } from '../services/billing.service.js';

const RunIdParamSchema = z.object({
  runId: z.string().uuid(),
});

const ExtendedStartSchema = StartJiraTriageWorkflowRequestSchema.extend({
  simulateStep2FailureOnce: z.boolean().optional(),
});

export interface WorkflowsRouterDeps {
  pool: Pool;
  logger: AppLogger;
  encryptionMasterKey: string;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LlmProvider;
  workflowQueue?: Pick<Queue<JiraTriageJobPayload>, 'add'>;
  allowPrivateForTest?: boolean;
}

export function createWorkflowsRouter(deps: WorkflowsRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);

  router.post(
    '/workflows/jira-triage',
    requireAuth,
    requirePermission('workflow:run'),
    (req, res, next) => {
      void (async () => {
        const input = ExtendedStartSchema.parse(req.body ?? {});
        const auth = req.auth!;

        await assertWithinAiQuota(deps.pool, auth.organizationId);

        const runRes = await deps.pool.query<{ id: string; status: string; created_at: Date }>(
          `
          INSERT INTO workflow_runs (organization_id, created_by, workflow_type, status, input_json)
          VALUES ($1, $2, 'jira_triage_and_followup', 'queued', $3::jsonb)
          RETURNING id, status, created_at
          `,
          [auth.organizationId, auth.userId, JSON.stringify(input)],
        );
        const run = runRes.rows[0]!;

        await recordAuditEvent(deps.pool, {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'workflow.started',
          resourceType: 'workflow_run',
          resourceId: run.id,
          requestId: req.requestId,
          metadata: { workflowType: 'jira_triage_and_followup' },
        });

        await Promise.all([
          recordUsageEvent(deps.pool, {
            organizationId: auth.organizationId,
            userId: auth.userId,
            usageType: 'workflow_run',
            quantity: 1,
            unit: 'run',
            requestId: req.requestId,
          }),
          recordUsageEvent(deps.pool, {
            organizationId: auth.organizationId,
            userId: auth.userId,
            usageType: 'ai_request',
            quantity: 1,
            unit: 'request',
            requestId: req.requestId,
          }),
        ]);

        const jobPayload: JiraTriageJobPayload = {
          workflowRunId: run.id,
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          requestId: req.requestId,
        };

        if (deps.workflowQueue) {
          await deps.workflowQueue.add('jira-triage', jobPayload, {
            jobId: `wf-${run.id}-init`,
            removeOnComplete: 100,
            removeOnFail: 100,
          });
          res.status(202).json(
            buildSuccessResponse(
              {
                workflowRun: {
                  id: run.id,
                  status: 'queued',
                  workflowType: 'jira_triage_and_followup',
                  createdAt: run.created_at.toISOString(),
                },
              },
              req.requestId,
            ),
          );
          return;
        }

        const outcome = await executeJiraTriageWorkflow(
          {
            pool: deps.pool,
            encryptionMasterKey: deps.encryptionMasterKey,
            embeddingProvider: deps.embeddingProvider,
            llmProvider: deps.llmProvider,
            logger: deps.logger,
            allowPrivateForTest: deps.allowPrivateForTest,
          },
          jobPayload,
        );

        res.status(201).json(
          buildSuccessResponse(
            {
              workflowRun: {
                id: run.id,
                status: outcome.status,
                workflowType: 'jira_triage_and_followup',
                createdAt: run.created_at.toISOString(),
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get('/workflows', requireAuth, requirePermission('integration:read'), (req, res, next) => {
    void (async () => {
      const result = await deps.pool.query<{
        id: string;
        workflow_type: string;
        status: string;
        error_message: string | null;
        latency_ms: number | null;
        created_at: Date;
        completed_at: Date | null;
      }>(
        `
        SELECT id, workflow_type, status, error_message, latency_ms, created_at, completed_at
        FROM workflow_runs
        WHERE organization_id = $1
        ORDER BY created_at DESC
        LIMIT 50
        `,
        [req.auth!.organizationId],
      );

      res.status(200).json(
        buildSuccessResponse(
          {
            workflows: result.rows.map((r) => ({
              id: r.id,
              workflowType: r.workflow_type,
              status: r.status,
              errorMessage: r.error_message,
              latencyMs: r.latency_ms,
              createdAt: r.created_at.toISOString(),
              completedAt: r.completed_at ? r.completed_at.toISOString() : null,
            })),
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  router.get(
    '/workflows/:runId',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { runId } = RunIdParamSchema.parse(req.params);
        const runRes = await deps.pool.query<{
          id: string;
          workflow_type: string;
          status: string;
          input_json: unknown;
          summary_json: unknown;
          error_message: string | null;
          latency_ms: number | null;
          cancelled_at: Date | null;
          created_at: Date;
          completed_at: Date | null;
        }>(
          `
          SELECT id, workflow_type, status, input_json, summary_json, error_message,
                 latency_ms, cancelled_at, created_at, completed_at
          FROM workflow_runs
          WHERE id = $1 AND organization_id = $2
          LIMIT 1
          `,
          [runId, req.auth!.organizationId],
        );

        const run = runRes.rows[0];
        if (!run) {
          throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
        }

        const stepsRes = await deps.pool.query<{
          step_name: string;
          step_order: number;
          status: string;
          output_json: unknown;
          error_message: string | null;
          attempts: number;
        }>(
          `
          SELECT step_name, step_order, status, output_json, error_message, attempts
          FROM workflow_steps
          WHERE workflow_run_id = $1 AND organization_id = $2
          ORDER BY step_order ASC
          `,
          [run.id, req.auth!.organizationId],
        );

        const execRes = await deps.pool.query<{
          id: string;
          tool_name: string;
          input_json: unknown;
          output_json: unknown;
          status: string;
          confirmation_status: string;
          expires_at: Date;
        }>(
          `
          SELECT id, tool_name, input_json, output_json, status, confirmation_status, expires_at
          FROM tool_executions
          WHERE workflow_run_id = $1 AND organization_id = $2
          ORDER BY created_at ASC
          `,
          [run.id, req.auth!.organizationId],
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              workflowRun: {
                id: run.id,
                workflowType: run.workflow_type,
                status: run.status,
                input: run.input_json,
                summary: run.summary_json,
                errorMessage: run.error_message,
                latencyMs: run.latency_ms,
                cancelledAt: run.cancelled_at ? run.cancelled_at.toISOString() : null,
                createdAt: run.created_at.toISOString(),
                completedAt: run.completed_at ? run.completed_at.toISOString() : null,
              },
              steps: stepsRes.rows.map((s) => ({
                stepName: s.step_name,
                stepOrder: s.step_order,
                status: s.status,
                output: s.output_json,
                errorMessage: s.error_message,
                attempts: s.attempts,
              })),
              toolExecutions: execRes.rows.map((t) => ({
                id: t.id,
                toolName: t.tool_name,
                input: t.input_json,
                output: t.output_json,
                status: t.status,
                confirmationStatus: t.confirmation_status,
                expiresAt: t.expires_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/workflows/:runId/resume',
    requireAuth,
    requirePermission('workflow:run'),
    (req, res, next) => {
      void (async () => {
        const { runId } = RunIdParamSchema.parse(req.params);
        const auth = req.auth!;

        const runCheck = await deps.pool.query<{ id: string; status: string }>(
          'SELECT id, status FROM workflow_runs WHERE id = $1 AND organization_id = $2 LIMIT 1',
          [runId, auth.organizationId],
        );
        const found = runCheck.rows[0];
        if (!found) {
          throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
        }
        if (found.status === 'cancelled') {
          throw new AppError(409, 'CONFLICT', 'Cannot resume a cancelled workflow run');
        }

        const jobPayload: JiraTriageJobPayload = {
          workflowRunId: runId,
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          requestId: req.requestId,
        };

        if (deps.workflowQueue) {
          await deps.workflowQueue.add('jira-triage-resume', jobPayload, {
            jobId: `wf-${runId}-resume-${Date.now()}`,
            removeOnComplete: 100,
            removeOnFail: 100,
          });
          res
            .status(202)
            .json(buildSuccessResponse({ workflowRunId: runId, status: 'queued' }, req.requestId));
          return;
        }

        const outcome = await executeJiraTriageWorkflow(
          {
            pool: deps.pool,
            encryptionMasterKey: deps.encryptionMasterKey,
            embeddingProvider: deps.embeddingProvider,
            llmProvider: deps.llmProvider,
            logger: deps.logger,
            allowPrivateForTest: deps.allowPrivateForTest,
          },
          jobPayload,
        );
        res
          .status(200)
          .json(
            buildSuccessResponse({ workflowRunId: runId, status: outcome.status }, req.requestId),
          );
      })().catch(next);
    },
  );

  router.post(
    '/workflows/:runId/cancel',
    requireAuth,
    requirePermission('workflow:run'),
    (req, res, next) => {
      void (async () => {
        const { runId } = RunIdParamSchema.parse(req.params);
        const auth = req.auth!;

        const updated = await deps.pool.query<{ id: string; status: string }>(
          `
          UPDATE workflow_runs
          SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND organization_id = $2 AND status NOT IN ('completed', 'cancelled')
          RETURNING id, status
          `,
          [runId, auth.organizationId],
        );

        if (!updated.rows[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Active workflow run not found');
        }

        await deps.pool.query(
          `
          UPDATE tool_executions
          SET status = 'rejected', confirmation_status = 'rejected', error_message = 'Workflow cancelled'
          WHERE workflow_run_id = $1 AND organization_id = $2 AND status = 'pending_approval'
          `,
          [runId, auth.organizationId],
        );

        await recordAuditEvent(deps.pool, {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'workflow.cancelled',
          resourceType: 'workflow_run',
          resourceId: runId,
          requestId: req.requestId,
        });

        res
          .status(200)
          .json(buildSuccessResponse({ workflowRunId: runId, status: 'cancelled' }, req.requestId));
      })().catch(next);
    },
  );

  return router;
}
