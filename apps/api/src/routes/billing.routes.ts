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

const SupportedWebhookEventTypes = [
  'checkout.session.completed',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.deleted',
] as const;

const WebhookEventTypeSchema = z.enum(SupportedWebhookEventTypes);
type SupportedWebhookEventType = z.infer<typeof WebhookEventTypeSchema>;

const WebhookPayloadSchema = z.object({
  id: z.string().min(1),
  type: WebhookEventTypeSchema,
  data: z.object({
    organizationId: z.string().uuid(),
    planCode: z.enum(['free', 'pro']).optional(),
    providerCustomerId: z.string().optional(),
    providerSubscriptionId: z.string().optional(),
  }),
});

const UuidSchema = z.string().uuid();
const PlanCodeSchema = z.enum(['free', 'pro']);

interface ExtractedWebhookEvent {
  id: string;
  type: SupportedWebhookEventType;
  data: {
    organizationId: string;
    planCode?: 'free' | 'pro';
    providerCustomerId?: string;
    providerSubscriptionId?: string;
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Parses either OrbitDesk's flat test webhook payload or a native Stripe event (`data.object`).
 * Returns `{ ignored: true, eventType }` for verified events that are unhandled or lack an org UUID.
 */
function extractWebhookEventData(
  body: unknown,
): { ignored: false; event: ExtractedWebhookEvent } | { ignored: true; eventType: string } {
  const flatParsed = WebhookPayloadSchema.safeParse(body);
  if (flatParsed.success) {
    return { ignored: false, event: flatParsed.data };
  }

  const root = asRecord(body);
  const eventId = asOptionalString(root?.id);
  const rawEventType = asOptionalString(root?.type);
  const data = asRecord(root?.data);
  const obj = asRecord(data?.object);

  if (!eventId || !rawEventType || !obj) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid billing webhook payload');
  }

  const eventTypeParsed = WebhookEventTypeSchema.safeParse(rawEventType);
  if (!eventTypeParsed.success) {
    return { ignored: true, eventType: rawEventType };
  }

  const objMetadata = asRecord(obj.metadata);
  const subDetails = asRecord(obj.subscription_details);
  const subDetailsMetadata = asRecord(subDetails?.metadata);
  const parent = asRecord(obj.parent);
  const parentSubDetails = asRecord(parent?.subscription_details);
  const parentSubMetadata = asRecord(parentSubDetails?.metadata);

  const rawOrgId =
    asOptionalString(objMetadata?.organizationId) ??
    asOptionalString(subDetailsMetadata?.organizationId) ??
    asOptionalString(parentSubMetadata?.organizationId);
  const orgParsed = UuidSchema.safeParse(rawOrgId);
  if (!orgParsed.success) {
    return { ignored: true, eventType: rawEventType };
  }

  const rawPlanCode =
    asOptionalString(objMetadata?.planCode) ??
    asOptionalString(subDetailsMetadata?.planCode) ??
    asOptionalString(parentSubMetadata?.planCode);
  const planParsed = PlanCodeSchema.safeParse(rawPlanCode);

  const providerCustomerId = asOptionalString(obj.customer);
  const providerSubscriptionId =
    eventTypeParsed.data === 'customer.subscription.deleted'
      ? asOptionalString(obj.id)
      : asOptionalString(obj.subscription);

  return {
    ignored: false,
    event: {
      id: eventId,
      type: eventTypeParsed.data,
      data: {
        organizationId: orgParsed.data,
        ...(planParsed.success ? { planCode: planParsed.data } : {}),
        ...(providerCustomerId ? { providerCustomerId } : {}),
        ...(providerSubscriptionId ? { providerSubscriptionId } : {}),
      },
    },
  };
}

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
    (deps.paymentApiKey.startsWith('sk_test_') ||
      deps.paymentApiKey.startsWith('sk_live_') ||
      deps.paymentApiKey.startsWith('rk_test_') ||
      deps.paymentApiKey.startsWith('rk_live_')),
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
          let session: Stripe.Checkout.Session;
          try {
            session = await stripeClient.checkout.sessions.create({
              ui_mode: 'embedded_page',
              mode: 'subscription',
              line_items: [lineItem],
              return_url: `${returnOrigin}/billing?session_id={CHECKOUT_SESSION_ID}`,
              metadata: {
                organizationId: req.auth!.organizationId,
                planCode: input.planCode,
              },
              subscription_data: {
                metadata: {
                  organizationId: req.auth!.organizationId,
                  planCode: input.planCode,
                },
              },
            });
          } catch (error) {
            if (error instanceof AppError) {
              throw error;
            }
            console.error(
              'Stripe checkout session creation failed:',
              error instanceof Error ? error.message : 'Unknown Stripe error',
            );
            throw new AppError(
              502,
              'SERVICE_UNAVAILABLE',
              'Unable to initialize Stripe checkout session',
            );
          }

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

      const parsed = extractWebhookEventData(req.body);
      if (parsed.ignored) {
        res
          .status(200)
          .json(
            buildSuccessResponse({ ignored: true, eventType: parsed.eventType }, req.requestId),
          );
        return;
      }

      const result = await processBillingWebhook(deps.pool, {
        provider,
        providerEventId: parsed.event.id,
        eventType: parsed.event.type,
        rawBody,
        data: parsed.event.data,
        requestId: req.requestId,
      });

      res.status(200).json(buildSuccessResponse(result, req.requestId));
    })().catch(next);
  });

  return router;
}
