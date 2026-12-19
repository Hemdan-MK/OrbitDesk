import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { createLogger } from '@orbitdesk/observability';
import type { Pool } from 'pg';
import { createApp } from './app.js';
import {
  canTransitionSubscription,
  recordUsageEvent,
  signStripeStyleWebhook,
  verifyStripeStyleWebhook,
} from './services/billing.service.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk';
const TEST_WEBHOOK_SECRET = 'whsec_test_billing_secret_123456';

describe('Milestone 7: Plans, Usage Quotas & Signed Idempotent Billing Webhooks', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pool = createDatabasePool({ connectionString: DATABASE_URL });
    const logger = createLogger({
      service: 'orbitdesk-api-billing-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      paymentWebhookSecret: TEST_WEBHOOK_SECRET,
      readinessChecks: {
        postgres: () => checkDatabaseHealth(pool),
      },
    });
  });

  afterAll(async () => {
    await closeDatabasePool(pool);
  });

  it('validates subscription state transitions and HMAC webhook signatures', () => {
    expect(canTransitionSubscription('active', 'past_due')).toBe(true);
    expect(canTransitionSubscription('past_due', 'active')).toBe(true);
    expect(canTransitionSubscription('canceled', 'past_due')).toBe(false);

    const raw = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
    const sig = signStripeStyleWebhook(raw, TEST_WEBHOOK_SECRET);
    expect(verifyStripeStyleWebhook(raw, sig, TEST_WEBHOOK_SECRET)).toBe(true);
    expect(verifyStripeStyleWebhook(raw, sig, 'wrong-secret')).toBe(false);
    expect(verifyStripeStyleWebhook(`${raw} `, sig, TEST_WEBHOOK_SECRET)).toBe(false);
  });

  it('enforces server-side quotas, rejects invalid webhook signatures, and deduplicates replayed webhooks', async () => {
    const suffix = randomUUID().slice(0, 8);
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `billing-${suffix}@example.com`,
        password: 'StrongPassword123!',
        displayName: 'Billing Owner',
        organizationName: `Billing Org ${suffix}`,
      })
      .expect(201);

    const token = reg.body.data.token as string;
    const orgId = reg.body.data.activeOrganization.id as string;

    // 1. Default plan is free (limit = 25 AI requests/month)
    const subRes = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(subRes.body.data.subscription.planCode).toBe('free');
    expect(subRes.body.data.subscription.limits.aiRequestsPerMonth).toBe(25);

    // 2. Exceeding free AI quota blocks assistant message with 429 QUOTA_EXCEEDED
    await recordUsageEvent(pool, {
      organizationId: orgId,
      usageType: 'ai_request',
      quantity: 25,
      unit: 'request',
    });

    const conv = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Quota check' })
      .expect(201);

    const blocked = await request(app)
      .post(`/api/v1/conversations/${conv.body.data.conversation.id}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Should be blocked by free quota' })
      .expect(429);
    expect(blocked.body.error.code).toBe('QUOTA_EXCEEDED');

    // 3. Invalid webhook signature is rejected (400)
    const webhookPayload = JSON.stringify({
      id: `evt_checkout_${suffix}`,
      type: 'checkout.session.completed',
      data: {
        organizationId: orgId,
        planCode: 'pro',
        providerCustomerId: 'cus_test_1',
        providerSubscriptionId: 'sub_test_1',
      },
    });

    await request(app)
      .post('/api/v1/webhooks/stripe_test')
      .set('content-type', 'application/json')
      .set('stripe-signature', 't=123,v1=deadbeef')
      .send(webhookPayload)
      .expect(400);

    // 4. Valid signed webhook upgrades org to pro
    const validSig = signStripeStyleWebhook(webhookPayload, TEST_WEBHOOK_SECRET);
    const wh1 = await request(app)
      .post('/api/v1/webhooks/stripe_test')
      .set('content-type', 'application/json')
      .set('stripe-signature', validSig)
      .send(webhookPayload)
      .expect(200);
    expect(wh1.body.data.deduplicated).toBe(false);
    expect(wh1.body.data.status).toBe('processed');

    // 5. Replaying exact webhook is deduplicated with 1 effective transition
    const wh2 = await request(app)
      .post('/api/v1/webhooks/stripe_test')
      .set('content-type', 'application/json')
      .set('stripe-signature', validSig)
      .send(webhookPayload)
      .expect(200);
    expect(wh2.body.data.deduplicated).toBe(true);

    // Verify upgraded plan and usage allowance now lets assistant request proceed
    const afterSub = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterSub.body.data.subscription.planCode).toBe('pro');

    const unblocked = await request(app)
      .post(`/api/v1/conversations/${conv.body.data.conversation.id}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Now allowed on Pro plan' })
      .expect(201);
    expect(unblocked.body.data.message.abstained).toBe(true);

    // Verify single billing.webhook_processed audit event
    const auditRes = await request(app)
      .get('/api/v1/audit-events')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const billingAudits = (auditRes.body.data.events as Array<{ action: string }>).filter(
      (e) => e.action === 'billing.webhook_processed',
    );
    expect(billingAudits).toHaveLength(1);
  });

  it('completes stripe_test checkout via signed internal webhook and upgrades organization to pro', async () => {
    const suffix = randomUUID().slice(0, 8);
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `test-checkout-${suffix}@example.com`,
        password: 'StrongPassword123!',
        displayName: 'Test Checkout Owner',
        organizationName: `Checkout Org ${suffix}`,
      })
      .expect(201);

    const token = reg.body.data.token as string;
    const checkoutRes = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ planCode: 'pro' })
      .expect(200);

    expect(checkoutRes.body.data.status).toBe('awaiting_webhook_confirmation');
    expect(checkoutRes.body.data.paymentProvider).toBe('stripe_test');

    const completeRes = await request(app)
      .post('/api/v1/billing/checkout/complete-test')
      .set('Authorization', `Bearer ${token}`)
      .send({
        checkoutSessionId: checkoutRes.body.data.checkoutSessionId,
        planCode: 'pro',
      })
      .expect(200);

    expect(completeRes.body.data.subscription.planCode).toBe('pro');
    expect(completeRes.body.data.webhook.status).toBe('processed');

    // Immediate cancellation downgrades back to free and restores starter quota
    const cancelNowRes = await request(app)
      .post('/api/v1/billing/cancel-now')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(cancelNowRes.body.data.subscription.planCode).toBe('free');
    expect(cancelNowRes.body.data.subscription.limits.aiRequestsPerMonth).toBe(25);
    expect(cancelNowRes.body.data.downgradedTo).toBe('free');

    const auditRes = await request(app)
      .get('/api/v1/audit-events')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const canceledAudit = (auditRes.body.data.events as Array<{ action: string }>).find(
      (e) => e.action === 'billing.subscription_canceled_now',
    );
    expect(canceledAudit).toBeDefined();
  });

  it('accepts signed native Stripe webhook payloads (data.object) and deduplicates replays', async () => {
    const suffix = randomUUID().slice(0, 8);
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `native-stripe-${suffix}@example.com`,
        password: 'StrongPassword123!',
        displayName: 'Native Stripe Owner',
        organizationName: `Native Stripe Org ${suffix}`,
      })
      .expect(201);

    const token = reg.body.data.token as string;
    const orgId = reg.body.data.activeOrganization.id as string;

    const nativePayload = JSON.stringify({
      id: `evt_native_${suffix}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: `cs_test_${suffix}`,
          customer: `cus_native_${suffix}`,
          subscription: `sub_native_${suffix}`,
          metadata: {
            organizationId: orgId,
            planCode: 'pro',
          },
        },
      },
    });
    const validSig = signStripeStyleWebhook(nativePayload, TEST_WEBHOOK_SECRET);

    const first = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', validSig)
      .send(nativePayload)
      .expect(200);
    expect(first.body.data.status).toBe('processed');
    expect(first.body.data.deduplicated).toBe(false);

    const replay = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', validSig)
      .send(nativePayload)
      .expect(200);
    expect(replay.body.data.deduplicated).toBe(true);

    const afterSub = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterSub.body.data.subscription.planCode).toBe('pro');

    // Unhandled verified Stripe events return 200 { ignored: true } so Stripe stops retrying
    const ignoredPayload = JSON.stringify({
      id: `evt_ignored_${suffix}`,
      type: 'payment_intent.created',
      data: { object: { id: 'pi_123' } },
    });
    const ignoredRes = await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', signStripeStyleWebhook(ignoredPayload, TEST_WEBHOOK_SECRET))
      .send(ignoredPayload)
      .expect(200);
    expect(ignoredRes.body.data.ignored).toBe(true);
  });
});
