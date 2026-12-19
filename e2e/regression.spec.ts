import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { startMockProviders, type MockProvidersHandle } from './helpers/mock-providers.js';
import { startOrbitDeskStack, type StackHandle } from './helpers/stack.js';

test.describe.serial('OrbitDesk Full-Application Regression Suite', () => {
  let mocks: MockProvidersHandle;
  let stack: StackHandle;
  let ownerContext: BrowserContext;
  let ownerPage: Page;

  let uniqueSuffix = '';
  let ownerEmail = '';
  const ownerPassword = 'RegPassword123!';
  let memberEmail = '';
  const memberPassword = 'RegPassword123!';
  const pageErrors: string[] = [];

  let orgAId = '';
  let inviteTokenForMember = '';

  test.beforeAll(async ({ browser }) => {
    uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    ownerEmail = `reg-owner-${uniqueSuffix}@orbitdesk.test`;
    memberEmail = `reg-member-${uniqueSuffix}@orbitdesk.test`;
    mocks = await startMockProviders();
    stack = await startOrbitDeskStack();
    ownerContext = await browser.newContext();
    ownerPage = await ownerContext.newPage();
    ownerPage.on('pageerror', (err) => pageErrors.push(err.message));
  });

  test.afterAll(async () => {
    if (pageErrors.length > 0) {
      console.error('Captured browser pageerrors:', pageErrors);
    }
    await ownerContext?.close();
    await stack?.stop();
    await mocks?.close();
  });

  test('1. Auth, system health, multi-tenant org switching, and org/profile settings', async () => {
    // 1a. /login renders System Health & Readiness cleanly and rejects invalid credentials
    await ownerPage.goto(`${stack.webUrl}/login`);
    await expect(
      ownerPage.getByRole('heading', { name: 'System Health & Readiness' }),
    ).toBeVisible();
    await expect(ownerPage.getByText('ready').first()).toBeVisible();

    await ownerPage.getByLabel('Email').fill(ownerEmail);
    await ownerPage.getByLabel('Password').fill('WrongPassword123!');
    await ownerPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(ownerPage.getByRole('alert').first()).toBeVisible();

    // 1b. Register Owner + Org A
    await ownerPage.getByRole('link', { name: /Register/i }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Create Organization' })).toBeVisible();
    await ownerPage.getByLabel('Email').fill(ownerEmail);
    await ownerPage.getByLabel('Password').fill(ownerPassword);
    await ownerPage.getByLabel('Display Name').fill('Regression Owner');
    await ownerPage.getByLabel('Organization Name').fill('Alpha Ops Org');
    await ownerPage.getByRole('button', { name: 'Register & Create Org' }).click();

    await expect(ownerPage.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();
    orgAId = await ownerPage.locator('#org-switcher').inputValue();
    expect(orgAId).toBeTruthy();

    // 1c. Onboarding: Create Org B, then switch back to Org A via #org-switcher
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });
    await nav.getByRole('link', { name: 'Settings' }).click();
    await ownerPage.getByRole('tab', { name: 'Onboarding' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Organization Onboarding' })).toBeVisible();

    await ownerPage.getByLabel('Organization Name').fill('Beta Sandbox Org');
    await ownerPage.getByRole('button', { name: 'Create Organization' }).click();
    await expect(ownerPage.getByText(/Created and switched to "Beta Sandbox Org"/)).toBeVisible();

    await ownerPage.locator('#org-switcher').selectOption(orgAId);
    await expect(ownerPage.locator('#org-switcher')).toHaveValue(orgAId);

    // 1d. Organization & Profile Settings persistence
    await ownerPage.getByRole('tab', { name: 'Organization' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Organization Settings' })).toBeVisible();
    await ownerPage.getByLabel('Organization Name').fill('Alpha Ops Enterprise');
    await ownerPage.getByRole('button', { name: 'Save Organization' }).click();
    await expect(ownerPage.getByText('Organization settings updated.')).toBeVisible();

    await ownerPage.getByRole('tab', { name: 'Profile' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'User Profile Settings' })).toBeVisible();
    await ownerPage.getByLabel('Display Name').fill('Regression Owner Updated');
    await ownerPage.getByRole('button', { name: 'Save Profile' }).click();
    await expect(ownerPage.getByText('Profile updated.')).toBeVisible();

    await ownerPage.goto(`${stack.webUrl}/settings/profile`);
    await expect(ownerPage.getByLabel('Display Name')).toHaveValue('Regression Owner Updated');
  });

  test('2. Connect and sync all 4 integrations (Jira, Slack, Drive, GitHub) and verify knowledge index', async () => {
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });
    await nav.getByRole('link', { name: 'Connected Apps' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Connected Applications' })).toBeVisible();

    // 2a. Jira Cloud
    await ownerPage.getByRole('button', { name: 'Jira Cloud' }).click();
    await ownerPage.getByLabel('Jira Site URL').fill(mocks.jiraUrl);
    await ownerPage.getByLabel('Jira Account Email').fill('jira-bot@orbitdesk.test');
    await ownerPage.getByLabel('Jira API Token').fill('jira-reg-token');
    await ownerPage.getByRole('button', { name: 'Connect jira' }).click();
    await expect(ownerPage.getByText('Jira (Jira E2E Bot)')).toBeVisible();

    // 2b. Slack
    await ownerPage.getByRole('button', { name: 'Slack' }).click();
    await ownerPage.getByLabel('Slack API URL').fill(mocks.slackUrl);
    await ownerPage.getByLabel('Slack Bot Token').fill('xoxb-reg-slack-token');
    await ownerPage.getByRole('button', { name: 'Connect slack' }).click();
    await expect(ownerPage.getByText('Slack (Acme Slack)')).toBeVisible();

    // 2c. Google Drive (also archives into live RustFS S3 storage)
    await ownerPage.getByRole('button', { name: 'Google Drive' }).click();
    await ownerPage.getByLabel('Google API URL').fill(mocks.driveUrl);
    await ownerPage.getByLabel('OAuth Access Token').fill('ya29-reg-drive-token');
    await ownerPage.getByRole('button', { name: 'Connect google_drive' }).click();
    await expect(ownerPage.getByText('Google Drive (Drive E2E User)')).toBeVisible();

    // 2d. GitHub
    await ownerPage.getByRole('button', { name: 'GitHub' }).click();
    await ownerPage.getByLabel('GitHub API URL').fill(mocks.githubUrl);
    await ownerPage.getByLabel('Owner / Org').fill('acme');
    await ownerPage.getByLabel('Repository').fill('payments');
    await ownerPage.getByLabel('Personal Access / App Token').fill('ghp-reg-github-token');
    await ownerPage.getByRole('button', { name: 'Connect github' }).click();
    await expect(ownerPage.getByText('GitHub (acme/payments)')).toBeVisible();

    // Sync all 4 connections sequentially
    const providersInUi = ['jira', 'slack', 'google_drive', 'github'];
    for (const provider of providersInUi) {
      const row = ownerPage
        .locator('section')
        .filter({ hasText: 'Active Connections' })
        .locator('li')
        .filter({ hasText: new RegExp(`^${provider}\\s`, 'i') })
        .first();
      await row.getByRole('button', { name: 'Sync' }).click();
      await expect(row.getByText(/Last synced:/i)).toBeVisible();
    }

    await expect(ownerPage.getByText('OPS-201')).toBeVisible();
    await expect(ownerPage.getByText('OPS-202')).toBeVisible();

    // Navigate to Synced Jira History sub-page under Workflows & Reports
    await nav.getByRole('link', { name: 'Synced Jira History' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Synced Jira History' })).toBeVisible();
    await expect(ownerPage.getByText('OPS-201').first()).toBeVisible();

    // Verify Knowledge & Sync status and cross-platform search
    await nav.getByRole('link', { name: 'Knowledge & Sync' }).click();
    await expect(
      ownerPage.getByRole('heading', { name: 'Knowledge & Synchronization Status' }),
    ).toBeVisible();

    for (const provider of providersInUi) {
      await expect(
        ownerPage
          .locator('div.rounded-xl')
          .filter({ has: ownerPage.getByText(provider, { exact: true }) })
          .filter({ hasText: /[1-9]\d* items/i })
          .first(),
      ).toBeVisible();
    }

    await ownerPage
      .getByPlaceholder('Search indexed issues, Slack messages, Drive docs, and PRs…')
      .fill('webhook timeout');
    await ownerPage.getByRole('button', { name: 'Search' }).click();
    await expect(
      ownerPage.getByText(/OPS-201|payments-ops|webhook-runbook/i).first(),
    ).toBeVisible();

    // Owner CAN retrieve restricted executive document
    await ownerPage
      .getByPlaceholder('Search indexed issues, Slack messages, Drive docs, and PRs…')
      .fill('boardpricingsecret');
    await ownerPage.getByRole('button', { name: 'Search' }).click();
    await expect(ownerPage.getByText(/board-pricing-secret|exec-incident/i).first()).toBeVisible();
  });

  test('3. Team invitations, revoke, role update, and server-side RBAC + ACL isolation', async ({
    browser,
  }) => {
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });
    await nav.getByRole('link', { name: 'Team & Roles' }).click();
    await expect(
      ownerPage.getByRole('heading', { name: 'Team & Permissions Management' }),
    ).toBeVisible();

    const inviteSection = ownerPage.locator('section').filter({ hasText: 'Invite Team Member' });
    await inviteSection.getByLabel('Email').fill(memberEmail);
    await inviteSection.getByLabel('Role').selectOption('member');
    await inviteSection.getByRole('button', { name: 'Send Invitation' }).click();

    const tokenParagraph = ownerPage.getByText(/Generated single-use token:/);
    await expect(tokenParagraph).toBeVisible();
    const tokenText = (await tokenParagraph.textContent()) ?? '';
    const tokenMatch = /Generated single-use token:\s*(\S+)/.exec(tokenText);
    expect(tokenMatch?.[1]).toBeTruthy();
    inviteTokenForMember = tokenMatch![1]!;

    // Create and revoke a second throwaway invitation
    const revokeEmail = `revoked-${uniqueSuffix}@orbitdesk.test`;
    await inviteSection.getByLabel('Email').fill(revokeEmail);
    await inviteSection.getByRole('button', { name: 'Send Invitation' }).click();
    const revokeRow = ownerPage.locator('li').filter({ hasText: revokeEmail });
    await revokeRow.getByRole('button', { name: 'Revoke' }).click();
    await expect(revokeRow.getByText('revoked')).toBeVisible();

    // Open a separate isolated browser context for invited Member
    const memberCtx = await browser.newContext();
    const memberPage = await memberCtx.newPage();
    try {
      await memberPage.goto(`${stack.webUrl}/register`);
      await memberPage.getByLabel('Email').fill(memberEmail);
      await memberPage.getByLabel('Password').fill(memberPassword);
      await memberPage.getByLabel('Display Name').fill('Invited Member');
      await memberPage.getByLabel('Organization Name').fill('Member Personal Org');
      await memberPage.getByRole('button', { name: 'Register & Create Org' }).click();
      await expect(memberPage.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

      const memberNav = memberPage.getByRole('navigation', { name: 'Main Navigation' });
      await memberNav.getByRole('link', { name: 'Settings' }).click();
      await memberPage.getByRole('tab', { name: 'Onboarding' }).click();
      await memberPage.getByLabel('Invitation Token').fill(inviteTokenForMember);
      await memberPage.getByRole('button', { name: 'Accept Invitation' }).click();
      await expect(memberPage.getByText('Joined organization with role "member".')).toBeVisible();

      // Switch member context to Alpha Ops Enterprise (Org A)
      await memberPage.locator('#org-switcher').selectOption(orgAId);
      await expect(memberPage.locator('#org-switcher')).toHaveValue(orgAId);

      // ACL Check: Member MUST NOT see restricted #exec-incident or board-pricing-secret.txt
      await memberNav.getByRole('link', { name: 'Knowledge & Sync' }).click();
      await memberPage
        .getByPlaceholder('Search indexed issues, Slack messages, Drive docs, and PRs…')
        .fill('boardpricingsecret');
      await memberPage.getByRole('button', { name: 'Search' }).click();
      await memberPage.waitForTimeout(400);
      await expect(memberPage.getByText(/board-pricing-secret|exec-incident/i)).toHaveCount(0);

      // RBAC Check: Member MUST be blocked from /audit (audit:read is owner/admin only)
      await memberNav.getByRole('link', { name: 'Audit Logs' }).click();
      await expect(memberPage.getByRole('alert')).toBeVisible();
    } finally {
      await memberCtx.close();
    }

    // Owner reloads Team & Roles to see newly accepted member, then upgrades member -> manager
    await ownerPage.reload();
    const memberSelect = ownerPage.getByLabel(`Role for ${memberEmail}`);
    await expect(memberSelect).toBeVisible();
    await memberSelect.selectOption('manager');
    await ownerPage.reload();
    await expect(ownerPage.getByLabel(`Role for ${memberEmail}`)).toHaveValue('manager');
  });

  test('4. Grounded AI Assistant: evidence separation with citations and deterministic abstention', async () => {
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });
    await nav.getByRole('link', { name: 'AI Assistant' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'AI Workflow Assistant' })).toBeVisible();

    const promptInput = ownerPage.getByPlaceholder(
      'Find unresolved high-priority payment issues from Jira and check Slack/Drive context…',
    );

    // 4a. Supported query
    await promptInput.fill('Why are payment webhook timeouts happening?');
    await ownerPage.getByRole('button', { name: 'Ask OrbitDesk' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Verified Facts' }).first()).toBeVisible();
    await expect(ownerPage.getByRole('heading', { name: 'Inferences' }).first()).toBeVisible();
    await expect(ownerPage.getByRole('heading', { name: 'Recommendations' }).first()).toBeVisible();
    await expect(ownerPage.getByText(/OPS-201|OPS-202/).first()).toBeVisible();

    // 4b. Unsupported query triggers deterministic abstention
    await promptInput.fill('zqxj Mars colony catering menu schedule');
    await ownerPage.getByRole('button', { name: 'Ask OrbitDesk' }).click();
    await expect(ownerPage.getByText('Abstained: insufficient evidence')).toBeVisible();
  });

  test('5. Durable BullMQ workflows, Approval Center (approve & reject), and Evidence Reports', async () => {
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });

    // 5a. Launch Workflow #1 -> awaits approval -> mock Jira write count stays 0
    await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
    await expect(
      ownerPage.getByRole('heading', { name: 'Workflow Execution History' }),
    ).toBeVisible();
    await ownerPage.getByLabel('Target Jira Project Key').fill('OPS');
    await ownerPage.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
    await expect(ownerPage.getByText('awaiting_approval').first()).toBeVisible({ timeout: 25_000 });
    expect(mocks.getCreatedIssuesCount()).toBe(0);

    // 5b. Approve Workflow #1 action -> executes mock Jira POST once
    await ownerPage.getByRole('link', { name: 'Review in Approval Center' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Approval Center' })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Approve & Execute' }).first().click();
    await expect(ownerPage.getByText('succeeded').first()).toBeVisible();
    expect(mocks.getCreatedIssuesCount()).toBe(1);

    // 5c. Launch Workflow #2 -> Reject action -> mock Jira write count remains 1
    await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
    await ownerPage.getByLabel('Target Jira Project Key').fill('OPS');
    await ownerPage.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
    await expect(ownerPage.getByText('Status: awaiting_approval')).toBeVisible({ timeout: 25_000 });

    await ownerPage.getByRole('link', { name: 'Review in Approval Center' }).click();
    await ownerPage.getByRole('button', { name: 'Reject' }).first().click();
    await expect(ownerPage.getByText('rejected').first()).toBeVisible();
    expect(mocks.getCreatedIssuesCount()).toBe(1);

    // 5d. Verify unified Evidence Reports tab
    await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
    await ownerPage.getByRole('tab', { name: 'Evidence Reports' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Evidence-Backed Reports' })).toBeVisible();
    await expect(ownerPage.getByText('Verified Facts').first()).toBeVisible();
    await expect(ownerPage.getByText('Inferences').first()).toBeVisible();
    await expect(ownerPage.getByText('Recommendations').first()).toBeVisible();
    await expect(ownerPage.getByText('Unknowns').first()).toBeVisible();
    await expect(ownerPage.getByText('Citations').first()).toBeVisible();
  });

  test('6. Usage & Billing, Audit Logs across providers, and Sign-out route protection', async () => {
    const nav = ownerPage.getByRole('navigation', { name: 'Main Navigation' });

    // 6a. Usage & Billing
    await nav.getByRole('link', { name: 'Usage & Billing' }).click();
    await expect(
      ownerPage.getByRole('heading', { name: 'Usage & Subscription Dashboard' }),
    ).toBeVisible();
    await expect(ownerPage.getByText('free')).toBeVisible();

    await ownerPage.getByRole('button', { name: 'Upgrade to Pro' }).click();
    await expect(ownerPage.getByText(/Checkout session/i)).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Fill Test Card 4242' }).click();
    await ownerPage.getByRole('button', { name: 'Pay $49.00 & Subscribe' }).click();
    await expect(ownerPage.getByText(/Pro Subscription Active/i)).toBeVisible();
    await expect(ownerPage.getByRole('button', { name: 'Upgrade to Pro' })).toHaveCount(0);

    await ownerPage.getByRole('button', { name: 'Cancel at Period End' }).click();
    await expect(ownerPage.getByText('Subscription marked to cancel at period end.')).toBeVisible();

    await ownerPage.getByRole('button', { name: 'Subscription Cancel Now' }).click();
    await expect(
      ownerPage.getByText('Subscription canceled immediately and reverted to Starter (free) plan.'),
    ).toBeVisible();
    await expect(ownerPage.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible();

    // 6b. Audit Logs (most recent 50 events cover billing, approvals, workflows, invitations, and syncs)
    await nav.getByRole('link', { name: 'Audit Logs' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Audit Logs' })).toBeVisible();
    await expect(ownerPage.getByText('billing.subscription_canceled_now').first()).toBeVisible();
    await expect(ownerPage.getByText('billing.cancel_requested').first()).toBeVisible();
    await expect(ownerPage.getByText('billing.checkout_initiated').first()).toBeVisible();
    await expect(ownerPage.getByText('tool.rejected').first()).toBeVisible();
    await expect(ownerPage.getByText('tool.confirmed_and_executed').first()).toBeVisible();
    await expect(ownerPage.getByText('member.role_updated').first()).toBeVisible();
    await expect(ownerPage.getByText('integration.github.sync').first()).toBeVisible();
    await expect(ownerPage.getByText('integration.google_drive.sync').first()).toBeVisible();

    // 6c. Sign out & protected route guard
    await ownerPage.getByRole('button', { name: 'Sign out' }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Sign In to Workspace' })).toBeVisible();
    await ownerPage.goto(`${stack.webUrl}/approvals`);
    await expect(ownerPage).toHaveURL(/\/login$/);
  });
});
