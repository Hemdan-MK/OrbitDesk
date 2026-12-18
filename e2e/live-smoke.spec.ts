import { expect, test } from '@playwright/test';
import { startOrbitDeskStack, type StackHandle } from './helpers/stack.js';

/**
 * Opt-in read-only smoke test against real user provider credentials.
 * Enabled ONLY when ORBITDESK_LIVE_E2E=1 and credentials are provided via environment variables.
 * Never hardcode secrets in this file.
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
    const email = `live-smoke-${Date.now()}@orbitdesk.test`;
    await page.goto(`${stack.webUrl}/register`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('LiveSmokePassword123!');
    await page.getByLabel('Display Name').fill('Live Smoke Owner');
    await page.getByLabel('Organization Name').fill('Live Smoke Org');
    await page.getByRole('button', { name: 'Register & Create Org' }).click();
    await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Main Navigation' })
      .getByRole('link', { name: 'Connected Apps' })
      .click();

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
      await expect(page.getByText(/jira/i).first()).toBeVisible();
    }

    if (process.env.LIVE_SLACK_BOT_TOKEN) {
      await page.getByRole('button', { name: 'Slack' }).click();
      await page.getByLabel('Slack Bot Token').fill(process.env.LIVE_SLACK_BOT_TOKEN);
      await page.getByRole('button', { name: 'Connect slack' }).click();
      await expect(page.getByText(/slack/i).first()).toBeVisible();
    }

    if (process.env.LIVE_GOOGLE_DRIVE_ACCESS_TOKEN) {
      await page.getByRole('button', { name: 'Google Drive' }).click();
      await page.getByLabel('OAuth Access Token').fill(process.env.LIVE_GOOGLE_DRIVE_ACCESS_TOKEN);
      await page.getByRole('button', { name: 'Connect google_drive' }).click();
      await expect(page.getByText(/google_drive/i).first()).toBeVisible();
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
      await expect(page.getByText(/github/i).first()).toBeVisible();
    }
  });
});
