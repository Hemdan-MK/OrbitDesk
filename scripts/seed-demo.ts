import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '@orbitdesk/auth';
import { parseApiConfig } from '@orbitdesk/config';
import { closeDatabasePool, createDatabasePool } from '@orbitdesk/database';
import {
  DeterministicLocalEmbeddingProvider,
  chunkText,
  formatPgVector,
} from '@orbitdesk/integrations';

function loadRootEnv(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const rootEnv = path.resolve(currentDir, '../.env');
  if (existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(rootEnv);
  }
}

async function main(): Promise<void> {
  loadRootEnv();
  const config = parseApiConfig();
  const pool = createDatabasePool({ connectionString: config.DATABASE_URL });
  const embeddingProvider = new DeterministicLocalEmbeddingProvider();

  try {
    const demoUsers = [
      { email: 'owner@orbitdesk.demo', displayName: 'Demo Owner', role: 'owner' },
      { email: 'manager@orbitdesk.demo', displayName: 'Demo Manager', role: 'manager' },
      { email: 'member@orbitdesk.demo', displayName: 'Demo Member', role: 'member' },
    ] as const;

    const orgRes = await pool.query<{ id: string }>(
      `
      INSERT INTO organizations (name, slug)
      VALUES ('Acme Demo Org', 'acme-demo')
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
      `,
    );
    const orgId = orgRes.rows[0]!.id;

    const passwordHash = await hashPassword('DemoPassword123!');
    let ownerUserId = '';

    for (const u of demoUsers) {
      const userRes = await pool.query<{ id: string }>(
        `
        INSERT INTO users (email, password_hash, display_name)
        VALUES ($1, $2, $3)
        ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
        RETURNING id
        `,
        [u.email, passwordHash, u.displayName],
      );
      const userId = userRes.rows[0]!.id;
      if (u.role === 'owner') ownerUserId = userId;

      await pool.query(
        `
        INSERT INTO memberships (organization_id, user_id, role, status)
        VALUES ($1, $2, $3, 'active')
        ON CONFLICT (organization_id, user_id)
        DO UPDATE SET role = EXCLUDED.role, status = 'active'
        `,
        [orgId, userId, u.role],
      );
    }

    // Ensure free plan subscription for demo org
    const freePlan = await pool.query<{ id: string }>('SELECT id FROM plans WHERE code = $1', [
      'free',
    ]);
    if (freePlan.rows[0]) {
      await pool.query(
        `
        INSERT INTO subscriptions (organization_id, plan_id, provider, status)
        VALUES ($1, $2, 'stripe_test', 'active')
        ON CONFLICT (organization_id) DO NOTHING
        `,
        [orgId, freePlan.rows[0].id],
      );
    }

    // Seed sample demo connection & issues (metadata-only demo connection, no real external secret)
    const connRes = await pool.query<{ id: string }>(
      `
      INSERT INTO integration_connections (
        organization_id, provider, external_account_id, display_name, base_url,
        status, encrypted_credentials, created_by
      )
      VALUES ($1, 'jira', 'demo-jira-site', 'Acme Demo Jira', 'https://acme-demo.atlassian.net', 'active', 'demo-placeholder', $2)
      ON CONFLICT (organization_id, provider, external_account_id)
      DO UPDATE SET display_name = EXCLUDED.display_name
      RETURNING id
      `,
      [orgId, ownerUserId],
    );
    const connId = connRes.rows[0]!.id;

    const demoIssues = [
      {
        key: 'OPS-101',
        title: 'EU Checkout Webhook Timeout',
        content:
          '[OPS-101] EU Checkout Webhook Timeout\nStatus: Open | Priority: High\nPayment gateway webhooks time out after 5s during peak EU checkout.',
        priority: 'High',
        status: 'Open',
        visibility: 'org',
        principals: [`org:${orgId}`],
      },
      {
        key: 'OPS-102',
        title: 'Payment Webhook Retry Storm',
        content:
          '[OPS-102] Payment Webhook Retry Storm\nStatus: In Progress | Priority: Highest\nWebhook timeout causes duplicate retry bursts against payment worker.',
        priority: 'Highest',
        status: 'In Progress',
        visibility: 'org',
        principals: [`org:${orgId}`],
      },
      {
        key: 'SEC-201',
        title: 'Restricted Key Rotation Runbook',
        content:
          '[SEC-201] Restricted Key Rotation Runbook\nStatus: Open | Priority: High\nOwner/Admin restricted procedure for rotating signing keys.',
        priority: 'High',
        status: 'Open',
        visibility: 'restricted',
        principals: ['role:owner', 'role:admin'],
      },
    ];

    for (const issue of demoIssues) {
      const itemRes = await pool.query<{ id: string }>(
        `
        INSERT INTO external_items (
          organization_id, connection_id, provider, item_type, external_id, title, content,
          status, priority, visibility, allowed_principals
        )
        VALUES ($1, $2, 'jira', 'issue', $3, $4, $5, $6, $7, $8, $9::text[])
        ON CONFLICT (organization_id, provider, external_id)
        DO UPDATE SET content = EXCLUDED.content, status = EXCLUDED.status, priority = EXCLUDED.priority
        RETURNING id
        `,
        [
          orgId,
          connId,
          issue.key,
          issue.title,
          issue.content,
          issue.status,
          issue.priority,
          issue.visibility,
          issue.principals,
        ],
      );
      const itemId = itemRes.rows[0]!.id;
      const chunks = chunkText(issue.content, { sectionTitle: issue.title });
      const vectors = await embeddingProvider.embed(chunks.map((c) => c.content));

      await pool.query('DELETE FROM knowledge_chunks WHERE external_item_id = $1', [itemId]);
      for (let i = 0; i < chunks.length; i++) {
        await pool.query(
          `
          INSERT INTO knowledge_chunks (
            organization_id, external_item_id, provider, chunk_index, content,
            source_ref, section_title, visibility, allowed_principals, embedding
          )
          VALUES ($1, $2, 'jira', $3, $4, $5, $6, $7, $8::text[], $9::vector)
          `,
          [
            orgId,
            itemId,
            chunks[i]!.chunkIndex,
            chunks[i]!.content,
            issue.key,
            issue.title,
            issue.visibility,
            issue.principals,
            formatPgVector(vectors[i]!),
          ],
        );
      }
    }

    console.log(
      JSON.stringify(
        {
          seeded: true,
          organization: 'Acme Demo Org (acme-demo)',
          demoAccounts: demoUsers.map((u) => ({ email: u.email, role: u.role })),
          seededIssues: demoIssues.map((i) => i.key),
        },
        null,
        2,
      ),
    );
  } finally {
    await closeDatabasePool(pool);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Demo seed failed');
  process.exit(1);
});
