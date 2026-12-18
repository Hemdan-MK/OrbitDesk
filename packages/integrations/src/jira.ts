import { createHash, randomBytes } from 'node:crypto';
import type { IntegrationProvider } from '@orbitdesk/contracts';
import { assertSafeExternalUrl, type SsrfValidationOptions } from './ssrf.js';

export interface JiraAuthConfig {
  baseUrl: string;
  email?: string;
  apiToken?: string;
  accessToken?: string;
  cloudId?: string;
}

export interface JiraUserProfile {
  accountId: string;
  displayName: string;
  emailAddress?: string;
}

export interface JiraRawIssue {
  id: string;
  key: string;
  self?: string;
  fields: {
    summary: string;
    description?: unknown;
    status?: { name?: string };
    priority?: { name?: string };
    assignee?: { accountId?: string; displayName?: string; emailAddress?: string } | null;
    reporter?: { accountId?: string; displayName?: string; emailAddress?: string } | null;
    creator?: { accountId?: string; displayName?: string; emailAddress?: string } | null;
    issuetype?: { name?: string } | null;
    project?: { key?: string; name?: string } | null;
    labels?: string[];
    security?: { name?: string } | null;
    created?: string;
    updated?: string;
    comment?: {
      comments?: Array<{
        author?: { displayName?: string };
        body?: unknown;
        created?: string;
      }>;
    };
  };
  restrictedPrincipals?: string[];
}

export interface NormalizedExternalItem {
  provider: IntegrationProvider;
  itemType: string;
  externalId: string;
  title: string;
  content: string;
  status: string | null;
  priority: string | null;
  url: string | null;
  visibility: 'org' | 'restricted';
  allowedPrincipals: string[];
  metadata: Record<string, unknown>;
  sourceUpdatedAt: string | null;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

/**
 * Generates an RFC 7636 S256 PKCE code verifier and challenge pair.
 */
export function createPkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

function extractTextFromAdf(node: unknown): string {
  if (typeof node === 'string') {
    return node;
  }
  if (!node || typeof node !== 'object') {
    return '';
  }
  const obj = node as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof obj.text === 'string') {
    parts.push(obj.text);
  }
  if (Array.isArray(obj.content)) {
    for (const child of obj.content) {
      const childText = extractTextFromAdf(child);
      if (childText) {
        parts.push(childText);
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function buildAuthHeader(auth: JiraAuthConfig): string {
  if (auth.accessToken) {
    return `Bearer ${auth.accessToken}`;
  }
  if (auth.email && auth.apiToken) {
    const encoded = Buffer.from(`${auth.email}:${auth.apiToken}`, 'utf8').toString('base64');
    return `Basic ${encoded}`;
  }
  throw new Error('Jira credentials missing accessToken or email/apiToken');
}

/**
 * SSRF-guarded Jira Cloud REST v3 + OAuth2 3LO client.
 */
export class JiraClient {
  constructor(private readonly ssrfOptions: SsrfValidationOptions = {}) {}

  public buildOAuthAuthorizeUrl(params: {
    clientId: string;
    redirectUri: string;
    state: string;
    codeChallenge: string;
    authorizeBaseUrl?: string;
    scopes?: string[];
  }): string {
    const base = assertSafeExternalUrl(
      params.authorizeBaseUrl ?? 'https://auth.atlassian.com/authorize',
      this.ssrfOptions,
    );
    base.searchParams.set('audience', 'api.atlassian.com');
    base.searchParams.set('client_id', params.clientId);
    base.searchParams.set(
      'scope',
      (
        params.scopes ?? ['read:jira-work', 'write:jira-work', 'read:jira-user', 'offline_access']
      ).join(' '),
    );
    base.searchParams.set('redirect_uri', params.redirectUri);
    base.searchParams.set('state', params.state);
    base.searchParams.set('response_type', 'code');
    base.searchParams.set('prompt', 'consent');
    base.searchParams.set('code_challenge', params.codeChallenge);
    base.searchParams.set('code_challenge_method', 'S256');
    return base.toString();
  }

  public async exchangeOAuthCode(params: {
    tokenUrl?: string;
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<{ accessToken: string; refreshToken?: string; scope?: string }> {
    const url = assertSafeExternalUrl(
      params.tokenUrl ?? 'https://auth.atlassian.com/oauth/token',
      this.ssrfOptions,
    );

    const response = await this.fetchWithTimeout(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
        code_verifier: params.codeVerifier,
      }),
    });

    if (!response.ok) {
      throw new Error(`Jira OAuth token exchange failed (${response.status})`);
    }

    const payload = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      scope?: string;
    };
    if (!payload.access_token) {
      throw new Error('Jira OAuth response missing access_token');
    }
    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      scope: payload.scope,
    };
  }

  public async getCurrentUser(auth: JiraAuthConfig): Promise<JiraUserProfile> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const endpoint = new URL('/rest/api/3/myself', base);
    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'GET',
      headers: {
        authorization: buildAuthHeader(auth),
        accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Jira authentication verification failed (${response.status})`);
    }

    const data = (await response.json()) as JiraUserProfile;
    if (!data.accountId) {
      throw new Error('Jira profile response missing accountId');
    }
    return data;
  }

  public async searchIssues(
    auth: JiraAuthConfig,
    jql: string,
    maxResults = 25,
  ): Promise<JiraRawIssue[]> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const boundedMax = String(Math.max(1, Math.min(maxResults, 100)));
    const fields =
      'summary,description,status,priority,assignee,reporter,creator,issuetype,project,labels,security,created,updated,comment';

    // Jira Cloud deprecated /rest/api/3/search in favor of /rest/api/3/search/jql; fall back on 404/405 for older instances/mocks.
    const jqlEndpoint = new URL('/rest/api/3/search/jql', base);
    jqlEndpoint.searchParams.set('jql', jql);
    jqlEndpoint.searchParams.set('maxResults', boundedMax);
    jqlEndpoint.searchParams.set('fields', fields);

    let response = await this.fetchWithTimeout(jqlEndpoint.toString(), {
      method: 'GET',
      headers: {
        authorization: buildAuthHeader(auth),
        accept: 'application/json',
      },
    });

    if (response.status === 404 || response.status === 405) {
      const legacyEndpoint = new URL('/rest/api/3/search', base);
      legacyEndpoint.searchParams.set('jql', jql);
      legacyEndpoint.searchParams.set('maxResults', boundedMax);
      response = await this.fetchWithTimeout(legacyEndpoint.toString(), {
        method: 'GET',
        headers: {
          authorization: buildAuthHeader(auth),
          accept: 'application/json',
        },
      });
    }

    if (!response.ok) {
      throw new Error(`Jira issue search failed (${response.status})`);
    }

    const data = (await response.json()) as { issues?: JiraRawIssue[] };
    return Array.isArray(data.issues) ? data.issues : [];
  }

  public async createIssue(
    auth: JiraAuthConfig,
    input: {
      projectKey: string;
      summary: string;
      description: string;
      issueType?: string;
      priority?: string;
      labels?: string[];
    },
  ): Promise<{ id: string; key: string; self?: string }> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const endpoint = new URL('/rest/api/3/issue', base);

    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'POST',
      headers: {
        authorization: buildAuthHeader(auth),
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        fields: {
          project: { key: input.projectKey },
          summary: input.summary,
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: input.description }],
              },
            ],
          },
          issuetype: { name: input.issueType ?? 'Task' },
          ...(input.priority ? { priority: { name: input.priority } } : {}),
          ...(input.labels ? { labels: input.labels } : {}),
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Jira create issue failed (${response.status})`);
    }

    return (await response.json()) as { id: string; key: string; self?: string };
  }

  public async addComment(
    auth: JiraAuthConfig,
    issueKey: string,
    bodyText: string,
  ): Promise<{ id: string }> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const safeKey = encodeURIComponent(issueKey);
    const endpoint = new URL(`/rest/api/3/issue/${safeKey}/comment`, base);

    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'POST',
      headers: {
        authorization: buildAuthHeader(auth),
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        body: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: bodyText }] }],
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Jira add comment failed (${response.status})`);
    }

    return (await response.json()) as { id: string };
  }

  public async updateIssue(
    auth: JiraAuthConfig,
    issueKey: string,
    patch: { summary?: string; priority?: string; labels?: string[] },
  ): Promise<{ key: string; updated: true }> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const safeKey = encodeURIComponent(issueKey);
    const endpoint = new URL(`/rest/api/3/issue/${safeKey}`, base);

    const fields: Record<string, unknown> = {};
    if (patch.summary !== undefined) fields.summary = patch.summary;
    if (patch.priority !== undefined) fields.priority = { name: patch.priority };
    if (patch.labels !== undefined) fields.labels = patch.labels;

    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'PUT',
      headers: {
        authorization: buildAuthHeader(auth),
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ fields }),
    });

    if (!response.ok) {
      throw new Error(`Jira update issue failed (${response.status})`);
    }

    return { key: issueKey, updated: true };
  }

  public async listProjects(
    auth: JiraAuthConfig,
  ): Promise<Array<{ id: string; key: string; name: string }>> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const endpoint = new URL('/rest/api/3/project/search', base);
    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'GET',
      headers: {
        authorization: buildAuthHeader(auth),
        accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Jira project list failed (${response.status})`);
    }
    const json = (await response.json()) as {
      values?: Array<{ id: string; key: string; name: string }>;
    };
    return Array.isArray(json.values) ? json.values : [];
  }

  public async getIssue(auth: JiraAuthConfig, issueKey: string): Promise<JiraRawIssue> {
    const base = assertSafeExternalUrl(auth.baseUrl, this.ssrfOptions);
    const safeKey = encodeURIComponent(issueKey);
    const endpoint = new URL(`/rest/api/3/issue/${safeKey}`, base);
    const response = await this.fetchWithTimeout(endpoint.toString(), {
      method: 'GET',
      headers: {
        authorization: buildAuthHeader(auth),
        accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Jira get issue failed (${response.status})`);
    }
    return (await response.json()) as JiraRawIssue;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs = 10_000,
    maxRetries = 2,
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt)));
          continue;
        }
        return res;
      } catch (error) {
        lastError = error;
        if (attempt === maxRetries) break;
        await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt)));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Jira request failed');
  }
}

/**
 * Normalizes a Jira issue payload into an OrbitDesk external item with mirrored ACL principals.
 */
export function normalizeJiraIssue(
  issue: JiraRawIssue,
  baseUrl: string,
  organizationId: string,
): NormalizedExternalItem {
  const descriptionText = extractTextFromAdf(issue.fields.description);
  const comments = issue.fields.comment?.comments ?? [];
  const commentText = comments
    .map((c) => {
      const author = c.author?.displayName ?? 'Unknown';
      const body = extractTextFromAdf(c.body);
      return body ? `[Comment by ${author}]: ${body}` : '';
    })
    .filter(Boolean)
    .join('\n');

  const status = issue.fields.status?.name ?? 'Open';
  const priority = issue.fields.priority?.name ?? 'Medium';
  const labels = issue.fields.labels ?? [];

  const isRestricted =
    Boolean(issue.fields.security?.name) ||
    (Array.isArray(issue.restrictedPrincipals) && issue.restrictedPrincipals.length > 0);

  const allowedPrincipals = isRestricted
    ? [...new Set(issue.restrictedPrincipals ?? ['role:admin', 'role:owner'])]
    : [`org:${organizationId}`];

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const contentParts = [
    `[${issue.key}] ${issue.fields.summary}`,
    `Status: ${status} | Priority: ${priority}${labels.length > 0 ? ` | Labels: ${labels.join(', ')}` : ''}`,
    descriptionText ? `Description: ${descriptionText}` : '',
    commentText,
  ].filter(Boolean);

  return {
    provider: 'jira',
    itemType: 'issue',
    externalId: issue.key,
    title: issue.fields.summary,
    content: contentParts.join('\n'),
    status,
    priority,
    url: `${normalizedBase}/browse/${issue.key}`,
    visibility: isRestricted ? 'restricted' : 'org',
    allowedPrincipals,
    metadata: {
      jiraId: issue.id,
      projectKey: issue.fields.project?.key ?? issue.key.split('-')[0] ?? null,
      projectName: issue.fields.project?.name ?? null,
      issueType: issue.fields.issuetype?.name ?? 'Task',
      labels,
      assignee: issue.fields.assignee?.displayName ?? null,
      assigneeEmail: issue.fields.assignee?.emailAddress ?? null,
      reporter: issue.fields.reporter?.displayName ?? null,
      reporterEmail: issue.fields.reporter?.emailAddress ?? null,
      creator: issue.fields.creator?.displayName ?? null,
      sourceCreatedAt: issue.fields.created ?? null,
      commentCount: comments.length,
      securityLevel: issue.fields.security?.name ?? null,
    },
    sourceUpdatedAt: issue.fields.updated ?? null,
  };
}
