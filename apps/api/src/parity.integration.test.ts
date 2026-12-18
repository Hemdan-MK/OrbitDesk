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

describe('Sprint A Parity: GitHub, Dot-MCP, Evidence Reports, Approval Expiry, Cancel & Team/Metrics', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;
  let mockServer: Server;
  let mockUrl: string;
  let jiraCreateCount = 0;

  beforeAll(async () => {
    mockServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('content-type', 'application/json');

      // Jira
      if (url.pathname === '/rest/api/3/myself') {
        res.end(JSON.stringify({ accountId: 'jira-par-1', displayName: 'Parity Jira' }));
        return;
      }
      if (url.pathname === '/rest/api/3/project/search') {
        res.end(JSON.stringify({ values: [{ id: '1', key: 'OPS', name: 'Operations' }] }));
        return;
      }
      if (url.pathname === '/rest/api/3/issue/OPS-77') {
        res.end(
          JSON.stringify({
            id: '77',
            key: 'OPS-77',
            fields: { summary: 'EU webhook latency', priority: { name: 'High' } },
          }),
        );
        return;
      }
      if (url.pathname === '/rest/api/3/search') {
        res.end(
          JSON.stringify({
            issues: [
              {
                id: '77',
                key: 'OPS-77',
                fields: {
                  summary: 'EU checkout webhook timeout',
                  description: 'Gateway payment timeout occurs under peak load.',
                  status: { name: 'Open' },
                  priority: { name: 'High' },
                },
              },
            ],
          }),
        );
        return;
      }
      if (req.method === 'POST' && url.pathname === '/rest/api/3/issue') {
        jiraCreateCount++;
        res.statusCode = 201;
        res.end(JSON.stringify({ id: '78', key: 'OPS-78' }));
        return;
      }

      // GitHub
      if (url.pathname === '/user') {
        res.end(JSON.stringify({ id: 9, login: 'acme-bot' }));
        return;
      }
      if (url.pathname === '/repos/acme/payments') {
        res.end(
          JSON.stringify({
            id: 42,
            full_name: 'acme/payments',
            description: 'Payments & webhook worker service',
            private: false,
            html_url: 'https://github.com/acme/payments',
            default_branch: 'main',
            open_issues_count: 3,
          }),
        );
        return;
      }
      if (url.pathname === '/repos/acme/payments/pulls') {
        res.end(
          JSON.stringify([
            {
              id: 501,
              number: 18,
              title: 'Increase checkout webhook timeout and backoff',
              body: 'Fixes EU payment gateway timeout issues.',
              state: 'open',
              html_url: 'https://github.com/acme/payments/pull/18',
              user: { login: 'alice' },
            },
          ]),
        );
        return;
      }
      if (url.pathname === '/repos/acme/payments/readme') {
        res.end(
          JSON.stringify({
            encoding: 'base64',
            content: Buffer.from('# Payments Service\nHandles Stripe webhooks.').toString('base64'),
          }),
        );
        return;
      }

      res.statusCode = 404;
      res.end('{}');
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockServer.address();
    if (typeof addr !== 'object' || addr === null) throw new Error('Mock bind failed');
    mockUrl = `http://127.0.0.1:${addr.port}`;

    pool = createDatabasePool({ connectionString: DATABASE_URL });
    const logger = createLogger({
      service: 'orbitdesk-api-parity-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      allowPrivateIntegrationUrlsForTest: true,
      readinessChecks: { postgres: () => checkDatabaseHealth(pool) },
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    await closeDatabasePool(pool);
  });

  it('covers GitHub sync, Jira discovery, dot-MCP tools, evidence separation, approval expiry, workflow cancel, and team/metrics', async () => {
    const suffix = randomUUID().slice(0, 8);

    // 1. Register owner & update profile / org settings
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `par-owner-${suffix}@example.com`,
        password: 'StrongPassword123!',
        displayName: 'Initial Owner',
        organizationName: `Initial Org ${suffix}`,
      })
      .expect(201);
    const token = reg.body.data.token as string;
    const orgId = reg.body.data.activeOrganization.id as string;

    await request(app)
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: 'Updated Owner' })
      .expect(200);

    await request(app)
      .patch(`/api/v1/organizations/${orgId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `Renamed Org ${suffix}` })
      .expect(200);

    // Invite + list + revoke invitation, and manage member role
    const inv1 = await request(app)
      .post(`/api/v1/organizations/${orgId}/invitations`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: `revoked-${suffix}@example.com`, role: 'member' })
      .expect(201);

    await request(app)
      .delete(`/api/v1/organizations/${orgId}/invitations/${inv1.body.data.invitation.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const membersRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(membersRes.body.data.members).toHaveLength(1);

    // 2. Connect Jira + project discovery + issue detail
    const jiraConn = await request(app)
      .post('/api/v1/integrations/jira/connect')
      .set('Authorization', `Bearer ${token}`)
      .send({ baseUrl: mockUrl, email: 'jira@acme.test', apiToken: 'tok-j' })
      .expect(201);
    const jiraConnId = jiraConn.body.data.connection.id as string;

    const projRes = await request(app)
      .get(`/api/v1/integrations/jira/${jiraConnId}/projects`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(projRes.body.data.projects[0].key).toBe('OPS');

    const issueRes = await request(app)
      .get(`/api/v1/integrations/jira/${jiraConnId}/issues/OPS-77`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(issueRes.body.data.issue.key).toBe('OPS-77');

    await request(app)
      .post(`/api/v1/integrations/jira/${jiraConnId}/sync`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    // 3. Connect & sync GitHub
    const ghConn = await request(app)
      .post('/api/v1/integrations/github/connect')
      .set('Authorization', `Bearer ${token}`)
      .send({ baseUrl: mockUrl, token: 'ghp_test', owner: 'acme', repo: 'payments' })
      .expect(201);
    const ghConnId = ghConn.body.data.connection.id as string;

    const ghSync = await request(app)
      .post(`/api/v1/integrations/github/${ghConnId}/sync`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ghSync.body.data.syncedCount).toBe(2);

    // 4. Knowledge status
    const kStatus = await request(app)
      .get('/api/v1/knowledge/status')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(kStatus.body.data.itemsByProvider.jira).toBe(1);
    expect(kStatus.body.data.itemsByProvider.github).toBe(2);

    // 5. Dot-namespaced MCP read call (github.get_pull_request)
    const mcpPr = await request(app)
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${token}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'github.get_pull_request',
          arguments: { owner: 'acme', repo: 'payments', pullNumber: 18 },
        },
      })
      .expect(200);
    expect(mcpPr.body.error).toBeUndefined();
    expect(mcpPr.body.result.structuredContent.external_id).toBe('gh:acme/payments#18');

    // 6. Evidence report separation in Assistant message
    const conv = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Evidence separation check' })
      .expect(201);
    const msg = await request(app)
      .post(`/api/v1/conversations/${conv.body.data.conversation.id}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Why is the checkout webhook timing out?' })
      .expect(201);

    expect(msg.body.data.message.verifiedFacts.length).toBeGreaterThanOrEqual(1);
    expect(msg.body.data.message.inferences.length).toBeGreaterThanOrEqual(1);
    expect(msg.body.data.message.recommendations.length).toBeGreaterThanOrEqual(1);
    expect(msg.body.data.message.unknowns.length).toBeGreaterThanOrEqual(1);

    // 7. Approval expiration blocks confirm (409) without calling Jira
    const expiredProposal = await request(app)
      .post('/api/v1/tool-executions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        toolName: 'jira.create_issue',
        expiresInSeconds: 1,
        input: {
          projectKey: 'OPS',
          summary: 'Expired task',
          description: 'Will expire before confirm',
        },
      })
      .expect(201);
    await new Promise((r) => setTimeout(r, 1200));
    await request(app)
      .post(`/api/v1/tool-executions/${expiredProposal.body.data.execution.id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    expect(jiraCreateCount).toBe(0);

    // 8. Workflow run + cancellation
    const wfStart = await request(app)
      .post('/api/v1/workflows/jira-triage')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectKey: 'OPS' })
      .expect(201);
    const wfId = wfStart.body.data.workflowRun.id as string;

    const cancelRes = await request(app)
      .post(`/api/v1/workflows/${wfId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cancelRes.body.data.status).toBe('cancelled');

    // Resuming cancelled workflow is rejected (409)
    await request(app)
      .post(`/api/v1/workflows/${wfId}/resume`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    // 9. Operational dashboard overview KPIs
    const overview = await request(app)
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(overview.body.data.workflows.cancelled).toBe(1);
    expect(overview.body.data.aiMetrics.monthlyAiRequests).toBeGreaterThanOrEqual(2);

    // 10. Save assistant evidence report -> verify unified GET /reports -> delete
    const saveReport = await request(app)
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Checkout Timeout Triage Report',
        sourceType: 'assistant',
        model: msg.body.data.message.model,
        summary: {
          answer: msg.body.data.message.content,
          verifiedFacts: msg.body.data.message.verifiedFacts,
          inferences: msg.body.data.message.inferences,
          recommendations: msg.body.data.message.recommendations,
          unknowns: msg.body.data.message.unknowns,
          citations: msg.body.data.message.citations,
        },
      })
      .expect(201);
    const savedId = saveReport.body.data.report.id as string;

    const unifiedReports = await request(app)
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (unifiedReports.body.data.reports as Array<{ id: string }>).some((r) => r.id === savedId),
    ).toBe(true);

    // 11. Tenant-isolated GraphQL API query
    const gqlRes = await request(app)
      .post('/api/v1/graphql')
      .set('Authorization', `Bearer ${token}`)
      .send({
        query:
          'query WorkspaceSnapshot { viewer { email role } overview { planCode activeConnections } knowledgeStatus { totalItems totalChunks } reports(limit: 5) { id title sourceType } }',
      })
      .expect(200);
    expect(gqlRes.body.data.errors).toBeUndefined();
    expect(gqlRes.body.data.data.viewer.role).toBe('owner');
    expect(gqlRes.body.data.data.knowledgeStatus.totalItems).toBe(3);
    expect(gqlRes.body.data.data.reports.length).toBeGreaterThanOrEqual(1);

    await request(app)
      .delete(`/api/v1/reports/${savedId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
