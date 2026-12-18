import { expect, test } from '@playwright/test';
import { startOrbitDeskStack, type StackHandle } from './helpers/stack.js';

/**
 * Opt-in read-only smoke test against real user provider credentials.
 * Enabled ONLY when ORBITDESK_LIVE_E2E=1 and credentials are provided via environment variables.
 * Never hardcode secrets in this file, and never perform write mutations on live external accounts.
 */
test.describe('OrbitDesk Opt-In Live Integration Smoke', () => {
  test.skip(
    process.env.ORBITDESK_LIVE_E2E !== '1',
    'Set ORBITDESK_LIVE_E2E=1 and LIVE_* env vars to run live integration smoke tests.',
  );

  let stack: StackHandle;

  test.beforeAll(async () => {
    stack = await startOrbitDeskStack({ apiPort: 4110, workerPort: 4111, webPort: 4174 });
  });

  test.afterAll(async () => {
    await stack?.stop();
  });

  test('connects and syncs configured live Jira / Slack / Drive / GitHub accounts read-only', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const email = `live-smoke-${Date.now()}@orbitdesk.test`;
    await page.goto(`${stack.webUrl}/register`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('LiveSmokePassword123!');
    await page.getByLabel('Display Name').fill('Live Smoke Owner');
    await page.getByLabel('Organization Name').fill('Live Smoke Org');
    await page.getByRole('button', { name: 'Register & Create Org' }).click();
    await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Main Navigation' });
    await nav.getByRole('link', { name: 'Connected Apps' }).click();
    await expect(page.getByRole('heading', { name: 'Connected Applications' })).toBeVisible();

    const syncedProviders: string[] = [];

    async function expectConnected(provider: string) {
      const row = page
        .locator('section')
        .filter({ hasText: 'Active Connections' })
        .locator('li')
        .filter({ hasText: new RegExp(`^${provider}\\s`, 'i') })
        .first();
      await expect(row).toBeVisible({ timeout: 25_000 });
      syncedProviders.push(provider);
    }

    if (
      process.env.LIVE_JIRA_URL &&
      process.env.LIVE_JIRA_EMAIL &&
      process.env.LIVE_JIRA_API_TOKEN
    ) {
      await page.getByRole('button', { name: 'Jira Cloud' }).click();
      await page.getByLabel('Jira Site URL').fill(process.env.LIVE_JIRA_URL);
      await page.getByLabel('Jira Account Email').fill(process.env.LIVE_JIRA_EMAIL);
      await page.getByLabel('Jira API Token').fill(process.env.LIVE_JIRA_API_TOKEN);
      await page.getByRole('button', { name: 'Connect jira' }).click();
      await expectConnected('jira');
    }

    if (process.env.LIVE_SLACK_BOT_TOKEN) {
      await page.getByRole('button', { name: 'Slack' }).click();
      await page.getByLabel('Slack Bot Token').fill(process.env.LIVE_SLACK_BOT_TOKEN);
      await page.getByRole('button', { name: 'Connect slack' }).click();
      await expectConnected('slack');
    }

    if (process.env.LIVE_GOOGLE_DRIVE_ACCESS_TOKEN) {
      await page.getByRole('button', { name: 'Google Drive' }).click();
      await page.getByLabel('OAuth Access Token').fill(process.env.LIVE_GOOGLE_DRIVE_ACCESS_TOKEN);
      await page.getByRole('button', { name: 'Connect google_drive' }).click();
      await expectConnected('google_drive');
    }

    if (
      process.env.LIVE_GITHUB_OWNER &&
      process.env.LIVE_GITHUB_REPO &&
      process.env.LIVE_GITHUB_TOKEN
    ) {
      await page.getByRole('button', { name: 'GitHub' }).click();
      await page.getByLabel('Owner / Org').fill(process.env.LIVE_GITHUB_OWNER);
      await page.getByLabel('Repository').fill(process.env.LIVE_GITHUB_REPO);
      await page.getByLabel('Personal Access / App Token').fill(process.env.LIVE_GITHUB_TOKEN);
      await page.getByRole('button', { name: 'Connect github' }).click();
      await expectConnected('github');
    }

    expect(syncedProviders.length).toBeGreaterThan(0);

    for (const provider of syncedProviders) {
      const row = page
        .locator('section')
        .filter({ hasText: 'Active Connections' })
        .locator('li')
        .filter({ hasText: new RegExp(`^${provider}\\s`, 'i') })
        .first();
      await expect(row).toBeVisible({ timeout: 25_000 });
      await row.getByRole('button', { name: 'Sync' }).click();
      await expect(row.getByText(/Last synced:/i)).toBeVisible({ timeout: 60_000 });
    }

    await nav.getByRole('link', { name: 'Knowledge & Sync' }).click();
    await expect(
      page.getByRole('heading', { name: 'Knowledge & Synchronization Status' }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
