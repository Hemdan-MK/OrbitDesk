import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError } from '../errors.js';
import { recordAuditEvent } from './audit.service.js';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'incomplete';

const ALLOWED_TRANSITIONS: Record<SubscriptionStatus, ReadonlySet<SubscriptionStatus>> = {
  incomplete: new Set(['trialing', 'active', 'canceled']),
  trialing: new Set(['active', 'past_due', 'canceled']),
  active: new Set(['active', 'past_due', 'canceled']),
  past_due: new Set(['active', 'canceled']),
  canceled: new Set(['active', 'trialing']),
};

/**
 * Validates explicit subscription lifecycle state transitions.
 */
export function canTransitionSubscription(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].has(to);
}

export interface PlanLimits {
  aiRequestsPerMonth: number;
  maxSeats: number;
  maxStorageBytes: number;
}

export interface SubscriptionSnapshot {
  subscriptionId: string;
  organizationId: string;
  planCode: string;
  planName: string;
  status: SubscriptionStatus;
  cancelAtPeriodEnd: boolean;
  limits: PlanLimits;
  currentPeriodStart: string;
  currentPeriodEnd: string;
}

/**
 * Ensures an organization has a subscription row, defaulting to the Free Starter plan.
 */
export async function ensureOrganizationSubscription(
  pool: Pool,
  organizationId: string,
): Promise<SubscriptionSnapshot> {
  const existing = await pool.query<{
    subscription_id: string;
    organization_id: string;
    plan_code: string;
    plan_name: string;
    status: SubscriptionStatus;
    cancel_at_period_end: boolean;
    limits_json: PlanLimits;
    current_period_start: Date;
    current_period_end: Date;
  }>(
    `
    SELECT
      s.id AS subscription_id,
      s.organization_id,
      p.code AS plan_code,
      p.name AS plan_name,
      s.status,
      s.cancel_at_period_end,
      p.limits_json,
      s.current_period_start,
      s.current_period_end
    FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
    WHERE s.organization_id = $1
    LIMIT 1
    `,
    [organizationId],
  );

  if (existing.rows[0]) {
    const r = existing.rows[0];
    return {
      subscriptionId: r.subscription_id,
      organizationId: r.organization_id,
      planCode: r.plan_code,
      planName: r.plan_name,
      status: r.status,
      cancelAtPeriodEnd: r.cancel_at_period_end,
      limits: r.limits_json,
      currentPeriodStart: r.current_period_start.toISOString(),
      currentPeriodEnd: r.current_period_end.toISOString(),
    };
  }

  const freePlan = await pool.query<{ id: string }>(
    'SELECT id FROM plans WHERE code = $1 LIMIT 1',
    ['free'],
  );
  const planId = freePlan.rows[0]?.id;
  if (!planId) {
    throw new Error('Default "free" plan missing from plans table');
  }

  await pool.query(
    `
    INSERT INTO subscriptions (organization_id, plan_id, provider, status)
    VALUES ($1, $2, 'stripe_test', 'active')
    ON CONFLICT (organization_id) DO NOTHING
    `,
    [organizationId, planId],
  );

  return ensureOrganizationSubscription(pool, organizationId);
}

export interface MonthlyUsageSummary {
  aiRequests: number;
  tokensInput: number;
  tokensOutput: number;
  workflowRuns: number;
}

export async function getMonthlyUsageSummary(
  pool: Pool,
  organizationId: string,
): Promise<MonthlyUsageSummary> {
  const res = await pool.query<{ usage_type: string; total: string }>(
    `
    SELECT usage_type, COALESCE(SUM(quantity), 0)::text AS total
    FROM usage_ledger
    WHERE organization_id = $1
      AND occurred_at >= date_trunc('month', NOW())
    GROUP BY usage_type
    `,
    [organizationId],
  );

  const byType = new Map(res.rows.map((r) => [r.usage_type, Number(r.total)]));
  return {
    aiRequests: byType.get('ai_request') ?? 0,
    tokensInput: byType.get('tokens_input') ?? 0,
    tokensOutput: byType.get('tokens_output') ?? 0,
    workflowRuns: byType.get('workflow_run') ?? 0,
  };
}

/**
 * Enforces server-side AI request quota against the organization's active plan.
 */
export async function assertWithinAiQuota(pool: Pool, organizationId: string): Promise<void> {
  const [sub, usage] = await Promise.all([
    ensureOrganizationSubscription(pool, organizationId),
    getMonthlyUsageSummary(pool, organizationId),
  ]);

  if (sub.status === 'canceled') {
    throw new AppError(429, 'QUOTA_EXCEEDED', 'Organization subscription is canceled');
  }

  if (usage.aiRequests >= sub.limits.aiRequestsPerMonth) {
    throw new AppError(
      429,
      'QUOTA_EXCEEDED',
      `Monthly AI request quota exceeded (${usage.aiRequests}/${sub.limits.aiRequestsPerMonth}) for plan "${sub.planCode}"`,
    );
  }
}

export async function recordUsageEvent(
  pool: Pool,
  input: {
    organizationId: string;
    userId?: string | null;
    usageType:
      | 'ai_request'
      | 'tokens_input'
      | 'tokens_output'
      | 'storage_bytes'
      | 'active_seat'
      | 'workflow_run';
    quantity: number;
    unit: string;
    provider?: string;
    model?: string;
    requestId?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  if (input.quantity <= 0) {
    return;
  }
  await pool.query(
    `
    INSERT INTO usage_ledger (
      organization_id, user_id, usage_type, quantity, unit, provider, model, request_id, metadata_json
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
    `,
    [
      input.organizationId,
      input.userId ?? null,
      input.usageType,
      Math.floor(input.quantity),
      input.unit,
      input.provider ?? null,
      input.model ?? null,
      input.requestId ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
}

/**
 * Generates a Stripe-compatible `t=...,v1=...` HMAC-SHA256 webhook signature header.
 */
export function signStripeStyleWebhook(
  rawBody: Buffer | string,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000),
): string {
  const payload = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const signedPayload = `${timestampSeconds}.${payload}`;
  const sig = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestampSeconds},v1=${sig}`;
}

/**
 * Verifies a Stripe-style HMAC-SHA256 webhook signature in constant time with replay-window check.
 */
export function verifyStripeStyleWebhook(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  let timestamp: string | undefined;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) {
    return false;
  }

  const tsNum = Number.parseInt(timestamp, 10);
  if (Number.isNaN(tsNum)) {
    return false;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) {
    return false;
  }

  const payload = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const expectedHex = createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'hex');
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
  });
}

export interface ProcessWebhookInput {
  provider: string;
  providerEventId: string;
  eventType: string;
  rawBody: Buffer;
  data: {
    organizationId: string;
    planCode?: string;
    providerCustomerId?: string;
    providerSubscriptionId?: string;
  };
  requestId: string;
}

/**
 * Idempotently processes a signature-verified billing webhook inside a PostgreSQL transaction.
 */
export async function processBillingWebhook(
  pool: Pool,
  input: ProcessWebhookInput,
): Promise<{ deduplicated: boolean; status: string }> {
  const payloadHash = createHash('sha256').update(input.rawBody).digest('hex');
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const insertEvent = await client.query<{ id: string }>(
      `
      INSERT INTO billing_events (provider, provider_event_id, event_type, payload_hash, status)
      VALUES ($1, $2, $3, $4, 'received')
      ON CONFLICT (provider, provider_event_id) DO NOTHING
      RETURNING id
      `,
      [input.provider, input.providerEventId, input.eventType, payloadHash],
    );

    if (!insertEvent.rows[0]) {
      await client.query('COMMIT');
      return { deduplicated: true, status: 'deduplicated' };
    }
    const billingEventId = insertEvent.rows[0].id;

    await ensureOrganizationSubscription(pool, input.data.organizationId);

    const subRes = await client.query<{ id: string; status: SubscriptionStatus }>(
      `
      SELECT id, status
      FROM subscriptions
      WHERE organization_id = $1
      FOR UPDATE
      `,
      [input.data.organizationId],
    );
    const sub = subRes.rows[0];
    if (!sub) {
      throw new AppError(404, 'NOT_FOUND', 'Organization subscription not found');
    }

    let nextStatus: SubscriptionStatus = sub.status;
    let nextPlanCode: string | undefined;

    if (input.eventType === 'checkout.session.completed' || input.eventType === 'invoice.paid') {
      nextStatus = 'active';
      nextPlanCode = input.data.planCode ?? 'pro';
    } else if (input.eventType === 'invoice.payment_failed') {
      nextStatus = 'past_due';
    } else if (input.eventType === 'customer.subscription.deleted') {
      nextStatus = 'canceled';
    }

    if (!canTransitionSubscription(sub.status, nextStatus)) {
      await client.query(
        `UPDATE billing_events SET status = 'ignored', processed_at = NOW() WHERE id = $1`,
        [billingEventId],
      );
      await client.query('COMMIT');
      return { deduplicated: false, status: 'ignored' };
    }

    if (nextPlanCode) {
      const planRes = await client.query<{ id: string }>(
        'SELECT id FROM plans WHERE code = $1 LIMIT 1',
        [nextPlanCode],
      );
      if (!planRes.rows[0]) {
        throw new AppError(400, 'VALIDATION_ERROR', `Unknown plan code "${nextPlanCode}"`);
      }
      await client.query(
        `
        UPDATE subscriptions
        SET plan_id = $1,
            status = $2,
            provider_customer_id = COALESCE($3, provider_customer_id),
            provider_subscription_id = COALESCE($4, provider_subscription_id),
            cancel_at_period_end = FALSE,
            updated_at = NOW()
        WHERE id = $5
        `,
        [
          planRes.rows[0].id,
          nextStatus,
          input.data.providerCustomerId ?? null,
          input.data.providerSubscriptionId ?? null,
          sub.id,
        ],
      );
    } else {
      await client.query(`UPDATE subscriptions SET status = $1, updated_at = NOW() WHERE id = $2`, [
        nextStatus,
        sub.id,
      ]);
    }

    await client.query(
      `UPDATE billing_events SET status = 'processed', processed_at = NOW() WHERE id = $1`,
      [billingEventId],
    );

    await recordAuditEvent(client, {
      organizationId: input.data.organizationId,
      actorUserId: null,
      action: 'billing.webhook_processed',
      resourceType: 'subscription',
      resourceId: sub.id,
      requestId: input.requestId,
      metadata: {
        provider: input.provider,
        eventType: input.eventType,
        providerEventId: input.providerEventId,
        nextStatus,
        ...(nextPlanCode ? { planCode: nextPlanCode } : {}),
      },
    });

    await client.query('COMMIT');
    return { deduplicated: false, status: 'processed' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
