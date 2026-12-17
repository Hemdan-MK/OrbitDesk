import { expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function waitForHttp(url: string, logs: string[] = [], timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}\nProcess logs:\n${logs.join('')}`);
}

test.describe('OrbitDesk Real-Browser E2E Workflow', () => {
  let mockJiraServer: Server;
  let mockJiraUrl: string;
  let createdIssuesCount = 0;

  let apiProc: ChildProcess;
  let workerProc: ChildProcess;
  let webProc: ChildProcess;

  const API_PORT = 4100;
  const WORKER_PORT = 4101;
  const WEB_PORT = 4173;
  const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

  test.beforeAll(async () => {
    // 1. Start mock Jira server
    mockJiraServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/rest/api/3/myself') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ accountId: 'jira-e2e-bot', displayName: 'Jira E2E Bot' }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/rest/api/3/project/search') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            values: [{ id: '10001', key: 'OPS', name: 'Operations' }],
          }),
        );
        return;
      }
      if (
        req.method === 'GET' &&
        (url.pathname === '/rest/api/3/search' || url.pathname === '/rest/api/3/search/jql')
      ) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            issues: [
              {
                id: '201',
                key: 'OPS-201',
                fields: {
                  summary: 'Checkout webhook timeout returns 504 on burst load',
                  description: 'Payment webhook gateway times out after 10s.',
                  priority: { name: 'High' },
                  status: { name: 'In Progress' },
                  updated: '2026-12-17T00:00:00.000Z',
                },
              },
              {
                id: '202',
                key: 'OPS-202',
                fields: {
                  summary: 'Billing webhook timeout retries exhaust worker queue',
                  description: 'Duplicate webhook deliveries time out upstream.',
                  priority: { name: 'High' },
                  status: { name: 'Open' },
                  updated: '2026-12-17T00:05:00.000Z',
                },
              },
            ],
          }),
        );
        return;
      }
      if (req.method === 'POST' && url.pathname === '/rest/api/3/issue') {
        createdIssuesCount += 1;
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: `10${createdIssuesCount}`,
            key: `OPS-30${createdIssuesCount}`,
            self: `${mockJiraUrl}/rest/api/3/issue/OPS-30${createdIssuesCount}`,
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      mockJiraServer.listen(0, '127.0.0.1', () => {
        const addr = mockJiraServer.address();
        if (addr && typeof addr === 'object') {
          mockJiraUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const sharedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk',
      REDIS_URL: 'redis://127.0.0.1:6379',
      OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:9000',
      OBJECT_STORAGE_BUCKET: 'orbitdesk-dev',
      OBJECT_STORAGE_ACCESS_KEY: 'rustfsadmin',
      OBJECT_STORAGE_SECRET_KEY: 'rustfsadmin',
      SESSION_SECRET: 'e2e-session-secret-minimum-32-chars-value',
      ACCESS_TOKEN_SECRET: 'e2e-access-token-secret-min-32-chars-val',
      ENCRYPTION_MASTER_KEY: 'e2e-encryption-master-key-min-32-chars!!',
      LLM_PROVIDER: 'local_deterministic',
      PORT: String(API_PORT),
      WORKER_HEALTH_PORT: String(WORKER_PORT),
      WEB_ORIGIN: WEB_URL,
      VITE_API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    };

    const apiLogs: string[] = [];
    const workerLogs: string[] = [];
    const webLogs: string[] = [];

    // 2. Spawn compiled API, compiled Worker, and Vite Web server
    apiProc = spawn('node', ['apps/api/dist/server.js'], {
      cwd: ROOT_DIR,
      env: sharedEnv,
      stdio: 'pipe',
    });
    apiProc.stderr?.on('data', (d) => apiLogs.push(String(d)));

    workerProc = spawn('node', ['apps/worker/dist/index.js'], {
      cwd: ROOT_DIR,
      env: sharedEnv,
      stdio: 'pipe',
    });
    workerProc.stderr?.on('data', (d) => workerLogs.push(String(d)));

    webProc = spawn(
      'node',
      [
        path.join(ROOT_DIR, 'node_modules/vite/bin/vite.js'),
        '--host',
        '127.0.0.1',
        '--port',
        String(WEB_PORT),
        '--strictPort',
      ],
      {
        cwd: path.join(ROOT_DIR, 'apps/web'),
        env: sharedEnv,
        stdio: 'pipe',
      },
    );
    webProc.stderr?.on('data', (d) => webLogs.push(String(d)));

    await Promise.all([
      waitForHttp(`http://127.0.0.1:${API_PORT}/ready`, apiLogs),
      waitForHttp(`http://127.0.0.1:${WORKER_PORT}/health`, workerLogs),
      waitForHttp(WEB_URL, webLogs),
    ]);
  });

  test.afterAll(async () => {
    apiProc?.kill();
    workerProc?.kill();
    webProc?.kill();
    await new Promise<void>((resolve) => {
      if (mockJiraServer) {
        mockJiraServer.close(() => resolve());
      } else {
        resolve();
      }
    });
  });

  test('register org -> connect Jira -> sync -> run workflow -> approve action -> verify report & audit', async ({
    page,
  }) => {
    const uniqueEmail = `e2e-owner-${Date.now()}@orbitdesk.test`;

    // 1. Register & Create Organization
    await page.goto(`${WEB_URL}/register`);
    await page.getByLabel('Email').fill(uniqueEmail);
    await page.getByLabel('Password').fill('E2ePassword123!');
    await page.getByLabel('Display Name').fill('E2E Owner');
    await page.getByLabel('Organization Name').fill('E2E Acme Corp');
    await page.getByRole('button', { name: 'Register & Create Org' }).click();

    await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Main Navigation' });

    // 2. Navigate to Connected Applications & Connect Jira + Sync
    await nav.getByRole('link', { name: 'Connected Apps' }).click();
    await expect(page.getByRole('heading', { name: 'Connected Applications' })).toBeVisible();

    await page.getByLabel('Jira Site URL').fill(mockJiraUrl);
    await page.getByLabel('Jira Account Email').fill('bot@orbitdesk.test');
    await page.getByLabel('Jira API Token').fill('jira-e2e-token-123');
    await page.getByRole('button', { name: 'Connect jira' }).click();

    await expect(page.getByText('Jira E2E Bot')).toBeVisible();
    await page.getByRole('button', { name: 'Sync' }).click();
    await expect(page.getByText('OPS-201')).toBeVisible();

    // 3. Navigate to Workflows & Run Jira Triage Workflow
    await nav.getByRole('link', { name: 'Workflows' }).click();
    await expect(page.getByRole('heading', { name: 'Workflow Execution History' })).toBeVisible();
    await page.getByLabel('Target Jira Project Key').fill('OPS');
    await page.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();

    await expect(page.getByText('awaiting_approval').first()).toBeVisible({ timeout: 20_000 });
    expect(createdIssuesCount).toBe(0);

    // 4. Navigate to Approval Center & Approve Proposed Action
    await nav.getByRole('link', { name: 'Approval Center' }).click();
    await expect(page.getByRole('heading', { name: 'Approval Center' })).toBeVisible();
    await expect(page.getByText('jira.create_issue').first()).toBeVisible();

    await page.getByRole('button', { name: 'Approve & Execute' }).first().click();
    await expect(page.getByText('succeeded').first()).toBeVisible();
    expect(createdIssuesCount).toBe(1);

    // 5. Verify Evidence-Backed Reports
    await nav.getByRole('link', { name: 'Evidence Reports' }).click();
    await expect(page.getByRole('heading', { name: 'Evidence-Backed Reports' })).toBeVisible();
    await expect(page.getByText('Verified Facts').first()).toBeVisible();

    // 6. Verify Audit Logs
    await nav.getByRole('link', { name: 'Audit Logs' }).click();
    await expect(page.getByRole('heading', { name: 'Audit Logs' })).toBeVisible();
    await expect(page.getByText('tool.confirmed_and_executed').first()).toBeVisible();
  });
});
