import type { Pool } from 'pg';
import { decryptSecret } from '@orbitdesk/auth';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import {
  JiraClient,
  normalizeJiraIssue,
  upsertNormalizedItems,
  type EmbeddingProvider,
  type JiraAuthConfig,
  type NormalizedExternalItem,
} from '@orbitdesk/integrations';
export { upsertNormalizedItems } from '@orbitdesk/integrations';
import { AppError } from '../errors.js';

export interface StoredConnectionRow {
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

/**
 * Loads an organization-scoped integration connection and decrypts its stored credentials server-side.
 */
export async function loadAuthorizedConnection(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId?: string;
    provider?: IntegrationProvider;
    encryptionMasterKey: string;
  },
): Promise<{ connection: StoredConnectionRow; credentials: Record<string, string> }> {
  const result = params.connectionId
    ? await pool.query<StoredConnectionRow>(
        `
        SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
        FROM integration_connections
        WHERE id = $1 AND organization_id = $2
        LIMIT 1
        `,
        [params.connectionId, params.organizationId],
      )
    : await pool.query<StoredConnectionRow>(
        `
        SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
        FROM integration_connections
        WHERE organization_id = $1 AND provider = $2 AND status = 'active'
        ORDER BY updated_at DESC
        LIMIT 1
        `,
        [params.organizationId, params.provider ?? 'jira'],
      );

  const connection = result.rows[0];
  if (!connection) {
    throw new AppError(404, 'NOT_FOUND', 'Integration connection not found');
  }

  const decryptedJson = decryptSecret(connection.encrypted_credentials, params.encryptionMasterKey);
  const credentials = JSON.parse(decryptedJson) as Record<string, string>;
  return { connection, credentials };
}

/**
 * Fetches issues from Jira Cloud and persists them into tenant-scoped external_items + knowledge_chunks.
 */
export async function syncJiraConnection(
  pool: Pool,
  params: {
    organizationId: string;
    connectionId?: string;
    jql: string;
    maxResults: number;
    encryptionMasterKey: string;
    embeddingProvider: EmbeddingProvider;
    allowPrivateForTest?: boolean;
  },
): Promise<{
  connectionId: string;
  syncedCount: number;
  chunkCount: number;
  issues: NormalizedExternalItem[];
}> {
  const { connection, credentials } = await loadAuthorizedConnection(pool, {
    organizationId: params.organizationId,
    connectionId: params.connectionId,
    provider: 'jira',
    encryptionMasterKey: params.encryptionMasterKey,
  });

  if (connection.provider !== 'jira') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not a Jira integration');
  }

  const jiraClient = new JiraClient({ allowPrivateForTest: params.allowPrivateForTest });
  const authConfig: JiraAuthConfig = {
    baseUrl: connection.base_url,
    email: credentials.email,
    apiToken: credentials.apiToken,
    accessToken: credentials.accessToken,
  };

  const rawIssues = await jiraClient.searchIssues(authConfig, params.jql, params.maxResults);
  const normalized = rawIssues.map((issue) =>
    normalizeJiraIssue(issue, connection.base_url, params.organizationId),
  );

  const stats = await upsertNormalizedItems(pool, {
    organizationId: params.organizationId,
    connectionId: connection.id,
    items: normalized,
    embeddingProvider: params.embeddingProvider,
  });

  return {
    connectionId: connection.id,
    ...stats,
    issues: normalized,
  };
}
