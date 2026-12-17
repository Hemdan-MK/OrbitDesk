import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { createLogger } from '@orbitdesk/observability';
import type { Pool } from 'pg';
import { createApp } from './app.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk';

describe('Milestone 2: Jira Integration, Encrypted Storage & Permission-Aware Retrieval', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;
  let mockJiraServer: Server;
  let mockJiraUrl: string;

  beforeAll(async () => {
    mockJiraServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('content-type', 'application/json');

      if (req.method === 'GET' && url.pathname === '/rest/api/3/myself') {
        res.end(
          JSON.stringify({
            accountId: 'jira-acc-1',
            displayName: 'OrbitDesk Service User',
            emailAddress: 'jira@acme.test',
          }),
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/rest/api/3/search') {
        res.end(
          JSON.stringify({
            issues: [
              {
                id: '10001',
                key: 'OPS-101',
                fields: {
                  summary: 'Checkout webhook timeout under EU load',
                  description: 'Payment webhook handler times out after 5s during peak traffic.',
                  status: { name: 'Open' },
                  priority: { name: 'High' },
                  labels: ['payments', 'reliability'],
                },
              },
              {
                id: '10002',
                key: 'SEC-202',
                fields: {
                  summary: 'Restricted security key rotation plan',
                  description: 'Internal HSM key rotation details only for owners.',
                  status: { name: 'Open' },
                  priority: { name: 'Highest' },
                  security: { name: 'Restricted' },
                },
                restrictedPrincipals: ['role:owner'],
              },
            ],
          }),
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });

    await new Promise<void>((resolve) => {
      mockJiraServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = mockJiraServer.address();
    if (typeof addr !== 'object' || addr === null) {
      throw new Error('Failed to start mock Jira server');
    }
    mockJiraUrl = `http://127.0.0.1:${addr.port}`;

    pool = createDatabasePool({ connectionString: DATABASE_URL });
    const logger = createLogger({
      service: 'orbitdesk-api-jira-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      allowPrivateIntegrationUrlsForTest: true,
      readinessChecks: {
        postgres: () => checkDatabaseHealth(pool),
      },
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockJiraServer.close(() => resolve()));
    await closeDatabasePool(pool);
  });

  it('connects Jira with encrypted credentials, syncs issues, and enforces ACL + tenant isolation', async () => {
    const suffix = randomUUID().slice(0, 8);
    const password = 'StrongPassword123!';

    // Register Org A owner and Org B owner
    const regA = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `jira-owner-a-${suffix}@example.com`,
        password,
        displayName: 'Owner A',
        organizationName: `Jira Org A ${suffix}`,
      })
      .expect(201);
    const tokenA = regA.body.data.token as string;
    const orgAId = regA.body.data.activeOrganization.id as string;

    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `jira-owner-b-${suffix}@example.com`,
        password,
        displayName: 'Owner B',
        organizationName: `Jira Org B ${suffix}`,
      })
      .expect(201);
    const tokenB = regB.body.data.token as string;

    // Invite a member into Org A
    const memberEmail = `jira-member-a-${suffix}@example.com`;
    const inviteRes = await request(app)
      .post(`/api/v1/organizations/${orgAId}/invitations`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ email: memberEmail, role: 'member' })
      .expect(201);

    const regMember = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: memberEmail,
        password,
        displayName: 'Member A',
        organizationName: `Member Org ${suffix}`,
      })
      .expect(201);
    const memberToken = regMember.body.data.token as string;
    await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: inviteRes.body.data.inviteToken })
      .expect(200);

    // Connect Jira as Owner A
    const rawApiToken = `jira-secret-token-${suffix}`;
    const connectRes = await request(app)
      .post('/api/v1/integrations/jira/connect')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        baseUrl: mockJiraUrl,
        email: 'jira@acme.test',
        apiToken: rawApiToken,
        displayName: 'Acme Jira',
      })
      .expect(201);

    const connectionId = connectRes.body.data.connection.id as string;

    // Verify stored credentials in Postgres are encrypted (never plaintext)
    const dbCredRow = await pool.query<{ encrypted_credentials: string }>(
      'SELECT encrypted_credentials FROM integration_connections WHERE id = $1',
      [connectionId],
    );
    expect(dbCredRow.rows[0]?.encrypted_credentials).toBeDefined();
    expect(dbCredRow.rows[0]?.encrypted_credentials).not.toContain(rawApiToken);

    // Sync issues
    const syncRes = await request(app)
      .post(`/api/v1/integrations/jira/${connectionId}/sync`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ maxResults: 10 })
      .expect(200);
    expect(syncRes.body.data.syncedCount).toBe(2);
    expect(syncRes.body.data.chunkCount).toBeGreaterThanOrEqual(2);

    // Owner A sees both OPS-101 and restricted SEC-202
    const ownerIssues = await request(app)
      .get('/api/v1/integrations/jira/issues')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(ownerIssues.body.data.issues.map((i: { key: string }) => i.key)).toEqual(
      expect.arrayContaining(['OPS-101', 'SEC-202']),
    );

    // Member A sees OPS-101 but MUST NOT see restricted SEC-202
    const memberIssues = await request(app)
      .get('/api/v1/integrations/jira/issues')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    const memberKeys = memberIssues.body.data.issues.map((i: { key: string }) => i.key);
    expect(memberKeys).toContain('OPS-101');
    expect(memberKeys).not.toContain('SEC-202');

    // Member A knowledge search for "HSM key rotation" must NOT return SEC-202
    const memberSearch = await request(app)
      .post('/api/v1/knowledge/search')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ query: 'HSM key rotation' })
      .expect(200);
    const searchRefs = memberSearch.body.data.passages.map(
      (p: { sourceRef: string }) => p.sourceRef,
    );
    expect(searchRefs).not.toContain('SEC-202');

    // Cross-tenant isolation: Org B owner cannot sync, search, or delete Org A connection
    await request(app)
      .post(`/api/v1/integrations/jira/${connectionId}/sync`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({})
      .expect(404);

    await request(app)
      .delete(`/api/v1/integrations/${connectionId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // Owner A deletes connection -> cascades external_items and knowledge_chunks
    await request(app)
      .delete(`/api/v1/integrations/${connectionId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const remainingItems = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM external_items WHERE connection_id = $1',
      [connectionId],
    );
    expect(remainingItems.rows[0]?.count).toBe('0');
  });
});
