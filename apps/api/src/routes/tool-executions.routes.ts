import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { McpServerDispatcher, type ToolRegistry } from '@orbitdesk/ai';
import { ProposeToolExecutionRequestSchema, buildSuccessResponse } from '@orbitdesk/contracts';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import {
  confirmToolExecution,
  listToolExecutions,
  proposeToolExecution,
  rejectToolExecution,
} from '../services/tool-execution.service.js';

const ExecutionIdParamSchema = z.object({
  executionId: z.string().uuid(),
});

export interface ToolExecutionsRouterDeps {
  pool: Pool;
  registry: ToolRegistry;
}

const ExtendedProposeSchema = ProposeToolExecutionRequestSchema.extend({
  expiresInSeconds: z.coerce.number().int().min(1).max(604_800).optional(),
});

export function createToolExecutionsRouter(deps: ToolExecutionsRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);
  const mcpDispatcher = new McpServerDispatcher(deps.registry);

  router.get(
    '/tool-executions',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const executions = await listToolExecutions(deps.pool, req.auth!.organizationId);
        res.status(200).json(buildSuccessResponse({ executions }, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/tool-executions',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const input = ExtendedProposeSchema.parse(req.body);
        const auth = req.auth!;
        const execution = await proposeToolExecution(deps.pool, deps.registry, {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          role: auth.role,
          requestId: req.requestId,
          toolName: input.toolName,
          input: input.input,
          idempotencyKey: input.idempotencyKey,
          conversationId: input.conversationId,
          workflowRunId: input.workflowRunId,
          expiresInSeconds: input.expiresInSeconds,
        });

        res.status(201).json(buildSuccessResponse({ execution }, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/tool-executions/:executionId/confirm',
    requireAuth,
    requirePermission('workflow:approve'),
    (req, res, next) => {
      void (async () => {
        const { executionId } = ExecutionIdParamSchema.parse(req.params);
        const auth = req.auth!;
        const result = await confirmToolExecution(deps.pool, deps.registry, {
          executionId,
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          role: auth.role,
          requestId: req.requestId,
        });

        res.status(200).json(buildSuccessResponse(result, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/tool-executions/:executionId/reject',
    requireAuth,
    requirePermission('workflow:approve'),
    (req, res, next) => {
      void (async () => {
        const { executionId } = ExecutionIdParamSchema.parse(req.params);
        const auth = req.auth!;
        const execution = await rejectToolExecution(deps.pool, {
          executionId,
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          role: auth.role,
          requestId: req.requestId,
        });

        res.status(200).json(buildSuccessResponse({ execution }, req.requestId));
      })().catch(next);
    },
  );

  router.post('/mcp', requireAuth, requirePermission('assistant:use'), (req, res, next) => {
    void (async () => {
      const auth = req.auth!;
      // Direct MCP calls never bypass human confirmation for write tools.
      const rpcResponse = await mcpDispatcher.handle(req.body, {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        role: auth.role,
        requestId: req.requestId,
        confirmed: false,
      });
      res.status(200).json(rpcResponse);
    })().catch(next);
  });

  return router;
}
