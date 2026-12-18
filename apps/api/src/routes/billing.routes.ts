import { Router, type Request } from 'express';
import Stripe from 'stripe';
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
  signStripeStyleWebhook,
  verifyStripeStyleWebhook,
} from '../services/billing.service.js';

const CheckoutRequestSchema = z.object({
  planCode: z.enum(['free', 'pro']).default('pro'),
});

const CompleteTestCheckoutSchema = z.object({
  checkoutSessionId: z.string().trim().min(1).max(160),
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
  paymentProvider?: string;
  nodeEnv?: string;
  paymentApiKey?: string;
  stripePublishableKey?: string;
  stripeProPriceId?: string;
  webOrigin?: string;
}

export function createBillingRouter(deps: BillingRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);
  const paymentProvider = deps.paymentProvider ?? 'stripe_test';
  const nodeEnv = deps.nodeEnv ?? 'development';
  const hasRealStripeKey = Boolean(
    deps.paymentApiKey &&
    (deps.paymentApiKey.startsWith('sk_test_') || deps.paymentApiKey.startsWith('sk_live_')),
  );
  const stripeClient = hasRealStripeKey ? new Stripe(deps.paymentApiKey!) : null;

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

        // Checkout session only initiates payment; subscription upgrade awaits signed webhook confirmation.
        if (stripeClient && input.planCode === 'pro') {
          const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = deps.stripeProPriceId
            ? { price: deps.stripeProPriceId, quantity: 1 }
            : {
                price_data: {
                  currency: 'usd',
                  product_data: {
                    name: 'OrbitDesk Pro',
                    description: 'Enterprise Gemini RAG, workflows, and auto-sync quotas',
                  },
                  unit_amount: 4900,
                  recurring: { interval: 'month' },
                },
                quantity: 1,
              };

          const returnOrigin = (deps.webOrigin ?? 'http://localhost:5173').replace(/\/+$/, '');
          const session = await stripeClient.checkout.sessions.create({
            ui_mode: 'embedded',
            mode: 'subscription',
            line_items: [lineItem],
            return_url: `${returnOrigin}/billing?session_id={CHECKOUT_SESSION_ID}`,
            metadata: {
              organizationId: req.auth!.organizationId,
              planCode: input.planCode,
            },
          });

          res.status(200).json(
            buildSuccessResponse(
              {
                checkoutSessionId: session.id,
                clientSecret: session.client_secret,
                publishableKey: deps.stripePublishableKey ?? '',
                mode: 'stripe_embedded',
                targetPlanCode: input.planCode,
                status: 'awaiting_webhook_confirmation',
                paymentProvider,
              },
              req.requestId,
            ),
          );
          return;
        }

        res.status(200).json(
          buildSuccessResponse(
            {
              checkoutSessionId: `cs_test_${req.requestId}`,
              clientSecret: null,
              publishableKey: null,
              mode: 'stripe_test_embedded',
              targetPlanCode: input.planCode,
              status: 'awaiting_webhook_confirmation',
              paymentProvider,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get(
    '/billing/checkout/session-status',
    requireAuth,
    requirePermission('billing:manage'),
    (req, res, next) => {
      void (async () => {
        const sessionId = z.string().trim().min(1).parse(req.query.session_id);
        if (!stripeClient) {
          res
            .status(200)
            .json(
              buildSuccessResponse(
                { status: 'open', paymentStatus: 'unpaid', sessionId },
                req.requestId,
              ),
            );
          return;
        }
        const session = await stripeClient.checkout.sessions.retrieve(sessionId);
        res.status(200).json(
          buildSuccessResponse(
            {
              sessionId: session.id,
              status: session.status,
              paymentStatus: session.payment_status,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/billing/checkout/complete-test',
    requireAuth,
    requirePermission('billing:manage'),
    (req, res, next) => {
      void (async () => {
        if (nodeEnv === 'production' || paymentProvider !== 'stripe_test') {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Interactive test checkout completion is only available in non-production stripe_test mode',
          );
        }

        const input = CompleteTestCheckoutSchema.parse(req.body ?? {});
        const payload = {
          id: `evt_test_${input.checkoutSessionId}`,
          type: 'checkout.session.completed' as const,
          data: {
            organizationId: req.auth!.organizationId,
            planCode: input.planCode,
            providerCustomerId: `cus_test_${req.auth!.organizationId.slice(0, 8)}`,
            providerSubscriptionId: `sub_test_${input.checkoutSessionId.slice(0, 24)}`,
          },
        };

        const rawString = JSON.stringify(payload);
        const rawBody = Buffer.from(rawString, 'utf8');
        const signature = signStripeStyleWebhook(rawString, deps.webhookSecret);
        if (!verifyStripeStyleWebhook(rawBody, signature, deps.webhookSecret)) {
          throw new AppError(500, 'INTERNAL_ERROR', 'Failed to sign test billing webhook');
        }

        const webhookResult = await processBillingWebhook(deps.pool, {
          provider: 'stripe_test',
          providerEventId: payload.id,
          eventType: payload.type,
          rawBody,
          data: payload.data,
          requestId: req.requestId,
        });
        const subscription = await ensureOrganizationSubscription(
          deps.pool,
          req.auth!.organizationId,
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              webhook: webhookResult,
              subscription,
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

  router.post(
    '/billing/cancel-now',
    requireAuth,
    requirePermission('billing:manage'),
    (req, res, next) => {
      void (async () => {
        const sub = await ensureOrganizationSubscription(deps.pool, req.auth!.organizationId);
        const freePlanRes = await deps.pool.query<{ id: string }>(
          'SELECT id FROM plans WHERE code = $1 LIMIT 1',
          ['free'],
        );
        const freePlanId = freePlanRes.rows[0]?.id;
        if (!freePlanId) {
          throw new AppError(500, 'INTERNAL_ERROR', 'Starter "free" plan is missing');
        }

        await deps.pool.query(
          `
          UPDATE subscriptions
          SET
            plan_id = $2,
            status = 'active',
            cancel_at_period_end = FALSE,
            provider_subscription_id = NULL,
            updated_at = NOW()
          WHERE id = $1
          `,
          [sub.subscriptionId, freePlanId],
        );

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'billing.subscription_canceled_now',
          resourceType: 'subscription',
          resourceId: sub.subscriptionId,
          requestId: req.requestId,
          metadata: { previousPlanCode: sub.planCode, downgradedTo: 'free' },
        });

        const updated = await ensureOrganizationSubscription(deps.pool, req.auth!.organizationId);
        res
          .status(200)
          .json(
            buildSuccessResponse({ subscription: updated, downgradedTo: 'free' }, req.requestId),
          );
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
