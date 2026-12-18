import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { decryptSecret, encryptSecret, generateOpaqueToken, hashToken } from '@orbitdesk/auth';
import {
  ConnectGitHubRequestSchema,
  ConnectGoogleDriveRequestSchema,
  ConnectJiraRequestSchema,
  ConnectSlackRequestSchema,
  JiraIssuesQuerySchema,
  KnowledgeSearchRequestSchema,
  StartJiraOAuthRequestSchema,
  SyncJiraRequestSchema,
  buildSuccessResponse,
} from '@orbitdesk/contracts';
import {
  GitHubClient,
  GoogleDriveClient,
  JiraClient,
  SlackClient,
  assertSafeExternalUrl,
  buildUserPrincipals,
  createPkcePair,
  normalizeDriveFile,
  normalizeGitHubPullRequest,
  normalizeGitHubRepository,
  normalizeSlackChannel,
  retrieveAuthorizedContext,
  syncIntegrationConnection,
  type EmbeddingProvider,
  type NormalizedExternalItem,
  type ObjectStorageClient,
  type StoredIntegrationConnection,
} from '@orbitdesk/integrations';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';
import {
  loadAuthorizedConnection,
  syncJiraConnection,
  upsertNormalizedItems,
} from '../services/jira-sync.service.js';

const ConnectionIdParamSchema = z.object({
  connectionId: z.string().uuid(),
});

const JiraOAuthCallbackQuerySchema = z.object({
  state: z.string().min(10),
  code: z.string().min(1),
});

export interface IntegrationsRouterDeps {
  pool: Pool;
  encryptionMasterKey: string;
  embeddingProvider: EmbeddingProvider;
  objectStorage?: ObjectStorageClient;
  jiraOAuthClientId?: string;
  jiraOAuthClientSecret?: string;
  jiraOAuthRedirectUri?: string;
  allowPrivateForTest?: boolean;
  autoSyncIntervalMinutes?: number;
}

export function createIntegrationsRouter(deps: IntegrationsRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.pool);
  const jiraClient = new JiraClient({ allowPrivateForTest: deps.allowPrivateForTest });
  const slackClient = new SlackClient({ allowPrivateForTest: deps.allowPrivateForTest });
  const driveClient = new GoogleDriveClient({ allowPrivateForTest: deps.allowPrivateForTest });
  const githubClient = new GitHubClient({ allowPrivateForTest: deps.allowPrivateForTest });

  router.get(
    '/integrations',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const result = await deps.pool.query<{
          id: string;
          provider: string;
          external_account_id: string;
          display_name: string;
          base_url: string;
          status: string;
          last_synced_at: Date | null;
          created_at: Date;
        }>(
          `
        SELECT id, provider, external_account_id, display_name, base_url, status, last_synced_at, created_at
        FROM integration_connections
        WHERE organization_id = $1
        ORDER BY created_at DESC
        `,
          [req.auth!.organizationId],
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              connections: result.rows.map((row) => ({
                id: row.id,
                provider: row.provider,
                externalAccountId: row.external_account_id,
                displayName: row.display_name,
                baseUrl: row.base_url,
                status: row.status,
                lastSyncedAt: row.last_synced_at ? row.last_synced_at.toISOString() : null,
                createdAt: row.created_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/jira/oauth/start',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        if (!deps.jiraOAuthClientId || !deps.jiraOAuthRedirectUri) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Jira OAuth client credentials are not configured; use /integrations/jira/connect for API token auth',
          );
        }

        const input = StartJiraOAuthRequestSchema.parse(req.body ?? {});
        const redirectUri = input.redirectUri ?? deps.jiraOAuthRedirectUri;
        assertSafeExternalUrl(input.baseUrl, { allowPrivateForTest: deps.allowPrivateForTest });

        const rawState = generateOpaqueToken(24);
        const stateHash = hashToken(rawState);
        const pkce = createPkcePair();
        const encryptedVerifier = encryptSecret(pkce.codeVerifier, deps.encryptionMasterKey);

        await deps.pool.query(
          `
          INSERT INTO oauth_states (
            organization_id,
            user_id,
            provider,
            state_hash,
            code_verifier_encrypted,
            redirect_uri,
            expires_at
          )
          VALUES ($1, $2, 'jira', $3, $4, $5, NOW() + INTERVAL '10 minutes')
          `,
          [req.auth!.organizationId, req.auth!.userId, stateHash, encryptedVerifier, redirectUri],
        );

        const authorizeUrl = jiraClient.buildOAuthAuthorizeUrl({
          clientId: deps.jiraOAuthClientId,
          redirectUri,
          state: rawState,
          codeChallenge: pkce.codeChallenge,
        });

        res
          .status(200)
          .json(buildSuccessResponse({ authorizeUrl, state: rawState }, req.requestId));
      })().catch(next);
    },
  );

  router.get(
    '/integrations/jira/oauth/callback',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        if (!deps.jiraOAuthClientId || !deps.jiraOAuthClientSecret) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Jira OAuth is not configured');
        }

        const query = JiraOAuthCallbackQuerySchema.parse(req.query);
        const stateHash = hashToken(query.state);

        const stateResult = await deps.pool.query<{
          id: string;
          organization_id: string;
          user_id: string;
          code_verifier_encrypted: string;
          redirect_uri: string;
          expires_at: Date;
          consumed_at: Date | null;
        }>(
          `
          SELECT id, organization_id, user_id, code_verifier_encrypted, redirect_uri, expires_at, consumed_at
          FROM oauth_states
          WHERE state_hash = $1 AND provider = 'jira'
          LIMIT 1
          `,
          [stateHash],
        );

        const oauthState = stateResult.rows[0];
        if (
          !oauthState ||
          oauthState.consumed_at !== null ||
          oauthState.expires_at.getTime() <= Date.now() ||
          oauthState.organization_id !== req.auth!.organizationId ||
          oauthState.user_id !== req.auth!.userId
        ) {
          throw new AppError(400, 'VALIDATION_ERROR', 'OAuth state is invalid or expired');
        }

        const codeVerifier = decryptSecret(
          oauthState.code_verifier_encrypted,
          deps.encryptionMasterKey,
        );
        const tokens = await jiraClient.exchangeOAuthCode({
          clientId: deps.jiraOAuthClientId,
          clientSecret: deps.jiraOAuthClientSecret,
          code: query.code,
          redirectUri: oauthState.redirect_uri,
          codeVerifier,
        });

        await deps.pool.query('UPDATE oauth_states SET consumed_at = NOW() WHERE id = $1', [
          oauthState.id,
        ]);

        const baseUrl = 'https://api.atlassian.com';
        const encryptedCreds = encryptSecret(JSON.stringify(tokens), deps.encryptionMasterKey);
        const connResult = await deps.pool.query<{ id: string }>(
          `
          INSERT INTO integration_connections (
            organization_id, provider, external_account_id, display_name, base_url, encrypted_credentials, created_by
          )
          VALUES ($1, 'jira', $2, $3, $4, $5, $6)
          ON CONFLICT (organization_id, provider, external_account_id)
          DO UPDATE SET encrypted_credentials = EXCLUDED.encrypted_credentials, status = 'active', updated_at = NOW()
          RETURNING id
          `,
          [
            req.auth!.organizationId,
            `oauth-${req.auth!.organizationId}`,
            'Jira Cloud (OAuth)',
            baseUrl,
            encryptedCreds,
            req.auth!.userId,
          ],
        );

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.jira.oauth_connected',
          resourceType: 'integration_connection',
          resourceId: connResult.rows[0]!.id,
          requestId: req.requestId,
        });

        res
          .status(200)
          .json(
            buildSuccessResponse(
              { connectionId: connResult.rows[0]!.id, status: 'active' },
              req.requestId,
            ),
          );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/jira/connect',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        const input = ConnectJiraRequestSchema.parse(req.body);
        const parsedBase = assertSafeExternalUrl(input.baseUrl, {
          allowPrivateForTest: deps.allowPrivateForTest,
        });
        const cleanBaseUrl = parsedBase.origin;

        let profile;
        try {
          profile = await jiraClient.getCurrentUser({
            baseUrl: cleanBaseUrl,
            email: input.email,
            apiToken: input.apiToken,
          });
        } catch {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unable to verify Jira credentials');
        }

        const encryptedCredentials = encryptSecret(
          JSON.stringify({ email: input.email, apiToken: input.apiToken }),
          deps.encryptionMasterKey,
        );

        const result = await deps.pool.query<{
          id: string;
          display_name: string;
          base_url: string;
        }>(
          `
          INSERT INTO integration_connections (
            organization_id,
            provider,
            external_account_id,
            display_name,
            base_url,
            encrypted_credentials,
            scopes_json,
            created_by
          )
          VALUES ($1, 'jira', $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (organization_id, provider, external_account_id)
          DO UPDATE SET
            display_name = EXCLUDED.display_name,
            base_url = EXCLUDED.base_url,
            encrypted_credentials = EXCLUDED.encrypted_credentials,
            status = 'active',
            updated_at = NOW()
          RETURNING id, display_name, base_url
          `,
          [
            req.auth!.organizationId,
            profile.accountId,
            input.displayName ?? `Jira (${profile.displayName})`,
            cleanBaseUrl,
            encryptedCredentials,
            JSON.stringify(['read:jira-work', 'write:jira-work']),
            req.auth!.userId,
          ],
        );
        const conn = result.rows[0]!;

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.jira.connect',
          resourceType: 'integration_connection',
          resourceId: conn.id,
          requestId: req.requestId,
          metadata: { externalAccountId: profile.accountId, baseUrl: cleanBaseUrl },
        });

        res.status(201).json(
          buildSuccessResponse(
            {
              connection: {
                id: conn.id,
                provider: 'jira',
                externalAccountId: profile.accountId,
                displayName: conn.display_name,
                baseUrl: conn.base_url,
                status: 'active',
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/jira/:connectionId/sync',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const input = SyncJiraRequestSchema.parse(req.body ?? {});

        const syncResult = await syncJiraConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          jql: input.jql,
          maxResults: input.maxResults,
          encryptionMasterKey: deps.encryptionMasterKey,
          embeddingProvider: deps.embeddingProvider,
          allowPrivateForTest: deps.allowPrivateForTest,
        });

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.jira.sync',
          resourceType: 'integration_connection',
          resourceId: connectionId,
          requestId: req.requestId,
          metadata: { syncedCount: syncResult.syncedCount, chunkCount: syncResult.chunkCount },
        });

        res.status(200).json(
          buildSuccessResponse(
            {
              connectionId: syncResult.connectionId,
              syncedCount: syncResult.syncedCount,
              chunkCount: syncResult.chunkCount,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/slack/connect',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        const input = ConnectSlackRequestSchema.parse(req.body);
        const parsedBase = assertSafeExternalUrl(input.baseUrl, {
          allowPrivateForTest: deps.allowPrivateForTest,
        });
        const cleanBaseUrl = parsedBase.origin;

        let authInfo;
        try {
          authInfo = await slackClient.authTest({
            baseUrl: cleanBaseUrl,
            botToken: input.botToken,
          });
        } catch {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unable to verify Slack bot token');
        }

        const encryptedCredentials = encryptSecret(
          JSON.stringify({ botToken: input.botToken }),
          deps.encryptionMasterKey,
        );

        const result = await deps.pool.query<{
          id: string;
          display_name: string;
          base_url: string;
        }>(
          `
          INSERT INTO integration_connections (
            organization_id, provider, external_account_id, display_name, base_url,
            encrypted_credentials, scopes_json, created_by
          )
          VALUES ($1, 'slack', $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (organization_id, provider, external_account_id)
          DO UPDATE SET
            display_name = EXCLUDED.display_name,
            base_url = EXCLUDED.base_url,
            encrypted_credentials = EXCLUDED.encrypted_credentials,
            status = 'active',
            updated_at = NOW()
          RETURNING id, display_name, base_url
          `,
          [
            req.auth!.organizationId,
            authInfo.teamId,
            input.displayName ?? `Slack (${authInfo.team})`,
            cleanBaseUrl,
            encryptedCredentials,
            JSON.stringify(['channels:history', 'groups:history']),
            req.auth!.userId,
          ],
        );
        const conn = result.rows[0]!;

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.slack.connect',
          resourceType: 'integration_connection',
          resourceId: conn.id,
          requestId: req.requestId,
          metadata: { teamId: authInfo.teamId },
        });

        res.status(201).json(
          buildSuccessResponse(
            {
              connection: {
                id: conn.id,
                provider: 'slack',
                externalAccountId: authInfo.teamId,
                displayName: conn.display_name,
                baseUrl: conn.base_url,
                status: 'active',
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/slack/:connectionId/sync',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const { connection, credentials } = await loadAuthorizedConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          encryptionMasterKey: deps.encryptionMasterKey,
        });
        if (connection.provider !== 'slack') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not Slack');
        }

        const authCfg = { baseUrl: connection.base_url, botToken: credentials.botToken ?? '' };
        const channels = await slackClient.listChannels(authCfg);
        const items: NormalizedExternalItem[] = [];
        for (const ch of channels) {
          try {
            const messages = await slackClient.getChannelHistory(authCfg, ch.id);
            items.push(normalizeSlackChannel(ch, messages, req.auth!.organizationId));
          } catch {
            // Skip channels without history permission or membership (e.g., not_in_channel)
          }
        }

        const stats = await upsertNormalizedItems(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId: connection.id,
          items,
          embeddingProvider: deps.embeddingProvider,
        });

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.slack.sync',
          resourceType: 'integration_connection',
          resourceId: connection.id,
          requestId: req.requestId,
          metadata: { ...stats },
        });

        res
          .status(200)
          .json(buildSuccessResponse({ connectionId: connection.id, ...stats }, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/integrations/google-drive/connect',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        const input = ConnectGoogleDriveRequestSchema.parse(req.body);
        const parsedBase = assertSafeExternalUrl(input.baseUrl, {
          allowPrivateForTest: deps.allowPrivateForTest,
        });
        const cleanBaseUrl = parsedBase.origin;

        let user;
        try {
          user = await driveClient.getAbout({
            baseUrl: cleanBaseUrl,
            accessToken: input.accessToken,
          });
        } catch {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unable to verify Google Drive token');
        }

        const encryptedCredentials = encryptSecret(
          JSON.stringify({ accessToken: input.accessToken }),
          deps.encryptionMasterKey,
        );

        const result = await deps.pool.query<{
          id: string;
          display_name: string;
          base_url: string;
        }>(
          `
          INSERT INTO integration_connections (
            organization_id, provider, external_account_id, display_name, base_url,
            encrypted_credentials, scopes_json, created_by
          )
          VALUES ($1, 'google_drive', $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (organization_id, provider, external_account_id)
          DO UPDATE SET
            display_name = EXCLUDED.display_name,
            base_url = EXCLUDED.base_url,
            encrypted_credentials = EXCLUDED.encrypted_credentials,
            status = 'active',
            updated_at = NOW()
          RETURNING id, display_name, base_url
          `,
          [
            req.auth!.organizationId,
            user.emailAddress.toLowerCase(),
            input.displayName ?? `Google Drive (${user.displayName})`,
            cleanBaseUrl,
            encryptedCredentials,
            JSON.stringify(['drive.readonly']),
            req.auth!.userId,
          ],
        );
        const conn = result.rows[0]!;

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.google_drive.connect',
          resourceType: 'integration_connection',
          resourceId: conn.id,
          requestId: req.requestId,
          metadata: { account: user.emailAddress },
        });

        res.status(201).json(
          buildSuccessResponse(
            {
              connection: {
                id: conn.id,
                provider: 'google_drive',
                externalAccountId: user.emailAddress.toLowerCase(),
                displayName: conn.display_name,
                baseUrl: conn.base_url,
                status: 'active',
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/google-drive/:connectionId/sync',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const { connection, credentials } = await loadAuthorizedConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          encryptionMasterKey: deps.encryptionMasterKey,
        });
        if (connection.provider !== 'google_drive') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not Google Drive');
        }

        const authCfg = {
          baseUrl: connection.base_url,
          accessToken: credentials.accessToken ?? '',
        };
        const files = await driveClient.listFiles(authCfg);
        const items: NormalizedExternalItem[] = [];
        const storageKeys = new Map<string, string>();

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
          const normalized = normalizeDriveFile(file, textContent, req.auth!.organizationId);
          items.push(normalized);

          if (deps.objectStorage) {
            const storageKey = `orgs/${req.auth!.organizationId}/drive/${file.id}/${encodeURIComponent(file.name)}`;
            await deps.objectStorage.putPrivateObject(
              storageKey,
              textContent,
              file.mimeType || 'text/plain',
            );
            storageKeys.set(normalized.externalId, storageKey);
          }
        }

        const stats = await upsertNormalizedItems(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId: connection.id,
          items,
          embeddingProvider: deps.embeddingProvider,
          storageKeysByExternalId: storageKeys,
        });

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.google_drive.sync',
          resourceType: 'integration_connection',
          resourceId: connection.id,
          requestId: req.requestId,
          metadata: { ...stats, objectsArchived: storageKeys.size },
        });

        res.status(200).json(
          buildSuccessResponse(
            {
              connectionId: connection.id,
              ...stats,
              storageKeys: Array.from(storageKeys.values()),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get(
    '/integrations/jira/issues',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const query = JiraIssuesQuerySchema.parse(req.query);
        const auth = req.auth!;
        const principals = buildUserPrincipals({
          organizationId: auth.organizationId,
          userId: auth.userId,
          email: auth.email,
          role: auth.role,
        });

        const params: unknown[] = [auth.organizationId, principals];
        const clauses = [
          `ei.organization_id = $1`,
          `ei.provider = 'jira'`,
          `(ei.visibility = 'org' OR ei.allowed_principals && $2::text[])`,
        ];

        if (query.priority) {
          params.push(query.priority);
          clauses.push(`LOWER(ei.priority) = LOWER($${params.length})`);
        }
        if (query.status) {
          params.push(query.status);
          clauses.push(`LOWER(ei.status) = LOWER($${params.length})`);
        }
        params.push(query.limit);

        const result = await deps.pool.query<{
          id: string;
          external_id: string;
          title: string;
          content: string;
          status: string | null;
          priority: string | null;
          url: string | null;
          visibility: string;
          synced_at: Date;
          source_updated_at: Date | null;
          metadata_json: Record<string, unknown> | null;
          connection_name: string | null;
        }>(
          `
          SELECT
            ei.id,
            ei.external_id,
            ei.title,
            ei.content,
            ei.status,
            ei.priority,
            ei.url,
            ei.visibility,
            ei.synced_at,
            ei.source_updated_at,
            ei.metadata_json,
            ic.display_name AS connection_name
          FROM external_items ei
          LEFT JOIN integration_connections ic ON ic.id = ei.connection_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY ei.synced_at DESC, ei.external_id ASC
          LIMIT $${params.length}
          `,
          params,
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              issues: result.rows.map((row) => {
                const meta = row.metadata_json ?? {};
                const projectKey =
                  typeof meta.projectKey === 'string'
                    ? meta.projectKey
                    : (row.external_id.split('-')[0] ?? null);
                const labels = Array.isArray(meta.labels)
                  ? meta.labels.filter((item): item is string => typeof item === 'string')
                  : [];
                return {
                  id: row.id,
                  key: row.external_id,
                  title: row.title,
                  content: row.content,
                  status: row.status,
                  priority: row.priority,
                  url: row.url,
                  visibility: row.visibility,
                  syncedAt: row.synced_at.toISOString(),
                  createdAt: typeof meta.sourceCreatedAt === 'string' ? meta.sourceCreatedAt : null,
                  sourceUpdatedAt: row.source_updated_at
                    ? row.source_updated_at.toISOString()
                    : null,
                  connectionName: row.connection_name,
                  projectKey,
                  projectName: typeof meta.projectName === 'string' ? meta.projectName : null,
                  issueType: typeof meta.issueType === 'string' ? meta.issueType : null,
                  assignee: typeof meta.assignee === 'string' ? meta.assignee : null,
                  reporter: typeof meta.reporter === 'string' ? meta.reporter : null,
                  creator: typeof meta.creator === 'string' ? meta.creator : null,
                  labels,
                  commentCount: typeof meta.commentCount === 'number' ? meta.commentCount : 0,
                  securityLevel: typeof meta.securityLevel === 'string' ? meta.securityLevel : null,
                };
              }),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/knowledge/search',
    requireAuth,
    requirePermission('assistant:use'),
    (req, res, next) => {
      void (async () => {
        const input = KnowledgeSearchRequestSchema.parse(req.body);
        const auth = req.auth!;
        const principals = buildUserPrincipals({
          organizationId: auth.organizationId,
          userId: auth.userId,
          email: auth.email,
          role: auth.role,
        });

        const [queryEmbedding] = await deps.embeddingProvider.embed([input.query], {
          taskType: 'RETRIEVAL_QUERY',
        });
        const passages = await retrieveAuthorizedContext(deps.pool, {
          organizationId: auth.organizationId,
          userPrincipals: principals,
          query: input.query,
          queryEmbedding: queryEmbedding ?? [],
          providers: input.providers,
          limit: input.limit,
        });

        res.status(200).json(buildSuccessResponse({ passages }, req.requestId));
      })().catch(next);
    },
  );

  router.get(
    '/integrations/jira/:connectionId/projects',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const { connection, credentials } = await loadAuthorizedConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          encryptionMasterKey: deps.encryptionMasterKey,
        });
        if (connection.provider !== 'jira') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not Jira');
        }
        const projects = await jiraClient.listProjects({
          baseUrl: connection.base_url,
          email: credentials.email,
          apiToken: credentials.apiToken,
          accessToken: credentials.accessToken,
        });
        res.status(200).json(buildSuccessResponse({ projects }, req.requestId));
      })().catch(next);
    },
  );

  router.get(
    '/integrations/jira/:connectionId/issues/:issueKey',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const issueKey = z
          .string()
          .trim()
          .regex(/^[A-Z][A-Z0-9_]+-\d+$/)
          .parse(req.params.issueKey);
        const { connection, credentials } = await loadAuthorizedConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          encryptionMasterKey: deps.encryptionMasterKey,
        });
        if (connection.provider !== 'jira') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not Jira');
        }
        const issue = await jiraClient.getIssue(
          {
            baseUrl: connection.base_url,
            email: credentials.email,
            apiToken: credentials.apiToken,
            accessToken: credentials.accessToken,
          },
          issueKey,
        );
        res.status(200).json(buildSuccessResponse({ issue }, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/integrations/github/connect',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        const input = ConnectGitHubRequestSchema.parse(req.body);
        const parsedBase = assertSafeExternalUrl(input.baseUrl, {
          allowPrivateForTest: deps.allowPrivateForTest,
        });
        const cleanBaseUrl = parsedBase.origin;

        let ghUser;
        try {
          ghUser = await githubClient.getAuthenticatedUser({
            baseUrl: cleanBaseUrl,
            token: input.token,
          });
        } catch {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unable to verify GitHub token');
        }

        const encryptedCredentials = encryptSecret(
          JSON.stringify({
            token: input.token,
            owner: input.owner,
            repo: input.repo,
          }),
          deps.encryptionMasterKey,
        );

        const result = await deps.pool.query<{
          id: string;
          display_name: string;
          base_url: string;
        }>(
          `
          INSERT INTO integration_connections (
            organization_id, provider, external_account_id, display_name, base_url,
            encrypted_credentials, scopes_json, created_by
          )
          VALUES ($1, 'github', $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (organization_id, provider, external_account_id)
          DO UPDATE SET
            display_name = EXCLUDED.display_name,
            base_url = EXCLUDED.base_url,
            encrypted_credentials = EXCLUDED.encrypted_credentials,
            status = 'active',
            updated_at = NOW()
          RETURNING id, display_name, base_url
          `,
          [
            req.auth!.organizationId,
            `${input.owner}/${input.repo}`,
            input.displayName ?? `GitHub (${input.owner}/${input.repo})`,
            cleanBaseUrl,
            encryptedCredentials,
            JSON.stringify(['repo', 'read:user']),
            req.auth!.userId,
          ],
        );
        const conn = result.rows[0]!;

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.github.connect',
          resourceType: 'integration_connection',
          resourceId: conn.id,
          requestId: req.requestId,
          metadata: { repo: `${input.owner}/${input.repo}`, login: ghUser.login },
        });

        res.status(201).json(
          buildSuccessResponse(
            {
              connection: {
                id: conn.id,
                provider: 'github',
                externalAccountId: `${input.owner}/${input.repo}`,
                displayName: conn.display_name,
                baseUrl: conn.base_url,
                status: 'active',
              },
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/integrations/github/:connectionId/sync',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);
        const { connection, credentials } = await loadAuthorizedConnection(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId,
          encryptionMasterKey: deps.encryptionMasterKey,
        });
        if (connection.provider !== 'github') {
          throw new AppError(400, 'VALIDATION_ERROR', 'Selected connection is not GitHub');
        }

        const owner = credentials.owner ?? '';
        const repoName = credentials.repo ?? '';
        const authCfg = { baseUrl: connection.base_url, token: credentials.token ?? '' };

        const [repo, prs, readme] = await Promise.all([
          githubClient.getRepository(authCfg, owner, repoName),
          githubClient.listPullRequests(authCfg, owner, repoName),
          githubClient.getReadme(authCfg, owner, repoName),
        ]);

        const items: NormalizedExternalItem[] = [
          normalizeGitHubRepository(repo, readme, req.auth!.organizationId),
          ...prs.map((pr) => normalizeGitHubPullRequest(repo, pr, req.auth!.organizationId)),
        ];

        const stats = await upsertNormalizedItems(deps.pool, {
          organizationId: req.auth!.organizationId,
          connectionId: connection.id,
          items,
          embeddingProvider: deps.embeddingProvider,
        });

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.github.sync',
          resourceType: 'integration_connection',
          resourceId: connection.id,
          requestId: req.requestId,
          metadata: { ...stats },
        });

        res
          .status(200)
          .json(buildSuccessResponse({ connectionId: connection.id, ...stats }, req.requestId));
      })().catch(next);
    },
  );

  router.post(
    '/integrations/sync-all',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const connections = await deps.pool.query<StoredIntegrationConnection>(
          `
          SELECT id, organization_id, provider, external_account_id, display_name, base_url, status, encrypted_credentials, last_synced_at
          FROM integration_connections
          WHERE organization_id = $1 AND status = 'active'
          ORDER BY created_at DESC
          `,
          [req.auth!.organizationId],
        );

        const results: Array<{
          connectionId: string;
          provider: string;
          syncedCount: number;
          chunkCount: number;
        }> = [];
        const errors: Array<{ connectionId: string; provider: string; message: string }> = [];

        for (const conn of connections.rows) {
          try {
            const synced = await syncIntegrationConnection(deps.pool, {
              connection: conn,
              decryptCredentials: (encrypted) =>
                JSON.parse(decryptSecret(encrypted, deps.encryptionMasterKey)) as Record<
                  string,
                  string
                >,
              embeddingProvider: deps.embeddingProvider,
              objectStorage: deps.objectStorage,
              allowPrivateForTest: deps.allowPrivateForTest,
            });
            results.push({
              connectionId: synced.connectionId,
              provider: synced.provider,
              syncedCount: synced.syncedCount,
              chunkCount: synced.chunkCount,
            });
          } catch (error) {
            errors.push({
              connectionId: conn.id,
              provider: conn.provider,
              message: error instanceof Error ? error.message : 'Sync failed',
            });
          }
        }

        const syncedCount = results.reduce((sum, r) => sum + r.syncedCount, 0);
        const chunkCount = results.reduce((sum, r) => sum + r.chunkCount, 0);

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.sync_all',
          resourceType: 'integration_connection',
          requestId: req.requestId,
          metadata: {
            attempted: connections.rows.length,
            succeeded: results.length,
            failed: errors.length,
            syncedCount,
            chunkCount,
          },
        });

        res.status(200).json(
          buildSuccessResponse(
            {
              attempted: connections.rows.length,
              succeeded: results.length,
              failed: errors.length,
              syncedCount,
              chunkCount,
              results,
              errors,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.get(
    '/knowledge/status',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const autoSyncIntervalMinutes = deps.autoSyncIntervalMinutes ?? 15;
        const [itemCounts, chunkCounts, connections] = await Promise.all([
          deps.pool.query<{ provider: string; count: string }>(
            `SELECT provider, COUNT(*)::text AS count FROM external_items WHERE organization_id = $1 GROUP BY provider`,
            [req.auth!.organizationId],
          ),
          deps.pool.query<{ provider: string; count: string }>(
            `SELECT provider, COUNT(*)::text AS count FROM knowledge_chunks WHERE organization_id = $1 GROUP BY provider`,
            [req.auth!.organizationId],
          ),
          deps.pool.query<{
            id: string;
            provider: string;
            display_name: string;
            status: string;
            last_synced_at: Date | null;
          }>(
            `SELECT id, provider, display_name, status, last_synced_at FROM integration_connections WHERE organization_id = $1 ORDER BY created_at DESC`,
            [req.auth!.organizationId],
          ),
        ]);

        res.status(200).json(
          buildSuccessResponse(
            {
              autoSyncIntervalMinutes,
              itemsByProvider: Object.fromEntries(
                itemCounts.rows.map((r) => [r.provider, Number(r.count)]),
              ),
              chunksByProvider: Object.fromEntries(
                chunkCounts.rows.map((r) => [r.provider, Number(r.count)]),
              ),
              connections: connections.rows.map((c) => ({
                id: c.id,
                provider: c.provider,
                displayName: c.display_name,
                status: c.status,
                lastSyncedAt: c.last_synced_at ? c.last_synced_at.toISOString() : null,
                nextSyncDueAt:
                  c.last_synced_at && autoSyncIntervalMinutes > 0
                    ? new Date(
                        c.last_synced_at.getTime() + autoSyncIntervalMinutes * 60_000,
                      ).toISOString()
                    : null,
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.delete(
    '/integrations/:connectionId',
    requireAuth,
    requirePermission('integration:manage'),
    (req, res, next) => {
      void (async () => {
        const { connectionId } = ConnectionIdParamSchema.parse(req.params);

        const storedKeysRes = await deps.pool.query<{ storage_key: string }>(
          `
          SELECT storage_key
          FROM external_items
          WHERE connection_id = $1 AND organization_id = $2 AND storage_key IS NOT NULL
          `,
          [connectionId, req.auth!.organizationId],
        );

        const deleted = await deps.pool.query<{ id: string; provider: string }>(
          `
          DELETE FROM integration_connections
          WHERE id = $1 AND organization_id = $2
          RETURNING id, provider
          `,
          [connectionId, req.auth!.organizationId],
        );

        const row = deleted.rows[0];
        if (!row) {
          throw new AppError(404, 'NOT_FOUND', 'Integration connection not found');
        }

        if (deps.objectStorage) {
          await Promise.allSettled(
            storedKeysRes.rows.map((r) => deps.objectStorage!.deletePrivateObject(r.storage_key)),
          );
        }

        await recordAuditEvent(deps.pool, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          action: 'integration.delete',
          resourceType: 'integration_connection',
          resourceId: row.id,
          requestId: req.requestId,
          metadata: { provider: row.provider, deletedObjects: storedKeysRes.rows.length },
        });

        res.status(200).json(buildSuccessResponse({ deleted: true, id: row.id }, req.requestId));
      })().catch(next);
    },
  );

  return router;
}
