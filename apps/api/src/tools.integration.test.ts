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

describe('Milestone 4: MCP Tool Registry, Human Approval Gate & Idempotency', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;
  let mockJiraServer: Server;
  let mockJiraUrl: string;
  let jiraIssueCreateCalls = 0;

  beforeAll(async () => {
    mockJiraServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('content-type', 'application/json');

      if (req.method === 'GET' && url.pathname === '/rest/api/3/myself') {
        res.end(JSON.stringify({ accountId: 'jira-tools-1', displayName: 'Tools Jira' }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/rest/api/3/issue') {
        jiraIssueCreateCalls++;
        res.statusCode = 201;
        res.end(JSON.stringify({ id: '9001', key: `OPS-${900 + jiraIssueCreateCalls}` }));
        return;
      }

      res.statusCode = 404;
      res.end('{}');
    });

    await new Promise<void>((resolve) => mockJiraServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockJiraServer.address();
    if (typeof addr !== 'object' || addr === null) throw new Error('Mock Jira bind failed');
    mockJiraUrl = `http://127.0.0.1:${addr.port}`;

    pool = createDatabasePool({ connectionString: DATABASE_URL });
    const logger = createLogger({
      service: 'orbitdesk-api-tools-test',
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

  it('gates Jira write tools behind approval, enforces RBAC/tenant isolation, and replays idempotently', async () => {
    const suffix = randomUUID().slice(0, 8);
    const password = 'StrongPassword123!';

    const regA = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `tools-a-${suffix}@example.com`,
        password,
        displayName: 'Owner A',
        organizationName: `Tools Org A ${suffix}`,
      })
      .expect(201);
    const tokenA = regA.body.data.token as string;
    const orgAId = regA.body.data.activeOrganization.id as string;

    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `tools-b-${suffix}@example.com`,
        password,
        displayName: 'Owner B',
        organizationName: `Tools Org B ${suffix}`,
      })
      .expect(201);
    const tokenB = regB.body.data.token as string;

    // Invite member into Org A
    const memberEmail = `tools-member-${suffix}@example.com`;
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
        organizationName: `Member Personal ${suffix}`,
      })
      .expect(201);
    const memberToken = regMember.body.data.token as string;
    await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ token: inviteRes.body.data.inviteToken })
      .expect(200);

    // Connect Jira in Org A
    await request(app)
      .post('/api/v1/integrations/jira/connect')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ baseUrl: mockJiraUrl, email: 'bot@acme.test', apiToken: 'tok-xyz' })
      .expect(201);

    // Direct MCP call for write tool MUST be blocked (-32003)
    const directMcpWrite = await request(app)
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'jira_create_issue',
          arguments: {
            projectKey: 'OPS',
            summary: 'Direct bypass attempt',
            description: 'Must not execute',
          },
        },
      })
      .expect(200);
    expect(directMcpWrite.body.error.code).toBe(-32003);
    expect(jiraIssueCreateCalls).toBe(0);

    // Unlisted tool & malformed arguments are rejected
    await request(app)
      .post('/api/v1/tool-executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ toolName: 'unknown_tool', input: {} })
      .expect(400);

    await request(app)
      .post('/api/v1/tool-executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        toolName: 'jira_create_issue',
        input: { projectKey: 'bad', summary: 'x', description: 'y' },
      })
      .expect(400);

    // Propose valid jira_create_issue -> stays pending_approval; Jira NOT called yet
    const proposeRes = await request(app)
      .post('/api/v1/tool-executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        toolName: 'jira_create_issue',
        idempotencyKey: `idem-${suffix}`,
        input: {
          projectKey: 'OPS',
          summary: 'Add webhook retry backoff',
          description: 'Grounded in PAY-11 and PAY-12 timeouts.',
          priority: 'High',
        },
      })
      .expect(201);

    const executionId = proposeRes.body.data.execution.id as string;
    expect(proposeRes.body.data.execution.status).toBe('pending_approval');
    expect(jiraIssueCreateCalls).toBe(0);

    // Member cannot confirm (403)
    await request(app)
      .post(`/api/v1/tool-executions/${executionId}/confirm`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    // Org B owner cannot confirm Org A execution (404)
    await request(app)
      .post(`/api/v1/tool-executions/${executionId}/confirm`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // Owner A confirms -> Jira called ONCE
    const confirm1 = await request(app)
      .post(`/api/v1/tool-executions/${executionId}/confirm`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(confirm1.body.data.idempotentReplay).toBe(false);
    expect(confirm1.body.data.execution.status).toBe('succeeded');
    expect(confirm1.body.data.execution.output.key).toBe('OPS-901');
    expect(jiraIssueCreateCalls).toBe(1);

    // Replay confirm -> idempotent replay, Jira still called ONCE
    const confirm2 = await request(app)
      .post(`/api/v1/tool-executions/${executionId}/confirm`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(confirm2.body.data.idempotentReplay).toBe(true);
    expect(confirm2.body.data.execution.output.key).toBe('OPS-901');
    expect(jiraIssueCreateCalls).toBe(1);

    // Reject path
    const proposeReject = await request(app)
      .post('/api/v1/tool-executions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        toolName: 'jira_create_issue',
        idempotencyKey: `idem-reject-${suffix}`,
        input: {
          projectKey: 'OPS',
          summary: 'Rejected follow-up',
          description: 'Should never run.',
        },
      })
      .expect(201);

    const rejectRes = await request(app)
      .post(`/api/v1/tool-executions/${proposeReject.body.data.execution.id}/reject`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(rejectRes.body.data.execution.status).toBe('rejected');
    expect(jiraIssueCreateCalls).toBe(1);
  });
});
