import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startMockProviders, type MockProvidersHandle } from './helpers/mock-providers.js';
import { ROOT_DIR, startOrbitDeskStack, type StackHandle } from './helpers/stack.js';

const SCREENSHOTS_DIR = path.join(ROOT_DIR, 'docs', 'screenshots');

const SCREENSHOT_ITEMS = [
  {
    file: '00-login-liquid-glass.png',
    title: 'Sign In — macOS Tahoe Liquid Glass',
    badge: 'Auth & Health',
    caption:
      'Split-panel macOS Tahoe Liquid Glass sign-in page with capability highlights, live API/PostgreSQL/Redis readiness probe, and creator portfolio attribution footer.',
  },
  {
    file: '01-dashboard-liquid-glass.png',
    title: 'Operations Dashboard — macOS Tahoe Liquid Glass',
    badge: 'Executive Overview',
    caption:
      'Translucent Liquid Glass command center featuring real-time Recharts telemetry, indexed vector chunk distribution, connected sync pulse, pending approval queue, and quick playbooks.',
  },
  {
    file: '02-ai-assistant-studio.png',
    title: 'AI Workflow Assistant Studio',
    badge: 'Evidence-Backed RAG',
    caption:
      'Full-height split chat studio with thread filtering, chronological evidence-backed responses (Verified Facts, Inferences, Recommendations, Citations), source filters, and Save to Reports.',
  },
  {
    file: '03-workflows-and-reports.png',
    title: 'Durable Workflow Execution & Evidence Reports',
    badge: 'BullMQ Checkpoints',
    caption:
      'Independently scrollable workflow runs list paired with a pinned run detail header, step-by-step BullMQ recovery checkpoints, and unified Evidence Reports.',
  },
  {
    file: '04-jira-sync-history.png',
    title: 'Synced Jira History & Forensic Explorer',
    badge: 'Traceability',
    caption:
      'Dedicated audit view under Workflows & Reports with search, project/priority/who/date filters, assignee/reporter metadata, ACL visibility badges, payload inspector, and CSV export.',
  },
  {
    file: '05-approval-center.png',
    title: 'Human-in-the-Loop Approval Center',
    badge: 'Safety Gate',
    caption:
      'All AI-proposed external mutations (such as Jira follow-up issue creation) pause in pending approval until explicitly approved or rejected by an authorized member.',
  },
  {
    file: '06-knowledge-graphql.png',
    title: 'Knowledge Index & Tenant-Isolated GraphQL Explorer',
    badge: 'Data & API',
    caption:
      'Per-provider knowledge index health, Recharts vector chunk analytics, ACL-enforced semantic search, and an interactive tenant-scoped GraphQL Explorer.',
  },
  {
    file: '07-billing-embedded-checkout.png',
    title: 'Usage & Billing with Embedded Checkout',
    badge: 'SaaS Governance',
    caption:
      'Stripe Embedded Checkout integration, server-side monthly quota meters, AI latency & cost telemetry, and immediate or period-end cancellation controls.',
  },
  {
    file: '08-dashboard-graphite-dark.png',
    title: 'Linear Graphite Theme Mode',
    badge: 'Dark Workspace',
    caption:
      'One-click theme switcher transitions the entire OrbitDesk workspace cleanly between Apple Liquid Glass, Linear Graphite, and Editorial Paper.',
  },
];

function buildShowcaseHtml(): string {
  const cardsHtml = SCREENSHOT_ITEMS.map(
    (item, idx) => `
      <article class="card" data-idx="${idx}">
        <div class="chrome">
          <div class="dots"><span></span><span></span><span></span></div>
          <span class="badge">${item.badge}</span>
        </div>
        <button class="shot-btn" type="button" onclick="openLightbox('${item.file}', '${item.title.replaceAll("'", "\\'")}', '${item.caption.replaceAll("'", "\\'")}')">
          <img src="./${item.file}" alt="${item.title}" loading="lazy" />
        </button>
        <div class="meta">
          <h2>${item.title}</h2>
          <p>${item.caption}</p>
          <div class="actions">
            <a class="btn-link" href="./${item.file}" download="${item.file}">Download PNG</a>
            <button class="btn-link" type="button" onclick="openLightbox('${item.file}', '${item.title.replaceAll("'", "\\'")}', '${item.caption.replaceAll("'", "\\'")}')">Inspect Fullscreen</button>
          </div>
        </div>
      </article>`,
  ).join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>OrbitDesk — Product &amp; Architecture Screenshot Showcase</title>
    <style>
      :root {
        --bg: #cfd9df;
        --glass: rgba(255, 255, 255, 0.48);
        --border: rgba(255, 255, 255, 0.72);
        --ink: #11161f;
        --muted: #3f4b5b;
        --accent: #164e63;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: var(--ink);
        background:
          radial-gradient(960px 640px at 8% -4%, rgba(36, 118, 132, 0.44), transparent 58%),
          radial-gradient(840px 580px at 92% 6%, rgba(114, 174, 168, 0.38), transparent 56%),
          radial-gradient(760px 520px at 80% 90%, rgba(235, 186, 146, 0.42), transparent 58%),
          radial-gradient(860px 620px at 14% 94%, rgba(124, 132, 164, 0.34), transparent 60%),
          var(--bg);
        background-attachment: fixed;
        padding: 40px 24px 64px;
      }
      .container { max-width: 1280px; margin: 0 auto; }
      header {
        background: var(--glass);
        border: 1px solid var(--border);
        backdrop-filter: blur(26px) saturate(200%);
        -webkit-backdrop-filter: blur(26px) saturate(200%);
        border-radius: 26px;
        padding: 28px 32px;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.9), 0 18px 42px -18px rgba(15, 42, 96, 0.22);
        margin-bottom: 32px;
      }
      .eyebrow {
        display: inline-block;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--accent);
        background: rgba(22, 78, 99, 0.11);
        padding: 4px 10px;
        border-radius: 9999px;
      }
      h1 { margin: 12px 0 8px; font-size: clamp(1.6rem, 2.5vw, 2.2rem); letter-spacing: -0.02em; }
      .lead { margin: 0; color: var(--muted); max-width: 780px; line-height: 1.55; }
      .grid { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(520px, 1fr)); }
      @media (max-width: 600px) { .grid { grid-template-columns: 1fr; } }
      .card {
        background: var(--glass);
        border: 1px solid var(--border);
        backdrop-filter: blur(26px) saturate(200%);
        -webkit-backdrop-filter: blur(26px) saturate(200%);
        border-radius: 24px;
        overflow: hidden;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.92), 0 16px 38px -16px rgba(15, 42, 96, 0.22);
        transition: transform 0.2s ease;
      }
      .card:hover { transform: translateY(-3px); }
      .chrome {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.55);
      }
      .dots { display: flex; gap: 6px; }
      .dots span { width: 10px; height: 10px; border-radius: 9999px; background: rgba(19, 25, 38, 0.18); }
      .dots span:nth-child(1) { background: #ff5f57; }
      .dots span:nth-child(2) { background: #febc2e; }
      .dots span:nth-child(3) { background: #28c840; }
      .badge {
        font-size: 11px;
        font-weight: 700;
        color: var(--accent);
        background: rgba(22, 78, 99, 0.11);
        padding: 3px 10px;
        border-radius: 9999px;
      }
      .shot-btn { display: block; width: 100%; border: 0; padding: 0; background: transparent; cursor: zoom-in; }
      .shot-btn img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; object-position: top; }
      .meta { padding: 18px 20px 20px; }
      .meta h2 { margin: 0 0 6px; font-size: 1.05rem; }
      .meta p { margin: 0 0 14px; font-size: 0.9rem; color: var(--muted); line-height: 1.5; }
      .actions { display: flex; gap: 10px; flex-wrap: wrap; }
      .btn-link {
        border: 1px solid rgba(19, 25, 38, 0.14);
        background: rgba(255, 255, 255, 0.7);
        color: var(--ink);
        font-size: 12px;
        font-weight: 600;
        padding: 6px 12px;
        border-radius: 10px;
        text-decoration: none;
        cursor: pointer;
      }
      .btn-link:hover { border-color: var(--accent); color: var(--accent); }
      dialog {
        max-width: min(94vw, 1440px);
        border: 1px solid rgba(255,255,255,0.4);
        border-radius: 20px;
        padding: 0;
        background: #0e131e;
        color: #f4f6fb;
        box-shadow: 0 28px 80px rgba(0, 0, 0, 0.55);
      }
      dialog::backdrop { background: rgba(9, 12, 20, 0.72); backdrop-filter: blur(8px); }
      .lb-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 20px; border-bottom: 1px solid rgba(255,255,255,0.12); }
      .lb-img { display: block; width: 100%; max-height: 78vh; object-fit: contain; }
      .lb-cap { padding: 12px 20px 16px; font-size: 13px; color: #b7c0d1; }
    </style>
  </head>
  <body>
    <div class="container">
      <header>
        <span class="eyebrow">OrbitDesk · Production AI SaaS Showcase</span>
        <h1>High-DPI Interface &amp; Architecture Gallery</h1>
        <p class="lead">
          All screenshots captured directly from a live OrbitDesk full-stack session (React 19 + Apple Liquid Glass UI, Express + GraphQL API, PostgreSQL pgvector, Redis + BullMQ durable worker). Click any screenshot to inspect fullscreen or download high-resolution PNGs for LinkedIn &amp; portfolio posts.
        </p>
      </header>
      <main class="grid">
        ${cardsHtml}
      </main>
    </div>
    <dialog id="lightbox" onclick="if (event.target === this) this.close()">
      <div class="lb-head">
        <strong id="lb-title"></strong>
        <button class="btn-link" type="button" onclick="document.getElementById('lightbox').close()">Close</button>
      </div>
      <img id="lb-img" class="lb-img" alt="" />
      <div id="lb-cap" class="lb-cap"></div>
    </dialog>
    <script>
      function openLightbox(src, title, cap) {
        document.getElementById('lb-img').src = './' + src;
        document.getElementById('lb-title').textContent = title;
        document.getElementById('lb-cap').textContent = cap;
        document.getElementById('lightbox').showModal();
      }
    </script>
  </body>
</html>
`;
}

test.describe('OrbitDesk Portfolio & LinkedIn Screenshot Generator', () => {
  test.skip(
    process.env.ORBITDESK_CAPTURE_SCREENSHOTS !== '1',
    'Set ORBITDESK_CAPTURE_SCREENSHOTS=1 (or run npm run screenshots:capture) to generate portfolio HTML screenshots',
  );

  let stack: StackHandle;
  let mocks: MockProvidersHandle;

  test.beforeAll(async () => {
    mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    mocks = await startMockProviders();
    stack = await startOrbitDeskStack({
      allowPrivateForTest: true,
      webOrigin: 'http://127.0.0.1:4173',
    });
  });

  test.afterAll(async () => {
    if (stack) await stack.stop();
    if (mocks) await mocks.close();
  });

  test('captures 9 Retina portfolio screenshots and builds docs/screenshots/showcase.html', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    try {
      // 0. Capture redesigned Login page (macOS Tahoe Liquid Glass + System Health + Hemdan footer)
      await page.goto(`${stack.webUrl}/login`);
      await expect(page.getByRole('heading', { name: 'System Health & Readiness' })).toBeVisible();
      await expect(page.getByText('ready').first()).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '00-login-liquid-glass.png') });

      // 1. Register realistic portfolio org
      await page.getByRole('link', { name: /Register/i }).click();
      await expect(page.getByRole('heading', { name: 'Create Organization' })).toBeVisible();
      await page.getByLabel('Email').fill(`portfolio-${Date.now()}@orbitdesk.dev`);
      await page.getByLabel('Password').fill('OrbitDeskDemo123!');
      await page.getByLabel('Display Name').fill('Alex Morgan');
      await page.getByLabel('Organization Name').fill('NovaOps Enterprise');
      await page.getByRole('button', { name: 'Register & Create Org' }).click();
      await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

      const nav = page.getByRole('navigation', { name: 'Main Navigation' });

      // 2. Connect & Sync all 4 apps
      await nav.getByRole('link', { name: 'Connected Apps' }).click();

      await page.getByRole('button', { name: 'Jira Cloud' }).click();
      await page.getByLabel('Jira Site URL').fill(mocks.jiraUrl);
      await page.getByLabel('Jira Account Email').fill('alex@novaops.io');
      await page.getByLabel('Jira API Token').fill('jira-portfolio-token');
      await page.getByRole('button', { name: 'Connect jira' }).click();
      await expect(page.getByText('Jira (Jira E2E Bot)')).toBeVisible();

      await page.getByRole('button', { name: 'Slack' }).click();
      await page.getByLabel('Slack API URL').fill(mocks.slackUrl);
      await page.getByLabel('Slack Bot Token').fill('xoxb-portfolio-token');
      await page.getByRole('button', { name: 'Connect slack' }).click();
      await expect(page.getByText('Slack (Acme Slack)')).toBeVisible();

      await page.getByRole('button', { name: 'Google Drive' }).click();
      await page.getByLabel('Google API URL').fill(mocks.driveUrl);
      await page.getByLabel('OAuth Access Token').fill('ya29-portfolio-token');
      await page.getByRole('button', { name: 'Connect google_drive' }).click();
      await expect(page.getByText('Google Drive (Drive E2E User)')).toBeVisible();

      await page.getByRole('button', { name: 'GitHub' }).click();
      await page.getByLabel('GitHub API URL').fill(mocks.githubUrl);
      await page.getByLabel('Owner / Org').fill('acme');
      await page.getByLabel('Repository').fill('payments');
      await page.getByLabel('Personal Access / App Token').fill('ghp-portfolio-token');
      await page.getByRole('button', { name: 'Connect github' }).click();
      await expect(page.getByText('GitHub (acme/payments)')).toBeVisible();

      await page.getByRole('button', { name: 'Sync All Now' }).click();
      await expect(page.getByText(/Synced 4\/4 connections/i)).toBeVisible({ timeout: 25_000 });
      await expect(page.getByText('OPS-201').first()).toBeVisible();

      // 3. Run two durable Jira triage workflows (approve 1st so Reports has a completed item, leave 2nd awaiting approval)
      await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
      await page.getByLabel('Target Jira Project Key').fill('OPS');
      await page.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
      await expect(page.getByText('awaiting_approval').first()).toBeVisible({ timeout: 25_000 });

      await page.getByRole('link', { name: 'Review in Approval Center' }).click();
      await page.getByRole('button', { name: 'Approve & Execute' }).first().click();
      await expect(page.getByText('succeeded').first()).toBeVisible();

      await nav.getByRole('link', { name: 'Workflows & Reports' }).click();
      await page.getByLabel('Target Jira Project Key').fill('OPS');
      await page.getByRole('button', { name: 'Run Jira Triage Workflow' }).click();
      await expect(page.getByText('Status: awaiting_approval')).toBeVisible({ timeout: 25_000 });

      // Screenshot 3: Workflows & Evidence Reports
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '03-workflows-and-reports.png') });

      // Screenshot 4: Synced Jira History
      await nav.getByRole('link', { name: 'Synced Jira History' }).click();
      await expect(page.getByRole('heading', { name: 'Synced Jira History' })).toBeVisible();
      await expect(page.getByText(/Assignee:\s*Elena Vance/i).first()).toBeVisible();
      await page.getByRole('button', { name: 'Details' }).first().click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '04-jira-sync-history.png') });

      // Screenshot 5: Approval Center
      await nav.getByRole('link', { name: 'Approval Center' }).click();
      await expect(page.getByRole('heading', { name: 'Approval Center' })).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '05-approval-center.png') });

      // Screenshot 2: AI Assistant Studio
      await nav.getByRole('link', { name: 'AI Assistant' }).click();
      const promptInput = page.getByPlaceholder(
        'Find unresolved high-priority payment issues from Jira and check Slack/Drive context…',
      );
      await promptInput.fill('Why are payment webhook timeouts happening?');
      await page.getByRole('button', { name: 'Ask OrbitDesk' }).click();
      await expect(page.getByRole('heading', { name: 'Verified Facts' }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Save to Reports' }).first().click();
      await expect(page.getByText('Saved to Reports').first()).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '02-ai-assistant-studio.png') });

      // Screenshot 6: Knowledge & GraphQL Explorer
      await nav.getByRole('link', { name: 'Knowledge & Sync' }).click();
      await expect(
        page.getByRole('heading', { name: 'Knowledge & Synchronization Status' }),
      ).toBeVisible();
      await page.getByRole('tab', { name: 'GraphQL Explorer' }).click();
      await page.getByRole('button', { name: 'Execute Query' }).click();
      await expect(page.getByText(/"overview"/i)).toBeVisible();
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '06-knowledge-graphql.png') });

      // Screenshot 7: Billing & Embedded Checkout
      await nav.getByRole('link', { name: 'Usage & Billing' }).click();
      await expect(
        page.getByRole('heading', { name: 'Usage & Subscription Dashboard' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Upgrade to Pro' }).click();
      await expect(page.getByRole('button', { name: 'Pay $49.00 & Subscribe' })).toBeVisible();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '07-billing-embedded-checkout.png'),
      });

      // Screenshot 1: Dashboard (Apple Liquid Glass)
      await nav.getByRole('link', { name: 'Dashboard' }).click();
      await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '01-dashboard-liquid-glass.png') });

      // Screenshot 8: Dashboard (Linear Graphite Dark)
      await page.getByRole('button', { name: 'Graphite', exact: true }).click();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '08-dashboard-graphite-dark.png') });

      writeFileSync(path.join(SCREENSHOTS_DIR, 'showcase.html'), buildShowcaseHtml(), 'utf8');
    } finally {
      await context.close();
    }
  });
});
