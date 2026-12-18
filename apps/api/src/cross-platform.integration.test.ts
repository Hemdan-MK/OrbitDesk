import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { S3ObjectStorageClient } from '@orbitdesk/integrations';
import { createLogger } from '@orbitdesk/observability';
import type { Pool } from 'pg';
import { createApp } from './app.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk';
const OBJECT_STORAGE_ENDPOINT = process.env.OBJECT_STORAGE_ENDPOINT ?? 'http://127.0.0.1:9010';
const OBJECT_STORAGE_BUCKET = process.env.OBJECT_STORAGE_BUCKET ?? 'orbitdesk-dev';
const OBJECT_STORAGE_ACCESS_KEY = process.env.OBJECT_STORAGE_ACCESS_KEY ?? 'orbitdesk';
const OBJECT_STORAGE_SECRET_KEY = process.env.OBJECT_STORAGE_SECRET_KEY ?? 'orbitdesk_dev_only';

describe('Milestone 6: Cross-Platform Retrieval (Jira + Slack + Google Drive + Live RustFS S3)', () => {
  let pool: Pool;
  let objectStorage: S3ObjectStorageClient;
  let app: ReturnType<typeof createApp>;
  let mockApiServer: Server;
  let mockApiUrl: string;

  beforeAll(async () => {
    mockApiServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('content-type', 'application/json');

      // Mock Jira
      if (url.pathname === '/rest/api/3/myself') {
        res.end(JSON.stringify({ accountId: 'jira-cp-1', displayName: 'CP Jira' }));
        return;
      }
      if (url.pathname === '/rest/api/3/search') {
        res.end(
          JSON.stringify({
            issues: [
              {
                id: '6001',
                key: 'PLAT-1',
                fields: {
                  summary: 'Checkout webhook timeout incident',
                  description: 'Checkout webhook latency spiked after release 2.4.',
                  status: { name: 'Open' },
                  priority: { name: 'High' },
                },
              },
            ],
          }),
        );
        return;
      }

      // Mock Slack
      if (url.pathname === '/api/auth.test') {
        res.end(JSON.stringify({ ok: true, team_id: 'T123', team: 'Acme Slack', user_id: 'U1' }));
        return;
      }
      if (url.pathname === '/api/conversations.list') {
        res.end(
          JSON.stringify({
            ok: true,
            channels: [
              { id: 'C_PUB', name: 'eng-incidents', is_private: false },
              {
                id: 'C_PRIV',
                name: 'exec-security',
                is_private: true,
                allowedPrincipals: ['role:owner'],
              },
            ],
          }),
        );
        return;
      }
      if (url.pathname === '/api/conversations.history') {
        const ch = url.searchParams.get('channel');
        if (ch === 'C_PUB') {
          res.end(
            JSON.stringify({
              ok: true,
              messages: [
                {
                  ts: '1700000.1',
                  user: 'alice',
                  text: 'Confirmed checkout webhook timeout correlates with EU connection pool saturation.',
                },
              ],
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            ok: true,
            messages: [
              {
                ts: '1700000.2',
                user: 'ciso',
                text: 'Confidential M&A audit and executive key rotation schedule.',
              },
            ],
          }),
        );
        return;
      }

      // Mock Google Drive
      if (url.pathname === '/drive/v3/about') {
        res.end(
          JSON.stringify({
            user: { displayName: 'Acme Drive', emailAddress: 'drive@acme.test' },
          }),
        );
        return;
      }
      if (url.pathname === '/drive/v3/files') {
        res.end(
          JSON.stringify({
            files: [
              {
                id: 'drv-public-1',
                name: 'Webhook-Runbook.md',
                mimeType: 'text/markdown',
                webViewLink: 'https://drive.google.com/file/d/drv-public-1',
              },
              {
                id: 'drv-secret-2',
                name: 'Board-Compensation.txt',
                mimeType: 'text/plain',
                restricted: true,
                allowedPrincipals: ['role:owner'],
              },
            ],
          }),
        );
        return;
      }
      if (url.pathname === '/drive/v3/files/drv-public-1') {
        res.setHeader('content-type', 'text/plain');
        res.end(
          '# Webhook Timeout Runbook\nIncrease connection pool timeout and enable bounded retries for checkout webhooks.',
        );
        return;
      }
      if (url.pathname === '/drive/v3/files/drv-secret-2') {
        res.setHeader('content-type', 'text/plain');
        res.end('Confidential executive compensation table for owners only.');
        return;
      }

      res.statusCode = 404;
      res.end('{}');
    });

    await new Promise<void>((resolve) => mockApiServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockApiServer.address();
    if (typeof addr !== 'object' || addr === null) throw new Error('Mock server bind failed');
    mockApiUrl = `http://127.0.0.1:${addr.port}`;

    pool = createDatabasePool({ connectionString: DATABASE_URL });
    objectStorage = new S3ObjectStorageClient({
      endpoint: OBJECT_STORAGE_ENDPOINT,
      bucket: OBJECT_STORAGE_BUCKET,
      accessKeyId: OBJECT_STORAGE_ACCESS_KEY,
      secretAccessKey: OBJECT_STORAGE_SECRET_KEY,
    });

    const logger = createLogger({
      service: 'orbitdesk-api-cp-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      objectStorage,
      allowPrivateIntegrationUrlsForTest: true,
      readinessChecks: {
        postgres: () => checkDatabaseHealth(pool),
      },
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockApiServer.close(() => resolve()));
    await closeDatabasePool(pool);
  });

  it('syncs Jira, Slack, and Google Drive (archived in RustFS), enforces per-source ACLs, and cleans up storage on delete', async () => {
    const suffix = randomUUID().slice(0, 8);
    const password = 'StrongPassword123!';

    const regOwner = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `cp-owner-${suffix}@example.com`,
        password,
        displayName: 'CP Owner',
        organizationName: `CP Org ${suffix}`,
      })
      .expect(201);
    const ownerToken = regOwner.body.data.token as string;
    const orgId = regOwner.body.data.activeOrganization.id as string;

    // Invite member
    const memberEmail = `cp-member-${suffix}@example.com`;
    const inv = await request(app)
      .post(`/api/v1/organizations/${orgId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail, role: 'member' })
      .expect(201);
    const regMember = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: memberEmail,
        password,
        displayName: 'CP Member',
        organizationName: `Member CP Org ${suffix}`,
      })
      .expect(201);
    const memberToken = regMember.body.data.token as string;
    await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: inv.body.data.inviteToken })
      .expect(200);

    // Connect & sync Jira, Slack, Google Drive
    const jiraConn = await request(app)
      .post('/api/v1/integrations/jira/connect')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ baseUrl: mockApiUrl, email: 'jira@acme.test', apiToken: 'j-tok' })
      .expect(201);
    await request(app)
      .post(`/api/v1/integrations/jira/${jiraConn.body.data.connection.id}/sync`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    const slackConn = await request(app)
      .post('/api/v1/integrations/slack/connect')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ baseUrl: mockApiUrl, botToken: 'xoxb-test' })
      .expect(201);
    await request(app)
      .post(`/api/v1/integrations/slack/${slackConn.body.data.connection.id}/sync`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const driveConn = await request(app)
      .post('/api/v1/integrations/google-drive/connect')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ baseUrl: mockApiUrl, accessToken: 'ya29-test' })
      .expect(201);
    const driveConnId = driveConn.body.data.connection.id as string;

    const driveSync = await request(app)
      .post(`/api/v1/integrations/google-drive/${driveConnId}/sync`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const storageKeys = driveSync.body.data.storageKeys as string[];
    expect(storageKeys.length).toBe(2);

    // Verify original Drive document was written to live RustFS S3 object storage
    const storedBytes = await objectStorage.getPrivateObject(storageKeys[0]!);
    expect(storedBytes.toString('utf8')).toContain('Webhook Timeout Runbook');

    // Cross-platform assistant query cites Jira + Slack + Google Drive
    const conv = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ title: 'Cross-platform checkout investigation' })
      .expect(201);

    const msgRes = await request(app)
      .post(`/api/v1/conversations/${conv.body.data.conversation.id}/messages`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ content: 'What do Jira, Slack, and our runbook say about checkout webhook timeout?' })
      .expect(201);

    const providers = new Set(
      (msgRes.body.data.message.citations as Array<{ provider: string }>).map((c) => c.provider),
    );
    expect(providers).toContain('jira');
    expect(providers).toContain('slack');
    expect(providers).toContain('google_drive');

    // Member MUST NOT retrieve private Slack channel or restricted Google Drive file
    const secretSearch = await request(app)
      .post('/api/v1/knowledge/search')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ query: 'Confidential M&A executive compensation schedule' })
      .expect(200);
    const secretRefs = (secretSearch.body.data.passages as Array<{ sourceRef: string }>).map(
      (p) => p.sourceRef,
    );
    expect(secretRefs).not.toContain('slack:exec-security');
    expect(secretRefs).not.toContain('gdrive:Board-Compensation.txt');

    // Owner CAN retrieve restricted docs
    const ownerSecretSearch = await request(app)
      .post('/api/v1/knowledge/search')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ query: 'Confidential M&A executive compensation schedule' })
      .expect(200);
    const ownerRefs = (ownerSecretSearch.body.data.passages as Array<{ sourceRef: string }>).map(
      (p) => p.sourceRef,
    );
    expect(ownerRefs).toEqual(
      expect.arrayContaining(['slack:exec-security', 'gdrive:Board-Compensation.txt']),
    );

    // Deleting Google Drive connection removes stored object from RustFS and cascades chunks
    await request(app)
      .delete(`/api/v1/integrations/${driveConnId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    await expect(objectStorage.getPrivateObject(storageKeys[0]!)).rejects.toThrow();
  }, 15_000);
});
