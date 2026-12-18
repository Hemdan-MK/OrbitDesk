import type { Pool } from 'pg';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import { chunkText } from './chunking.js';
import { formatPgVector, type EmbeddingProvider } from './embeddings.js';
import { GitHubClient, normalizeGitHubPullRequest, normalizeGitHubRepository } from './github.js';
import { GoogleDriveClient, normalizeDriveFile } from './google-drive.js';
import { JiraClient, normalizeJiraIssue, type NormalizedExternalItem } from './jira.js';
import { SlackClient, normalizeSlackChannel } from './slack.js';
import { assertSafeExternalUrl } from './ssrf.js';
import type { ObjectStorageClient } from './storage.js';

export interface StoredIntegrationConnection {
  id: string;
  organization_id: string;
  provider: IntegrationProvider;
  external_account_id: string;
  display_name: string;
  base_url: string;
  status: string;
  encrypted_credentials: string;
  last_synced_at: Date | null;
}

export interface UpsertNormalizedItemsResult {
  syncedCount: number;
  chunkCount: number;
}

export interface SyncConnectionResult {
  connectionId: string;
  organizationId: string;
  provider: IntegrationProvider;
  syncedCount: number;
  chunkCount: number;
  storageKeys: string[];
}

export interface SyncDueConnectionsResult {
  attempted: number;
  succeeded: number;
  failed: number;
  results: SyncConnectionResult[];
  errors: Array<{
    connectionId: string;
    organizationId: string;
    provider: IntegrationProvider;
    message: string;
  }>;
}

/**
 * Persists normalized external items and vectorized knowledge chunks inside a tenant-scoped transaction.
 */
export async function upsertNormalizedItems(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId: string;
    items: NormalizedExternalItem[];
    embeddingProvider: EmbeddingProvider;
    storageKeysByExternalId?: Map<string, string>;
  },
): Promise<UpsertNormalizedItemsResult> {
  if (params.items.length === 0) {
    await pool.query(
      'UPDATE integration_connections SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1',
      [params.connectionId],
    );
    return { syncedCount: 0, chunkCount: 0 };
  }

  const chunkPlans = params.items.map((item) => ({
    item,
    chunks: chunkText(item.content, { maxChars: 600, overlapChars: 80, sectionTitle: item.title }),
  }));

  const allTexts = chunkPlans.flatMap((plan) => plan.chunks.map((chunk) => chunk.content));
  const embeddings =
    allTexts.length > 0
      ? await params.embeddingProvider.embed(allTexts, { taskType: 'RETRIEVAL_DOCUMENT' })
      : [];

  const client = await pool.connect();
  let embeddingCursor = 0;
  let totalChunks = 0;

  try {
    await client.query('BEGIN');

    for (const plan of chunkPlans) {
      const { item, chunks } = plan;
      const storageKey = params.storageKeysByExternalId?.get(item.externalId) ?? null;

      const itemResult = await client.query<{ id: string }>(
        `
        INSERT INTO external_items (
          organization_id,
          connection_id,
          provider,
          item_type,
          external_id,
          title,
          content,
          status,
          priority,
          url,
          storage_key,
          visibility,
          allowed_principals,
          metadata_json,
          source_updated_at,
          synced_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::text[], $14::jsonb, $15, NOW())
        ON CONFLICT (organization_id, provider, external_id)
        DO UPDATE SET
          connection_id = EXCLUDED.connection_id,
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          status = EXCLUDED.status,
          priority = EXCLUDED.priority,
          url = EXCLUDED.url,
          storage_key = COALESCE(EXCLUDED.storage_key, external_items.storage_key),
          visibility = EXCLUDED.visibility,
          allowed_principals = EXCLUDED.allowed_principals,
          metadata_json = EXCLUDED.metadata_json,
          source_updated_at = EXCLUDED.source_updated_at,
          synced_at = NOW()
        RETURNING id
        `,
        [
          params.organizationId,
          params.connectionId,
          item.provider,
          item.itemType,
          item.externalId,
          item.title,
          item.content,
          item.status,
          item.priority,
          item.url,
          storageKey,
          item.visibility,
          item.allowedPrincipals,
          JSON.stringify(item.metadata),
          item.sourceUpdatedAt,
        ],
      );
      const externalItemId = itemResult.rows[0]!.id;

      await client.query('DELETE FROM knowledge_chunks WHERE external_item_id = $1', [
        externalItemId,
      ]);

      for (const chunk of chunks) {
        const vector = embeddings[embeddingCursor++];
        if (!vector) {
          throw new Error('Embedding count mismatch while persisting chunks');
        }
        await client.query(
          `
          INSERT INTO knowledge_chunks (
            organization_id,
            external_item_id,
            provider,
            chunk_index,
            content,
            source_ref,
            section_title,
            visibility,
            allowed_principals,
            embedding,
            metadata_json
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::vector, $11::jsonb)
          `,
          [
            params.organizationId,
            externalItemId,
            item.provider,
            chunk.chunkIndex,
            chunk.content,
            item.externalId,
            chunk.sectionTitle ?? item.title,
            item.visibility,
            item.allowedPrincipals,
            formatPgVector(vector),
            JSON.stringify({ url: item.url, status: item.status, priority: item.priority }),
          ],
        );
        totalChunks++;
      }
    }

    await client.query(
      'UPDATE integration_connections SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1',
      [params.connectionId],
    );

    await client.query('COMMIT');
    return { syncedCount: params.items.length, chunkCount: totalChunks };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Synchronizes a single active integration connection across Jira, Slack, Google Drive, or GitHub.
 */
export async function syncIntegrationConnection(
  pool: Pool,
  params: {
    connection: StoredIntegrationConnection;
    decryptCredentials: (encryptedCredentials: string) => Record<string, string>;
    embeddingProvider: EmbeddingProvider;
    objectStorage?: ObjectStorageClient;
    allowPrivateForTest?: boolean;
    jql?: string;
    maxResults?: number;
  },
): Promise<SyncConnectionResult> {
  const { connection } = params;
  assertSafeExternalUrl(connection.base_url, {
    allowPrivateForTest: params.allowPrivateForTest,
  });
  const credentials = params.decryptCredentials(connection.encrypted_credentials);
  const storageKeys = new Map<string, string>();
  let items: NormalizedExternalItem[] = [];

  switch (connection.provider) {
    case 'jira': {
      const jiraClient = new JiraClient({ allowPrivateForTest: params.allowPrivateForTest });
      const issues = await jiraClient.searchIssues(
        {
          baseUrl: connection.base_url,
          email: credentials.email,
          apiToken: credentials.apiToken,
          accessToken: credentials.accessToken,
        },
        params.jql ?? 'ORDER BY updated DESC',
        params.maxResults ?? 25,
      );
      items = issues.map((issue) =>
        normalizeJiraIssue(issue, connection.base_url, connection.organization_id),
      );
      break;
    }

    case 'slack': {
      const slackClient = new SlackClient({ allowPrivateForTest: params.allowPrivateForTest });
      const authCfg = { baseUrl: connection.base_url, botToken: credentials.botToken ?? '' };
      const channels = await slackClient.listChannels(authCfg);
      for (const ch of channels) {
        try {
          const messages = await slackClient.getChannelHistory(authCfg, ch.id);
          items.push(normalizeSlackChannel(ch, messages, connection.organization_id));
        } catch {
          // Skip channels without history membership/permission.
        }
      }
      break;
    }

    case 'google_drive': {
      const driveClient = new GoogleDriveClient({
        allowPrivateForTest: params.allowPrivateForTest,
      });
      const authCfg = { baseUrl: connection.base_url, accessToken: credentials.accessToken ?? '' };
      const files = await driveClient.listFiles(authCfg);
      for (const file of files) {
        if (file.mimeType === 'application/vnd.google-apps.folder') {
          continue;
        }
        const isExportableOrText =
          file.mimeType === 'application/vnd.google-apps.document' ||
          file.mimeType === 'application/vnd.google-apps.spreadsheet' ||
          file.mimeType === 'application/vnd.google-apps.presentation' ||
          file.mimeType.startsWith('text/') ||
          file.mimeType === 'application/json';
        let textContent: string;
        if (!isExportableOrText) {
          textContent = `Drive file metadata: ${file.name} (${file.mimeType})`;
        } else {
          try {
            textContent = await driveClient.downloadTextContent(authCfg, file.id, file.mimeType);
          } catch {
            textContent = `Drive file: ${file.name} (${file.mimeType})`;
          }
        }
        const normalized = normalizeDriveFile(file, textContent, connection.organization_id);
        items.push(normalized);

        if (params.objectStorage) {
          const storageKey = `orgs/${connection.organization_id}/drive/${file.id}/${encodeURIComponent(file.name)}`;
          await params.objectStorage.putPrivateObject(
            storageKey,
            textContent,
            file.mimeType || 'text/plain',
          );
          storageKeys.set(normalized.externalId, storageKey);
        }
      }
      break;
    }

    case 'github': {
      const githubClient = new GitHubClient({ allowPrivateForTest: params.allowPrivateForTest });
      const owner = credentials.owner ?? '';
      const repoName = credentials.repo ?? '';
      const authCfg = { baseUrl: connection.base_url, token: credentials.token ?? '' };
      const [repo, prs, readme] = await Promise.all([
        githubClient.getRepository(authCfg, owner, repoName),
        githubClient.listPullRequests(authCfg, owner, repoName),
        githubClient.getReadme(authCfg, owner, repoName),
      ]);
      items = [
        normalizeGitHubRepository(repo, readme, connection.organization_id),
        ...prs.map((pr) => normalizeGitHubPullRequest(repo, pr, connection.organization_id)),
      ];
      break;
    }
  }

  const stats = await upsertNormalizedItems(pool, {
    organizationId: connection.organization_id,
    connectionId: connection.id,
    items,
    embeddingProvider: params.embeddingProvider,
    storageKeysByExternalId: storageKeys.size > 0 ? storageKeys : undefined,
  });

  return {
    connectionId: connection.id,
    organizationId: connection.organization_id,
    provider: connection.provider,
    syncedCount: stats.syncedCount,
    chunkCount: stats.chunkCount,
    storageKeys: Array.from(storageKeys.values()),
  };
}

/**
 * Finds active integration connections whose last sync is missing or older than maxAgeMinutes and syncs them with per-connection fault isolation.
 */
export async function syncDueConnections(
  pool: Pool,
  params: {
    maxAgeMinutes: number;
    batchLimit?: number;
    decryptCredentials: (encryptedCredentials: string) => Record<string, string>;
    embeddingProvider: EmbeddingProvider;
    objectStorage?: ObjectStorageClient;
    allowPrivateForTest?: boolean;
    syncConnectionFn?: typeof syncIntegrationConnection;
  },
): Promise<SyncDueConnectionsResult> {
  const limit = Math.max(1, Math.min(params.batchLimit ?? 20, 100));
  const res = await pool.query<StoredIntegrationConnection>(
    `
    SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
    FROM integration_connections
    WHERE status = 'active'
      AND (last_synced_at IS NULL OR last_synced_at < NOW() - ($1::int * INTERVAL '1 minute'))
    ORDER BY COALESCE(last_synced_at, to_timestamp(0)) ASC
    LIMIT $2
    `,
    [params.maxAgeMinutes, limit],
  );

  const syncRunner = params.syncConnectionFn ?? syncIntegrationConnection;
  const results: SyncConnectionResult[] = [];
  const errors: SyncDueConnectionsResult['errors'] = [];

  for (const conn of res.rows) {
    try {
      const synced = await syncRunner(pool, {
        connection: conn,
        decryptCredentials: params.decryptCredentials,
        embeddingProvider: params.embeddingProvider,
        objectStorage: params.objectStorage,
        allowPrivateForTest: params.allowPrivateForTest,
      });
      results.push(synced);
    } catch (error) {
      errors.push({
        connectionId: conn.id,
        organizationId: conn.organization_id,
        provider: conn.provider,
        message: error instanceof Error ? error.message : 'Unknown sync error',
      });
    }
  }

  return {
    attempted: res.rows.length,
    succeeded: results.length,
    failed: errors.length,
    results,
    errors,
  };
}
