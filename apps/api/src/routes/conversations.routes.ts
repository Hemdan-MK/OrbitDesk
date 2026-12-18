import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { analyzeAndRespond, type LlmProvider } from '@orbitdesk/ai';
import {
  CreateConversationRequestSchema,
  SendMessageRequestSchema,
  buildSuccessResponse,
} from '@orbitdesk/contracts';
import {
  buildUserPrincipals,
  retrieveAuthorizedContext,
  type EmbeddingProvider,
} from '@orbitdesk/integrations';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';
import { assertWithinAiQuota, recordUsageEvent } from '../services/billing.service.js';

const ConversationIdParamSchema = z.object({
  conversationId: z.string().uuid(),
});

export interface ConversationsRouterDeps {
  pool: Pool;
  llmProvider: LlmProvider;
  embeddingProvider: EmbeddingProvider;
}

export function createConversationsRouter(deps: ConversationsRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);

  router.post(
    '/conversations',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const input = CreateConversationRequestSchema.parse(req.body ?? {});
        const result = await deps.pool.query<{
          id: string;
          title: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `
          INSERT INTO conversations (organization_id, user_id, title)
          VALUES ($1, $2, $3)
          RETURNING id, title, created_at, updated_at
          `,
          [req.auth!.organizationId, req.auth!.userId, input.title],
        );
        const conv = result.rows[0]!;
        res.status(201).json(
          buildSuccessResponse(
            {
              conversation: {
                id: conv.id,
                title: conv.title,
                createdAt: conv.created_at.toISOString(),
                updatedAt: conv.updated_at.toISOString(),
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get(
    '/conversations',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const result = await deps.pool.query<{
          id: string;
          title: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `
          SELECT id, title, created_at, updated_at
          FROM conversations
          WHERE organization_id = $1 AND user_id = $2
          ORDER BY updated_at DESC
          LIMIT 50
          `,
          [req.auth!.organizationId, req.auth!.userId],
        );
        res.status(200).json(
          buildSuccessResponse(
            {
              conversations: result.rows.map((row) => ({
                id: row.id,
                title: row.title,
                createdAt: row.created_at.toISOString(),
                updatedAt: row.updated_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get(
    '/conversations/:conversationId',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const { conversationId } = ConversationIdParamSchema.parse(req.params);
        const convResult = await deps.pool.query<{
          id: string;
          title: string;
          created_at: Date;
        }>(
          `
          SELECT id, title, created_at
          FROM conversations
          WHERE id = $1 AND organization_id = $2 AND user_id = $3
          LIMIT 1
          `,
          [conversationId, req.auth!.organizationId, req.auth!.userId],
        );

        const conv = convResult.rows[0];
        if (!conv) {
          throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
        }

        const msgResult = await deps.pool.query<{
          id: string;
          role: string;
          content: string;
          citations_json: unknown[];
          abstained: boolean;
          model: string | null;
          created_at: Date;
        }>(
          `
          SELECT id, role, content, citations_json, abstained, model, created_at
          FROM messages
          WHERE conversation_id = $1 AND organization_id = $2
          ORDER BY created_at ASC
          `,
          [conversationId, req.auth!.organizationId],
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              conversation: {
                id: conv.id,
                title: conv.title,
                createdAt: conv.created_at.toISOString(),
              },
              messages: msgResult.rows.map((m) => ({
                id: m.id,
                role: m.role,
                content: m.content,
                citations: m.citations_json,
                abstained: m.abstained,
                model: m.model,
                createdAt: m.created_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/conversations/:conversationId/messages',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const { conversationId } = ConversationIdParamSchema.parse(req.params);
        const input = SendMessageRequestSchema.parse(req.body);
        const auth = req.auth!;

        const convCheck = await deps.pool.query<{ id: string }>(
          `
          SELECT id
          FROM conversations
          WHERE id = $1 AND organization_id = $2 AND user_id = $3
          LIMIT 1
          `,
          [conversationId, auth.organizationId, auth.userId],
        );
        if (!convCheck.rows[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
        }

        await assertWithinAiQuota(deps.pool, auth.organizationId);

        const principals = buildUserPrincipals({
          organizationId: auth.organizationId,
          userId: auth.userId,
          email: auth.email,
          role: auth.role,
        });

        const [queryEmbedding] = await deps.embeddingProvider.embed([input.content], {
          taskType: 'RETRIEVAL_QUERY',
        });
        const passages = await retrieveAuthorizedContext(deps.pool, {
          organizationId: auth.organizationId,
          userPrincipals: principals,
          query: input.content,
          queryEmbedding: queryEmbedding ?? [],
          providers: input.providers,
          limit: 8,
        });

        const aiResult = await analyzeAndRespond({
          question: input.content,
          passages,
          provider: deps.llmProvider,
        });

        const client = await deps.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `
            INSERT INTO messages (organization_id, conversation_id, role, content)
            VALUES ($1, $2, 'user', $3)
            `,
            [auth.organizationId, conversationId, input.content],
          );

          const assistantMsgRes = await client.query<{ id: string; created_at: Date }>(
            `
            INSERT INTO messages (
              organization_id,
              conversation_id,
              role,
              content,
              citations_json,
              abstained,
              model,
              token_input,
              token_output,
              latency_ms,
              estimated_cost_usd
            )
            VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5, $6, $7, $8, $9, $10)
            RETURNING id, created_at
            `,
            [
              auth.organizationId,
              conversationId,
              aiResult.answer,
              JSON.stringify(aiResult.citations),
              aiResult.abstained,
              aiResult.model,
              aiResult.tokenInput,
              aiResult.tokenOutput,
              aiResult.latencyMs,
              aiResult.estimatedCostUsd,
            ],
          );

          await client.query('UPDATE conversations SET updated_at = NOW() WHERE id = $1', [
            conversationId,
          ]);

          await recordAuditEvent(client, {
            organizationId: auth.organizationId,
            actorUserId: auth.userId,
            action: 'assistant.message',
            resourceType: 'conversation',
            resourceId: conversationId,
            requestId: req.requestId,
            metadata: {
              abstained: aiResult.abstained,
              citationCount: aiResult.citations.length,
              model: aiResult.model,
            },
          });

          await client.query('COMMIT');

          await Promise.all([
            recordUsageEvent(deps.pool, {
              organizationId: auth.organizationId,
              userId: auth.userId,
              usageType: 'ai_request',
              quantity: 1,
              unit: 'request',
              model: aiResult.model,
              requestId: req.requestId,
            }),
            recordUsageEvent(deps.pool, {
              organizationId: auth.organizationId,
              userId: auth.userId,
              usageType: 'tokens_input',
              quantity: aiResult.tokenInput,
              unit: 'token',
              model: aiResult.model,
              requestId: req.requestId,
            }),
            recordUsageEvent(deps.pool, {
              organizationId: auth.organizationId,
              userId: auth.userId,
              usageType: 'tokens_output',
              quantity: aiResult.tokenOutput,
              unit: 'token',
              model: aiResult.model,
              requestId: req.requestId,
            }),
          ]);

          const msgRow = assistantMsgRes.rows[0]!;
          res.status(201).json(
            buildSuccessResponse(
              {
                message: {
                  id: msgRow.id,
                  role: 'assistant',
                  content: aiResult.answer,
                  recurringThemes: aiResult.recurringThemes,
                  verifiedFacts: aiResult.verifiedFacts,
                  inferences: aiResult.inferences,
                  recommendations: aiResult.recommendations,
                  unknowns: aiResult.unknowns,
                  citations: aiResult.citations,
                  proposedActions: aiResult.proposedActions,
                  abstained: aiResult.abstained,
                  model: aiResult.model,
                  tokenInput: aiResult.tokenInput,
                  tokenOutput: aiResult.tokenOutput,
                  latencyMs: aiResult.latencyMs,
                  estimatedCostUsd: aiResult.estimatedCostUsd,
                  createdAt: msgRow.created_at.toISOString(),
                },
              },
              req.requestId,
            ),
          );
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      })().catch(next);
    },
  );

  return router;
}
