import { Router, type Request } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { buildSuccessResponse } from '@orbitdesk/contracts';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';
import {
  ensureOrganizationSubscription,
  getMonthlyUsageSummary,
  processBillingWebhook,
  verifyStripeStyleWebhook,
} from '../services/billing.service.js';

const CheckoutRequestSchema = z.object({
  planCode: z.enum(['free', 'pro']).default('pro'),
});

const WebhookPayloadSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'checkout.session.completed',
    'invoice.paid',
    'invoice.payment_failed',
    'customer.subscription.deleted',
  ]),
  data: z.object({
    organizationId: z.string().uuid(),
    planCode: z.enum(['free', 'pro']).optional(),
    providerCustomerId: z.string().optional(),
    providerSubscriptionId: z.string().optional(),
  }),
});

export interface BillingRouterDeps {
  pool: Pool;
  webhookSecret: string;
}

export function createBillingRouter(deps: BillingRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);

  router.get(
    '/billing/subscription',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const subscription = await ensureOrganizationSubscription(
          deps.pool,
          req.auth!.organizationId,
        );
        res.status(200).json(buildSuccessResponse({ subscription }, req.requestId));
      })().catch(next);
    },
  );

  router.get(
    '/billing/usage',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const [subscription, usage] = await Promise.all([
          ensureOrganizationSubscription(deps.pool, req.auth!.organizationId),
          getMonthlyUsageSummary(deps.pool, req.auth!.organizationId),
        ]);
        res.status(200).json(
          buildSuccessResponse(
            {
              planCode: subscription.planCode,
              limits: subscription.limits,
              usage,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/billing/checkout',
    requireAuth,
    requirePermission('billing:manage'),
    (req, res, next) => {
      void (async () => {
        const input = CheckoutRequestSchema.parse(req.body ?? {});
        const subscription = await ensureOrganizationSubscription(
          deps.pool,
          req.auth!.organizationId,
        );

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'billing.checkout_initiated',
          resourceType: 'subscription',
          resourceId: subscription.subscriptionId,
          requestId: req.requestId,
          metadata: { targetPlan: input.planCode },
        });

        // Checkout URL only initiates payment; subscription upgrade awaits signed webhook confirmation.
        res.status(200).json(
          buildSuccessResponse(
            {
              checkoutSessionId: `cs_test_${req.requestId}`,
              targetPlanCode: input.planCode,
              status: 'awaiting_webhook_confirmation',
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/billing/cancel',
    requireAuth,
    requirePermission('billing:manage'),
    (req, res, next) => {
      void (async () => {
        const sub = await ensureOrganizationSubscription(deps.pool, req.auth!.organizationId);
        await deps.pool.query(
          `
          UPDATE subscriptions
          SET cancel_at_period_end = TRUE, updated_at = NOW()
          WHERE id = $1
          `,
          [sub.subscriptionId],
        );

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'billing.cancel_requested',
          resourceType: 'subscription',
          resourceId: sub.subscriptionId,
          requestId: req.requestId,
        });

        res.status(200).json(buildSuccessResponse({ cancelAtPeriodEnd: true }, req.requestId));
      })().catch(next);
    },
  );

  router.post('/webhooks/:provider', (req, res, next) => {
    void (async () => {
      const provider = z.enum(['stripe', 'stripe_test']).parse(req.params.provider);
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!rawBody) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Missing raw webhook payload');
      }

      const sigHeader = req.headers['stripe-signature'];
      const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;

      if (!verifyStripeStyleWebhook(rawBody, signature, deps.webhookSecret)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid billing webhook signature');
      }

      const payload = WebhookPayloadSchema.parse(req.body);
      const result = await processBillingWebhook(deps.pool, {
        provider,
        providerEventId: payload.id,
        eventType: payload.type,
        rawBody,
        data: payload.data,
        requestId: req.requestId,
      });

      res.status(200).json(buildSuccessResponse(result, req.requestId));
    })().catch(next);
  });

  return router;
}
