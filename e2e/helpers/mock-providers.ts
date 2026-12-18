import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export interface MockProvidersHandle {
  jiraUrl: string;
  slackUrl: string;
  driveUrl: string;
  githubUrl: string;
  getCreatedIssuesCount: () => number;
  getCreatedIssuePayloads: () => Array<Record<string, unknown>>;
  resetCounters: () => void;
  close: () => Promise<void>;
}

async function readBodyJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function listenEphemeral(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'mock server error' }));
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr !== 'object') {
    throw new Error('Failed to bind mock HTTP server');
  }
  return { server, url: `http://127.0.0.1:${addr.port}` };
}

export async function startMockProviders(): Promise<MockProvidersHandle> {
  let createdIssuesCount = 0;
  const createdIssuePayloads: Array<Record<string, unknown>> = [];

  // 1. Mock Jira Cloud REST v3 server
  const jira = await listenEphemeral(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/rest/api/3/myself') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accountId: 'jira-e2e-bot', displayName: 'Jira E2E Bot' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/rest/api/3/project/search') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ values: [{ id: '10001', key: 'OPS', name: 'Operations' }] }));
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
                project: { key: 'OPS', name: 'Operations' },
                issuetype: { name: 'Incident' },
                assignee: { displayName: 'Elena Vance', emailAddress: 'elena@orbitdesk.demo' },
                reporter: { displayName: 'Marcus Chen', emailAddress: 'marcus@orbitdesk.demo' },
                creator: { displayName: 'Marcus Chen' },
                labels: ['payments', 'webhooks', 'p1'],
                created: '2026-12-16T09:15:00.000Z',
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
                project: { key: 'OPS', name: 'Operations' },
                issuetype: { name: 'Bug' },
                assignee: { displayName: 'Devon Brooks', emailAddress: 'devon@orbitdesk.demo' },
                reporter: { displayName: 'Priya Nair', emailAddress: 'priya@orbitdesk.demo' },
                creator: { displayName: 'Priya Nair' },
                labels: ['billing', 'queue', 'retry'],
                created: '2026-12-16T14:40:00.000Z',
                updated: '2026-12-17T00:05:00.000Z',
              },
            },
          ],
        }),
      );
      return;
    }
    if (req.method === 'POST' && url.pathname === '/rest/api/3/issue') {
      const payload = await readBodyJson(req);
      createdIssuesCount += 1;
      createdIssuePayloads.push(payload);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: `10${createdIssuesCount}`,
          key: `OPS-30${createdIssuesCount}`,
          self: `${jira.url}/rest/api/3/issue/OPS-30${createdIssuesCount}`,
        }),
      );
      return;
    }
    if (req.method === 'POST' && /\/rest\/api\/3\/issue\/[^/]+\/comment$/.test(url.pathname)) {
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'comment-e2e-1' }));
      return;
    }
    if (req.method === 'PUT' && /\/rest\/api\/3\/issue\/[^/]+$/.test(url.pathname)) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Mock Jira route not found' }));
  });

  // 2. Mock Slack Web API server (includes public + private channel for ACL testing)
  const slack = await listenEphemeral((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/api/auth.test') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({ ok: true, team_id: 'T-E2E-1', team: 'Acme Slack', user_id: 'U-BOT' }),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/conversations.list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          channels: [
            { id: 'C-PUB', name: 'payments-ops', is_private: false },
            {
              id: 'C-PRIV',
              name: 'exec-incident',
              is_private: true,
              allowedPrincipals: ['role:owner', 'role:admin'],
            },
          ],
        }),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/conversations.history') {
      const ch = url.searchParams.get('channel');
      res.writeHead(200, { 'content-type': 'application/json' });
      if (ch === 'C-PRIV') {
        res.end(
          JSON.stringify({
            ok: true,
            messages: [
              {
                ts: '1700000002.000100',
                user: 'ceo',
                text: 'Confidential boardpricingsecret acquisition freeze discussion.',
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
              ts: '1700000001.000100',
              user: 'oncall-eng',
              text: 'Checkout webhook timeout confirmed in EU payment cluster.',
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
  });

  // 3. Mock Google Drive v3 API server (org file + restricted executive file)
  const drive = await listenEphemeral((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/drive/v3/about') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          user: { emailAddress: 'drive-e2e@orbitdesk.test', displayName: 'Drive E2E User' },
        }),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/drive/v3/files') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          files: [
            {
              id: 'drive-pub-1',
              name: 'webhook-runbook.txt',
              mimeType: 'text/plain',
              webViewLink: 'https://drive.google.com/file/d/drive-pub-1/view',
              modifiedTime: '2026-12-17T00:00:00.000Z',
              restricted: false,
            },
            {
              id: 'drive-priv-1',
              name: 'board-pricing-secret.txt',
              mimeType: 'text/plain',
              webViewLink: 'https://drive.google.com/file/d/drive-priv-1/view',
              modifiedTime: '2026-12-17T00:00:00.000Z',
              restricted: true,
              allowedPrincipals: ['role:owner', 'role:admin'],
            },
          ],
        }),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/drive/v3/files/drive-pub-1') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('Webhook timeout mitigation playbook: increase worker pool timeout and add DLQ.');
      return;
    }
    if (req.method === 'GET' && url.pathname === '/drive/v3/files/drive-priv-1') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('Top secret boardpricingsecret acquisition merger terms for owner eyes only.');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  // 4. Mock GitHub REST API server
  const github = await listenEphemeral((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/user') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 9001, login: 'e2e-octocat' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/repos/acme/payments') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 5001,
          full_name: 'acme/payments',
          description: 'Payments service and webhook dispatcher',
          private: false,
          html_url: 'https://github.com/acme/payments',
          default_branch: 'main',
          open_issues_count: 2,
          updated_at: '2026-12-17T00:00:00.000Z',
        }),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/repos/acme/payments/pulls') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify([
          {
            id: 7001,
            number: 42,
            title: 'Fix webhook timeout backoff in payment dispatcher',
            body: 'Applies jittered exponential backoff for 504 gateway timeouts.',
            state: 'open',
            html_url: 'https://github.com/acme/payments/pull/42',
            updated_at: '2026-12-17T00:10:00.000Z',
            user: { login: 'e2e-octocat' },
          },
        ]),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/repos/acme/payments/readme') {
      const readmeText = '# acme/payments\nHandles checkout webhooks and payment gateway retries.';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          encoding: 'base64',
          content: Buffer.from(readmeText, 'utf8').toString('base64'),
        }),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  return {
    jiraUrl: jira.url,
    slackUrl: slack.url,
    driveUrl: drive.url,
    githubUrl: github.url,
    getCreatedIssuesCount: () => createdIssuesCount,
    getCreatedIssuePayloads: () => createdIssuePayloads,
    resetCounters: () => {
      createdIssuesCount = 0;
      createdIssuePayloads.length = 0;
    },
    close: async () => {
      await Promise.all([
        new Promise<void>((r) => jira.server.close(() => r())),
        new Promise<void>((r) => slack.server.close(() => r())),
        new Promise<void>((r) => drive.server.close(() => r())),
        new Promise<void>((r) => github.server.close(() => r())),
      ]);
    },
  };
}
