import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { createLogger } from '@orbitdesk/observability';
import type { Pool } from 'pg';
import { createApp } from './app.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk';

describe('Milestone 1: Identity, Multi-Tenancy, RBAC & Audit (Real PostgreSQL)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pool = createDatabasePool({ connectionString: DATABASE_URL });
    const logger = createLogger({
      service: 'orbitdesk-api-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      readinessChecks: {
        postgres: () => checkDatabaseHealth(pool),
      },
    });
  });

  afterAll(async () => {
    await closeDatabasePool(pool);
  });

  it('enforces registration, login/logout, single-use invitations, RBAC, and tenant isolation', async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `owner-a-${suffix}@example.com`;
    const ownerBEmail = `owner-b-${suffix}@example.com`;
    const memberEmail = `member-${suffix}@example.com`;
    const password = 'StrongPassword123!';

    // 1. Register Owner A (Org A) and Owner B (Org B)
    const regA = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: ownerAEmail,
        password,
        displayName: 'Owner A',
        organizationName: `Org A ${suffix}`,
      })
      .expect(201);

    const tokenA = regA.body.data.token as string;
    const orgAId = regA.body.data.activeOrganization.id as string;
    expect(regA.body.data.activeOrganization.role).toBe('owner');

    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: ownerBEmail,
        password,
        displayName: 'Owner B',
        organizationName: `Org B ${suffix}`,
      })
      .expect(201);

    const tokenB = regB.body.data.token as string;
    const orgBId = regB.body.data.activeOrganization.id as string;

    // 2. Cross-tenant isolation: Owner A cannot switch to Org B or invite into Org B
    await request(app)
      .post(`/api/v1/organizations/${orgBId}/switch`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);

    await request(app)
      .post(`/api/v1/organizations/${orgBId}/invitations`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ email: memberEmail, role: 'member' })
      .expect(404);

    // 3. Owner A invites a member into Org A
    const inviteRes = await request(app)
      .post(`/api/v1/organizations/${orgAId}/invitations`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ email: memberEmail, role: 'member' })
      .expect(201);

    const inviteToken = inviteRes.body.data.inviteToken as string;

    // 4. Member registers own org, then accepts invite to Org A (single-use)
    const regMember = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: memberEmail,
        password,
        displayName: 'Member User',
        organizationName: `Personal Org ${suffix}`,
      })
      .expect(201);
    const memberToken = regMember.body.data.token as string;

    await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: inviteToken })
      .expect(200);

    // Replaying single-use invite must fail
    await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: inviteToken })
      .expect(400);

    // 5. Verify member's active org is now Org A with role='member'
    const meMember = await request(app)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(meMember.body.data.activeOrganization.id).toBe(orgAId);
    expect(meMember.body.data.activeOrganization.role).toBe('member');

    // 6. RBAC enforcement: member cannot invite others or read audit logs
    await request(app)
      .post(`/api/v1/organizations/${orgAId}/invitations`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ email: `another-${suffix}@example.com`, role: 'member' })
      .expect(403);

    await request(app)
      .get('/api/v1/audit-events')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    // 7. Owner A reads Org A audit events and does not see Org B events
    const auditA = await request(app)
      .get('/api/v1/audit-events')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const actions = (
      auditA.body.data.events as Array<{ action: string; organizationId: string }>
    ).map((e) => e.action);
    expect(actions).toContain('auth.register');
    expect(actions).toContain('invitation.create');
    expect(actions).toContain('invitation.accept');
    for (const evt of auditA.body.data.events as Array<{ organizationId: string }>) {
      expect(evt.organizationId).toBe(orgAId);
    }

    // 8. Logout revokes session token
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    await request(app).get('/api/v1/me').set('Authorization', `Bearer ${tokenB}`).expect(401);

    // 9. Login issues a valid new session
    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerBEmail, password })
      .expect(200);
    const newTokenB = loginB.body.data.token as string;
    await request(app).get('/api/v1/me').set('Authorization', `Bearer ${newTokenB}`).expect(200);
  });
});
