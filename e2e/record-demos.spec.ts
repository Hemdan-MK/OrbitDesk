import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockProviders, type MockProvidersHandle } from './helpers/mock-providers.js';
import { ROOT_DIR, startOrbitDeskStack, type StackHandle } from './helpers/stack.js';

const OUT_DIR = path.join(ROOT_DIR, 'demo-videos');

async function showCaption(page: Page, title: string, detail: string): Promise<void> {
  await page.evaluate(
    ([stepTitle, stepDetail]) => {
      const id = 'orbitdesk-demo-caption';
      let box = document.getElementById(id);
      if (!box) {
        box = document.createElement('div');
        box.id = id;
        Object.assign(box.style, {
          position: 'fixed',
          bottom: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: '2147483647',
          background: 'rgba(15, 23, 42, 0.92)',
          color: '#f8fafc',
          padding: '10px 18px',
          borderRadius: '10px',
          border: '1px solid rgba(99, 102, 241, 0.65)',
          boxShadow: '0 10px 25px rgba(0, 0, 0, 0.25)',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '13px',
          lineHeight: '1.35',
          maxWidth: '760px',
          pointerEvents: 'none',
        });
        document.body.appendChild(box);
      }
      box.replaceChildren();
      const titleEl = document.createElement('div');
      titleEl.textContent = stepTitle;
      Object.assign(titleEl.style, {
        fontWeight: '700',
        color: '#a5b4fc',
        fontSize: '12px',
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
      });
      const detailEl = document.createElement('div');
      detailEl.textContent = stepDetail;
      detailEl.style.marginTop = '2px';
      box.appendChild(titleEl);
      box.appendChild(detailEl);
    },
    [title, detail],
  );
}

async function pause(page: Page, ms = 1300): Promise<void> {
  await page.waitForTimeout(ms);
}

async function recordModuleVideo(
  browser: Browser,
  tmpDir: string,
  filename: string,
  sessionJson: string | null,
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
  });

  if (sessionJson) {
    await context.addInitScript((serialized) => {
      window.localStorage.setItem('orbitdesk_session_v1', serialized);
    }, sessionJson);
  }

  const page = await context.newPage();
  const video = page.video();
  try {
    await run(page);
    await pause(page, 1400);
  } finally {
    await page.close();
    await context.close();
    if (video) {
      await video.saveAs(path.join(OUT_DIR, filename));
    }
  }
}

test.describe.serial('OrbitDesk Module Walkthrough Video Recorder', () => {
  test.skip(
    process.env.ORBITDESK_RECORD_DEMOS !== '1',
    'Run via `npm run record:demos` to generate paced module walkthrough videos.',
  );

  let mocks: MockProvidersHandle;
  let stack: StackHandle;
  let tmpVideoDir: string;

  const uniqueSuffix = Date.now();
  const ownerEmail = `demo-owner-${uniqueSuffix}@orbitdesk.test`;
  const ownerPassword = 'DemoPassword123!';
  const memberEmail = `demo-member-${uniqueSuffix}@orbitdesk.test`;
  const memberPassword = 'DemoPassword123!';

  let ownerSessionJson = '';
  let orgAId = '';

  test.beforeAll(async () => {
    mkdirSync(OUT_DIR, { recursive: true });
    tmpVideoDir = mkdirSync(path.join(os.tmpdir(), `orbitdesk-videos-${uniqueSuffix}`), {
      recursive: true,
    })!;
    mocks = await startMockProviders();
    stack = await startOrbitDeskStack({ apiPort: 4120, workerPort: 4121, webPort: 4175 });
  });

  test.afterAll(async () => {
    await stack?.stop();
    await mocks?.close();
    if (tmpVideoDir) {
      rmSync(tmpVideoDir, { recursive: true, force: true });
    }
  });

  test('records 01-module-a-auth-tenancy-settings.webm', async ({ browser }) => {
    test.setTimeout(90_000);
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '01-module-a-auth-tenancy-settings.webm',
      null,
      async (page) => {
        await page.goto(`${stack.webUrl}/login`);
        await expect(
          page.getByRole('heading', { name: 'System Health & Readiness' }),
        ).toBeVisible();
        await showCaption(
          page,
          'Module A · Multi-Tenant SaaS Foundation',
          'Live System Health & Readiness checks API, PostgreSQL (pgvector), and Redis on sign-in.',
        );
        await pause(page, 1600);

        await page.getByRole('link', { name: /Register/i }).click();
        await showCaption(
          page,
          'Module A · Register Organization',
          'Create an account and provision an isolated owner tenant workspace.',
        );
        await page.getByLabel('Email').fill(ownerEmail);
        await page.getByLabel('Password').fill(ownerPassword);
        await page.getByLabel('Display Name').fill('Demo Owner');
        await page.getByLabel('Organization Name').fill('OrbitDesk Ops');
        await pause(page, 1000);
        await page.getByRole('button', { name: 'Register & Create Org' }).click();

        await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();
        orgAId = await page.locator('#org-switcher').inputValue();
        await showCaption(
          page,
          'Module A · Operations Dashboard',
          'Workspace KPIs: connected apps, workflow success rates, pending approvals, and AI usage.',
        );
        await pause(page, 1600);

        const nav = page.getByRole('navigation', { name: 'Main Navigation' });
        await nav.getByRole('link', { name: 'Settings' }).click();
        await page.getByRole('tab', { name: 'Onboarding' }).click();
        await showCaption(
          page,
          'Module A · Organization Onboarding',
          'Create a second organization and switch active tenant context without losing isolation.',
        );
        await page.getByLabel('Organization Name').fill('OrbitDesk Sandbox');
        await page.getByRole('button', { name: 'Create Organization' }).click();
        await expect(page.getByText(/Created and switched to "OrbitDesk Sandbox"/)).toBeVisible();
        await pause(page, 1200);

        await page.locator('#org-switcher').selectOption(orgAId);
        await expect(page.locator('#org-switcher')).toHaveValue(orgAId);
        await pause(page, 1000);

        await page.getByRole('tab', { name: 'Organization' }).click();
        await page.getByLabel('Organization Name').fill('OrbitDesk Enterprise');
        await page.getByRole('button', { name: 'Save Organization' }).click();
        await expect(page.getByText('Organization settings updated.')).toBeVisible();
        await showCaption(
          page,
          'Module A · Organization & Profile Settings',
          'Organization name and user profile persist cleanly per tenant.',
        );
        await pause(page, 1000);

        await page.getByRole('tab', { name: 'Profile' }).click();
        await page.getByLabel('Display Name').fill('Hemdan Owner');
        await page.getByRole('button', { name: 'Save Profile' }).click();
        await expect(page.getByText('Profile updated.')).toBeVisible();

        ownerSessionJson =
          (await page.evaluate(() => window.localStorage.getItem('orbitdesk_session_v1'))) ?? '';
        expect(ownerSessionJson).toBeTruthy();
      },
    );
  });

  test('records 02-module-b-integrations-connect-sync.webm', async ({ browser }) => {
    test.setTimeout(90_000);
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '02-module-b-integrations-connect-sync.webm',
      ownerSessionJson,
      async (page) => {
        await page.goto(`${stack.webUrl}/integrations`);
        await expect(page.getByRole('heading', { name: 'Connected Applications' })).toBeVisible();
        await showCaption(
          page,
          'Module B · Integration Management',
          'Connecting Jira, Slack, Google Drive, and GitHub with SSRF validation & AES-256-GCM storage.',
        );
        await pause(page, 1200);

        // Jira
        await page.getByRole('button', { name: 'Jira Cloud' }).click();
        await page.getByLabel('Jira Site URL').fill(mocks.jiraUrl);
        await page.getByLabel('Jira Account Email').fill('jira-bot@orbitdesk.test');
        await page.getByLabel('Jira API Token').fill('demo-jira-token');
        await page.getByRole('button', { name: 'Connect jira' }).click();
        await expect(page.getByText('Jira (Jira E2E Bot)')).toBeVisible();
        await pause(page, 700);

        // Slack
        await page.getByRole('button', { name: 'Slack' }).click();
        await page.getByLabel('Slack API URL').fill(mocks.slackUrl);
        await page.getByLabel('Slack Bot Token').fill('xoxb-demo-slack-token');
        await page.getByRole('button', { name: 'Connect slack' }).click();
        await expect(page.getByText('Slack (Acme Slack)')).toBeVisible();
        await pause(page, 700);

        // Google Drive
        await page.getByRole('button', { name: 'Google Drive' }).click();
        await page.getByLabel('Google API URL').fill(mocks.driveUrl);
        await page.getByLabel('OAuth Access Token').fill('ya29-demo-drive-token');
        await page.getByRole('button', { name: 'Connect google_drive' }).click();
        await expect(page.getByText('Google Drive (Drive E2E User)')).toBeVisible();
        await pause(page, 700);

        // GitHub
        await page.getByRole('button', { name: 'GitHub' }).click();
        await page.getByLabel('GitHub API URL').fill(mocks.githubUrl);
        await page.getByLabel('Owner / Org').fill('acme');
        await page.getByLabel('Repository').fill('payments');
        await page.getByLabel('Personal Access / App Token').fill('ghp-demo-github-token');
        await page.getByRole('button', { name: 'Connect github' }).click();
        await expect(page.getByText('GitHub (acme/payments)')).toBeVisible();

        await showCaption(
          page,
          'Module B · Synchronizing All 4 Providers',
          'Syncing issues, channel transcripts, Drive files (archived to RustFS S3), and GitHub PRs.',
        );
        for (const provider of ['jira', 'slack', 'google_drive', 'github']) {
          const row = page
            .locator('section')
            .filter({ hasText: 'Active Connections' })
            .locator('li')
            .filter({ hasText: new RegExp(`^${provider}\\s`, 'i') })
            .first();
          await row.getByRole('button', { name: 'Sync' }).click();
          await expect(row.getByText(/Last synced:/i)).toBeVisible();
          await pause(page, 600);
        }

        await expect(page.getByText('OPS-201')).toBeVisible();
        await page.getByText('OPS-201').scrollIntoViewIfNeeded();
        await showCaption(
          page,
          'Module B · Synced External Items',
          'Jira issues OPS-201 and OPS-202 appear immediately with priority, status, and visibility.',
        );
      },
    );
  });

  test('records 03-module-c-knowledge-and-acl-search.webm', async ({ browser }) => {
    test.setTimeout(60_000);
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '03-module-c-knowledge-and-acl-search.webm',
      ownerSessionJson,
      async (page) => {
        await page.goto(`${stack.webUrl}/knowledge`);
        await expect(
          page.getByRole('heading', { name: 'Knowledge & Synchronization Status' }),
        ).toBeVisible();
        for (const provider of ['jira', 'slack', 'google_drive', 'github']) {
          await expect(
            page
              .locator('div.rounded-xl')
              .filter({ has: page.getByText(provider, { exact: true }) })
              .filter({ hasText: /[1-9]\d* items/i })
              .first(),
          ).toBeVisible();
        }
        await showCaption(
          page,
          'Module C · Knowledge & Context Engine',
          'Hybrid pgvector + lexical index counts across Jira, Slack, Google Drive, and GitHub.',
        );
        await pause(page, 1600);

        const searchInput = page.getByPlaceholder(
          'Search indexed issues, Slack messages, Drive docs, and PRs…',
        );
        await searchInput.fill('webhook timeout');
        await page.getByRole('button', { name: 'Search' }).click();
        await expect(page.getByText(/OPS-201|payments-ops|webhook-runbook/i).first()).toBeVisible();
        await showCaption(
          page,
          'Module C · Cross-Platform Hybrid Search',
          'Retrieves ranked Jira, Slack, Drive, and GitHub chunks with similarity scores and source refs.',
        );
        await pause(page, 1600);

        await searchInput.fill('boardpricingsecret');
        await page.getByRole('button', { name: 'Search' }).click();
        await expect(page.getByText(/board-pricing-secret|exec-incident/i).first()).toBeVisible();
        await showCaption(
          page,
          'Module C · Source-Level ACL Awareness',
          'Owner role retrieves restricted Slack #exec-incident & Drive docs (filtered from non-privileged roles).',
        );
      },
    );
  });

  test('records 04-module-d-grounded-ai-assistant.webm', async ({ browser }) => {
    test.setTimeout(60_000);
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '04-module-d-grounded-ai-assistant.webm',
      ownerSessionJson,
      async (page) => {
        await page.goto(`${stack.webUrl}/assistant`);
        await expect(page.getByRole('heading', { name: 'AI Workflow Assistant' })).toBeVisible();
        await showCaption(
          page,
          'Module D · Grounded AI Orchestration',
          'Untrusted sources are XML-framed; replies separate Verified Facts, Inferences, and Recommendations.',
        );
        await pause(page, 1200);

        const promptInput = page.getByPlaceholder(
          'Find unresolved high-priority payment issues from Jira and check Slack/Drive context…',
        );
        await promptInput.fill('Why are payment webhook timeouts happening?');
        await page.getByRole('button', { name: 'Ask OrbitDesk' }).click();
        await expect(page.getByRole('heading', { name: 'Verified Facts' }).first()).toBeVisible();
        await pause(page, 2000);

        await showCaption(
          page,
          'Module D · Deterministic Abstention Guardrail',
          'When no authorized evidence supports a query, OrbitDesk abstains cleanly instead of hallucinating.',
        );
        await promptInput.fill('zqxj Mars colony catering menu schedule');
        await page.getByRole('button', { name: 'Ask OrbitDesk' }).click();
        await expect(page.getByText('Abstained: insufficient evidence')).toBeVisible();
      },
    );
  });

  test('records 05-module-efgh-workflows-approvals-reports.webm', async ({ browser }) => {
    test.setTimeout(90_000);
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '05-module-efgh-workflows-approvals-reports.webm',
      ownerSessionJson,
      async (page) => {
        await page.goto(`${stack.webUrl}/workflows`);
        await expect(
          page.getByRole('heading', { name: 'Workflow Execution History' }),
        ).toBeVisible();
        await showCaption(
          page,
          'Modules E–G · Durable Multi-Step Workflow',
          'Launching BullMQ Jira triage: fetches OPS issues, analyzes recurring incidents, and pauses before writes.',
        );
        await page.getByLabel('Target Jira Project Key').fill('OPS');
        await page.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
        await expect(page.getByText('awaiting_approval').first()).toBeVisible({ timeout: 25_000 });
        await pause(page, 1600);

        await page.getByRole('link', { name: 'Review in Approval Center' }).click();
        await expect(page.getByRole('heading', { name: 'Approval Center' })).toBeVisible();
        await showCaption(
          page,
          'Module F · Human-in-the-Loop Approval Gate',
          'Review exact MCP payload & expiry before approving: click Approve & Execute to run the write tool.',
        );
        await pause(page, 1400);
        await page.getByRole('button', { name: 'Approve & Execute' }).first().click();
        await expect(page.getByText('succeeded').first()).toBeVisible();
        await pause(page, 1600);

        const nav = page.getByRole('navigation', { name: 'Main Navigation' });
        await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
        await page.getByLabel('Target Jira Project Key').fill('OPS');
        await page.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
        await expect(page.getByText('Status: awaiting_approval')).toBeVisible({ timeout: 25_000 });
        await page.getByRole('link', { name: 'Review in Approval Center' }).click();
        await showCaption(
          page,
          'Module F · Rejecting Proposed Actions',
          'Clicking Reject cancels external execution safely with zero Jira side effects.',
        );
        await pause(page, 1000);
        await page.getByRole('button', { name: 'Reject' }).first().click();
        await expect(page.getByText('rejected').first()).toBeVisible();
        await pause(page, 1400);

        await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
        await page.getByRole('tab', { name: 'Evidence Reports' }).click();
        await expect(page.getByRole('heading', { name: 'Evidence-Backed Reports' })).toBeVisible();
        await expect(page.getByText('Verified Facts').first()).toBeVisible();
        await showCaption(
          page,
          'Module H · Evidence-Backed Reports',
          'Every workflow report distinguishes Verified Facts, Inferences, Recommendations, Unknowns, and Citations.',
        );
      },
    );
  });

  test('records 06-module-governance-team-rbac-billing-audit.webm', async ({ browser }) => {
    test.setTimeout(90_000);
    let capturedInviteToken = '';
    await recordModuleVideo(
      browser,
      tmpVideoDir,
      '06-module-governance-team-rbac-billing-audit.webm',
      ownerSessionJson,
      async (page) => {
        await page.goto(`${stack.webUrl}/settings/team`);
        await expect(
          page.getByRole('heading', { name: 'Team & Permissions Management' }),
        ).toBeVisible();
        await showCaption(
          page,
          'Module A & Security · Team RBAC & Invitations',
          'Owner invites a Member with single-use token and demonstrates invitation revocation.',
        );
        const inviteSection = page.locator('section').filter({ hasText: 'Invite Team Member' });
        await inviteSection.getByLabel('Email').fill(memberEmail);
        await inviteSection.getByLabel('Role').selectOption('member');
        await inviteSection.getByRole('button', { name: 'Send Invitation' }).click();

        const tokenParagraph = page.getByText(/Generated single-use token:/);
        await expect(tokenParagraph).toBeVisible();
        const match = /Generated single-use token:\s*(\S+)/.exec(
          (await tokenParagraph.textContent()) ?? '',
        );
        capturedInviteToken = match![1]!;
        await pause(page, 1200);

        const nav = page.getByRole('navigation', { name: 'Main Navigation' });
        await nav.getByRole('link', { name: 'Usage & Billing' }).click();
        await expect(
          page.getByRole('heading', { name: 'Usage & Subscription Dashboard' }),
        ).toBeVisible();
        await showCaption(
          page,
          'Module I · Usage Quotas & Subscription Controls',
          'Live monthly AI requests, workflow runs, and token counts tracked server-side.',
        );
        await pause(page, 1400);
        await page.getByRole('button', { name: 'Upgrade to Pro' }).click();
        await expect(page.getByText(/Checkout session/i)).toBeVisible();
        await pause(page, 1000);

        await nav.getByRole('link', { name: 'Audit Logs' }).click();
        await expect(page.getByRole('heading', { name: 'Audit Logs' })).toBeVisible();
        await expect(page.getByText('tool.confirmed_and_executed').first()).toBeVisible();
        await showCaption(
          page,
          'Module H · Append-Only Audit Trail',
          'Every connection, sync, approval decision, workflow run, and billing action is audited per tenant.',
        );
        await pause(page, 1600);

        await page.getByRole('button', { name: 'Sign out' }).click();
        await expect(page.getByRole('heading', { name: 'Sign In to Workspace' })).toBeVisible();

        // Register invited member in the same recorded window to demonstrate server-side RBAC block
        await page.getByRole('link', { name: /Register/i }).click();
        await page.getByLabel('Email').fill(memberEmail);
        await page.getByLabel('Password').fill(memberPassword);
        await page.getByLabel('Display Name').fill('Restricted Member');
        await page.getByLabel('Organization Name').fill('Member Personal Org');
        await page.getByRole('button', { name: 'Register & Create Org' }).click();
        await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

        const mNav = page.getByRole('navigation', { name: 'Main Navigation' });
        await mNav.getByRole('link', { name: 'Settings' }).click();
        await page.getByRole('tab', { name: 'Onboarding' }).click();
        await page.getByLabel('Invitation Token').fill(capturedInviteToken);
        await page.getByRole('button', { name: 'Accept Invitation' }).click();
        await expect(page.getByText('Joined organization with role "member".')).toBeVisible();
        await page.locator('#org-switcher').selectOption(orgAId);
        await expect(page.locator('#org-switcher')).toHaveValue(orgAId);

        await mNav.getByRole('link', { name: 'Audit Logs' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await showCaption(
          page,
          'Security · Server-Enforced RBAC Boundary',
          'Non-admin Member receives a server 403 error when accessing owner/admin Audit Logs.',
        );
      },
    );
  });
});
