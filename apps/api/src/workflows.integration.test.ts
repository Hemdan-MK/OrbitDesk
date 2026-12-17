import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PassThrough } from 'node:stream';
import { Queue, Worker } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DeterministicLocalLlmProvider,
  executeJiraTriageWorkflow,
  type JiraTriageJobPayload,
} from '@orbitdesk/ai';
import { checkDatabaseHealth, closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import { DeterministicLocalEmbeddingProvider } from '@orbitdesk/integrations';
import { createLogger } from '@orbitdesk/observability';
import type { Pool } from 'pg';
import { createApp } from './app.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';

function parseRedisConnection(redisUrl: string) {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    maxRetriesPerRequest: null,
  };
}

describe('Milestone 5: Durable BullMQ Workflows & Checkpoint Recovery (Real Postgres + Redis)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;
  let mockJiraServer: Server;
  let mockJiraUrl: string;
  let queue: Queue<JiraTriageJobPayload>;
  let worker: Worker<JiraTriageJobPayload>;
  let jiraSearchCalls = 0;
  let jiraCreateCalls = 0;

  beforeAll(async () => {
    const queueName = `orbitdesk-wf-test-${randomUUID().slice(0, 8)}`;

    mockJiraServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      res.setHeader('content-type', 'application/json');

      if (req.method === 'GET' && url.pathname === '/rest/api/3/myself') {
        res.end(JSON.stringify({ accountId: 'jira-wf-1', displayName: 'Workflow Jira' }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/rest/api/3/search') {
        jiraSearchCalls++;
        res.end(
          JSON.stringify({
            issues: [
              {
                id: '5001',
                key: 'OPS-501',
                fields: {
                  summary: 'Webhook timeout on EU payment worker',
                  description: 'Repeated 504 payment gateway timeout.',
                  status: { name: 'Open' },
                  priority: { name: 'High' },
                },
              },
              {
                id: '5002',
                key: 'OPS-502',
                fields: {
                  summary: 'Payment webhook retry storm',
                  description: 'Payment gateway timeout triggers duplicate retries.',
                  status: { name: 'Open' },
                  priority: { name: 'Highest' },
                },
              },
            ],
          }),
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/rest/api/3/issue') {
        jiraCreateCalls++;
        res.statusCode = 201;
        res.end(JSON.stringify({ id: '5999', key: `OPS-${5900 + jiraCreateCalls}` }));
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
      service: 'orbitdesk-api-wf-test',
      level: 'silent',
      destination: new PassThrough(),
    });
    const masterKey = 'orbitdesk-dev-only-encryption-master-key-do-not-use-in-prod';
    const embeddingProvider = new DeterministicLocalEmbeddingProvider();
    const llmProvider = new DeterministicLocalLlmProvider();
    const connection = parseRedisConnection(REDIS_URL);

    queue = new Queue<JiraTriageJobPayload>(queueName, { connection });
    worker = new Worker<JiraTriageJobPayload>(
      queueName,
      async (job) =>
        executeJiraTriageWorkflow(
          {
            pool,
            encryptionMasterKey: masterKey,
            embeddingProvider,
            llmProvider,
            logger,
            allowPrivateForTest: true,
          },
          job.data,
        ),
      { connection, concurrency: 2 },
    );

    await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);

    app = createApp({
      config: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' },
      logger,
      pool,
      workflowQueue: queue,
      encryptionMasterKey: masterKey,
      embeddingProvider,
      llmProvider,
      allowPrivateIntegrationUrlsForTest: true,
      readinessChecks: {
        postgres: () => checkDatabaseHealth(pool),
      },
    });
  });

  afterAll(async () => {
    await worker.close();
    await queue.close();
    await new Promise<void>((resolve) => mockJiraServer.close(() => resolve()));
    await closeDatabasePool(pool);
  });

  async function waitForStatus(token: string, runId: string, targets: string[]) {
    for (let i = 0; i < 40; i++) {
      const res = await request(app)
        .get(`/api/v1/workflows/${runId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      if (targets.includes(res.body.data.workflowRun.status as string)) {
        return res.body.data;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Workflow ${runId} did not reach ${targets.join(',')}`);
  }

  it('executes full 8-step vertical slice via BullMQ and recovers from step failure without re-running completed steps', async () => {
    const suffix = randomUUID().slice(0, 8);
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `wf-owner-${suffix}@example.com`,
        password: 'StrongPassword123!',
        displayName: 'Workflow Owner',
        organizationName: `Workflow Org ${suffix}`,
      })
      .expect(201);
    const token = reg.body.data.token as string;

    await request(app)
      .post('/api/v1/integrations/jira/connect')
      .set('Authorization', `Bearer ${token}`)
      .send({ baseUrl: mockJiraUrl, email: 'wf@acme.test', apiToken: 'wf-tok' })
      .expect(201);

    // Part A: Full vertical slice
    const startRes = await request(app)
      .post('/api/v1/workflows/jira-triage')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectKey: 'OPS' })
      .expect(202);
    const runId = startRes.body.data.workflowRun.id as string;

    const awaiting = await waitForStatus(token, runId, ['awaiting_approval']);
    expect(awaiting.workflowRun.summary.citations.length).toBeGreaterThanOrEqual(2);
    expect(awaiting.toolExecutions).toHaveLength(1);
    expect(awaiting.toolExecutions[0].status).toBe('pending_approval');
    expect(jiraCreateCalls).toBe(0);

    // Human approves proposed Jira follow-up task
    const execId = awaiting.toolExecutions[0].id as string;
    const confirmRes = await request(app)
      .post(`/api/v1/tool-executions/${execId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(confirmRes.body.data.execution.status).toBe('succeeded');
    expect(jiraCreateCalls).toBe(1);

    // Resume workflow to finalize
    await request(app)
      .post(`/api/v1/workflows/${runId}/resume`)
      .set('Authorization', `Bearer ${token}`)
      .expect(202);

    const completed = await waitForStatus(token, runId, ['completed']);
    expect(completed.steps.map((s: { stepName: string }) => s.stepName)).toEqual([
      'fetch_jira_issues',
      'analyze_recurring_problems',
      'propose_followup_actions',
      'finalize_approvals',
    ]);

    // Part B: Fault injection & checkpoint recovery
    const searchCallsBeforeFault = jiraSearchCalls;
    const faultStart = await request(app)
      .post('/api/v1/workflows/jira-triage')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectKey: 'OPS', simulateStep2FailureOnce: true })
      .expect(202);
    const faultRunId = faultStart.body.data.workflowRun.id as string;

    const failedState = await waitForStatus(token, faultRunId, ['failed']);
    expect(jiraSearchCalls).toBe(searchCallsBeforeFault + 1);
    expect(failedState.steps[0].status).toBe('completed');
    expect(failedState.steps[1].status).toBe('failed');

    // Resume after failure: Step 1 MUST NOT re-call Jira search!
    await request(app)
      .post(`/api/v1/workflows/${faultRunId}/resume`)
      .set('Authorization', `Bearer ${token}`)
      .expect(202);

    const recovered = await waitForStatus(token, faultRunId, ['awaiting_approval']);
    expect(jiraSearchCalls).toBe(searchCallsBeforeFault + 1);
    expect(recovered.steps[1].status).toBe('completed');
    expect(recovered.steps[1].attempts).toBe(2);
  }, 20_000);
});
