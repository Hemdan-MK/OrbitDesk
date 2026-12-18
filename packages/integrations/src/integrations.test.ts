import { describe, expect, it } from 'vitest';
import {
  DeterministicLocalEmbeddingProvider,
  EMBEDDING_DIMENSIONS,
  GeminiEmbeddingProvider,
  assertSafeExternalUrl,
  chunkText,
  createPkcePair,
  formatPgVector,
  normalizeGitHubPullRequest,
  normalizeGitHubRepository,
  normalizeJiraIssue,
  resolveEmbeddingProvider,
  syncDueConnections,
  type StoredIntegrationConnection,
} from './index.js';

describe('@orbitdesk/integrations', () => {
  it('blocks private, loopback, metadata, and non-https URLs (SSRF protection)', () => {
    expect(() => assertSafeExternalUrl('http://example.atlassian.net')).toThrow();
    expect(() => assertSafeExternalUrl('https://127.0.0.1/rest/api/3')).toThrow();
    expect(() => assertSafeExternalUrl('https://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => assertSafeExternalUrl('https://10.0.0.5/api')).toThrow();
    expect(() => assertSafeExternalUrl('https://192.168.1.10/api')).toThrow();
    expect(() => assertSafeExternalUrl('https://metadata.google.internal')).toThrow();

    const valid = assertSafeExternalUrl('https://acme.atlassian.net');
    expect(valid.hostname).toBe('acme.atlassian.net');
  });

  it('chunks text deterministically with section metadata', () => {
    const longText = 'A'.repeat(250) + ' ' + 'B'.repeat(250);
    const chunks = chunkText(longText, {
      maxChars: 200,
      overlapChars: 40,
      sectionTitle: 'Summary',
    });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0]?.chunkIndex).toBe(0);
    expect(chunks[0]?.sectionTitle).toBe('Summary');
  });

  it('generates normalized deterministic embeddings and PKCE pairs', async () => {
    const provider = new DeterministicLocalEmbeddingProvider();
    const [v1, v2] = await provider.embed([
      'Checkout timeout payment gateway error',
      'Checkout timeout payment gateway error',
    ]);
    expect(v1).toHaveLength(256);
    expect(v1).toEqual(v2);
    expect(formatPgVector(v1!)).toMatch(/^\[.*\]$/);

    const pkce = createPkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThan(20);
    expect(pkce.codeChallenge).not.toBe(pkce.codeVerifier);
  });

  it('normalizes Jira issues with restricted ACL principals', () => {
    const item = normalizeJiraIssue(
      {
        id: '1001',
        key: 'SEC-9',
        fields: {
          summary: 'Rotate webhook signing secret',
          status: { name: 'In Progress' },
          priority: { name: 'Highest' },
          security: { name: 'Security Team Only' },
        },
        restrictedPrincipals: ['role:owner', 'role:admin'],
      },
      'https://acme.atlassian.net',
      'org-1',
    );

    expect(item.visibility).toBe('restricted');
    expect(item.allowedPrincipals).toEqual(['role:owner', 'role:admin']);
    expect(item.externalId).toBe('SEC-9');
  });
});

describe('@orbitdesk/integrations GitHub normalizers', () => {
  it('normalizes private GitHub repo and pull request with restricted ACLs', () => {
    const repo = {
      id: 42,
      full_name: 'acme/payments-service',
      description: 'Core checkout & Stripe webhook service',
      private: true,
      html_url: 'https://github.com/acme/payments-service',
      default_branch: 'main',
      allowedPrincipals: ['role:owner', 'role:admin'],
    };
    const pr = {
      id: 77,
      number: 18,
      title: 'Increase Stripe webhook timeout to 15s',
      body: 'Fixes EU timeout spikes under load.',
      state: 'open',
      html_url: 'https://github.com/acme/payments-service/pull/18',
      user: { login: 'alice' },
    };

    const normRepo = normalizeGitHubRepository(repo, '# Payments', 'org-1');
    expect(normRepo.provider).toBe('github');
    expect(normRepo.visibility).toBe('restricted');

    const normPr = normalizeGitHubPullRequest(repo, pr, 'org-1');
    expect(normPr.externalId).toBe('gh:acme/payments-service#18');
    expect(normPr.allowedPrincipals).toEqual(['role:owner', 'role:admin']);
  });
});

describe('@orbitdesk/integrations Gemini RAG embeddings', () => {
  it('calls gemini-embedding-001 with outputDimensionality=256 and normalizes vectors', async () => {
    const calls: Array<{ model: string; taskType?: string; dims?: number }> = [];
    const provider = new GeminiEmbeddingProvider({
      apiKey: 'fake-gemini-key',
      client: {
        models: {
          embedContent: async (params) => {
            calls.push({
              model: params.model,
              taskType: params.config?.taskType,
              dims: params.config?.outputDimensionality,
            });
            return {
              embeddings: [
                {
                  values: Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
                    i === 0 ? 3 : i === 1 ? 4 : 0,
                  ),
                },
              ],
            };
          },
        },
      },
    });

    const vectors = await provider.embed(['What webhooks failed?'], {
      taskType: 'RETRIEVAL_QUERY',
    });
    expect(calls[0]).toEqual({
      model: 'gemini-embedding-001',
      taskType: 'RETRIEVAL_QUERY',
      dims: EMBEDDING_DIMENSIONS,
    });
    expect(vectors[0]).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(vectors[0]?.[0]).toBeCloseTo(0.6, 5);
    expect(vectors[0]?.[1]).toBeCloseTo(0.8, 5);
  });

  it('resolves Gemini, OpenAI, or local deterministic embedding providers from config', () => {
    expect(resolveEmbeddingProvider({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'g-key' }).name).toBe(
      'gemini',
    );
    expect(
      resolveEmbeddingProvider({ EMBEDDING_PROVIDER: 'gemini', LLM_API_KEY: 'g-key' }).name,
    ).toBe('gemini');
    expect(resolveEmbeddingProvider({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'o-key' }).name).toBe(
      'openai',
    );
    expect(resolveEmbeddingProvider({ LLM_PROVIDER: 'gemini' }).name).toBe('local_deterministic');
  });

  it('batches texts in groups of 50 and returns normalized 256-dim vectors', async () => {
    const batchSizes: number[] = [];
    const provider = new GeminiEmbeddingProvider({
      apiKey: 'fake-gemini-key',
      client: {
        models: {
          embedContent: async (params) => {
            batchSizes.push(params.contents.length);
            return {
              embeddings: params.contents.map((_, idx) => ({
                values: Array.from({ length: EMBEDDING_DIMENSIONS }, (__, dim) =>
                  dim === 0 ? 3 + idx : dim === 1 ? 4 : 0,
                ),
              })),
            };
          },
        },
      },
    });

    const inputs = Array.from({ length: 55 }, (_, i) => `chunk-${i}`);
    const vectors = await provider.embed(inputs, { taskType: 'RETRIEVAL_DOCUMENT' });

    expect(batchSizes).toEqual([50, 5]);
    expect(vectors).toHaveLength(55);
    expect(vectors[0]).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(vectors[54]).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it('retries 429 RESOURCE_EXHAUSTED errors with backoff and succeeds', async () => {
    let attempts = 0;
    const provider = new GeminiEmbeddingProvider({
      apiKey: 'fake-gemini-key',
      maxRetries: 2,
      retryDelayMs: 1,
      client: {
        models: {
          embedContent: async () => {
            attempts++;
            if (attempts === 1) {
              throw new Error('429 RESOURCE_EXHAUSTED rate limit');
            }
            return {
              embeddings: [
                {
                  values: Array.from({ length: EMBEDDING_DIMENSIONS }, (_, dim) =>
                    dim === 0 ? 1 : 0,
                  ),
                },
              ],
            };
          },
        },
      },
    });

    const vectors = await provider.embed(['retry check'], { taskType: 'RETRIEVAL_QUERY' });
    expect(attempts).toBe(2);
    expect(vectors).toHaveLength(1);
    expect(vectors[0]).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(vectors[0]?.[0]).toBeCloseTo(1, 5);
  });

  it('isolates per-connection failures inside syncDueConnections', async () => {
    const fakeConnections: StoredIntegrationConnection[] = [
      {
        id: 'conn-1',
        organization_id: 'org-1',
        provider: 'jira',
        external_account_id: 'acc-1',
        display_name: 'Jira',
        base_url: 'https://example.atlassian.net',
        status: 'active',
        encrypted_credentials: 'enc-1',
        last_synced_at: null,
      },
      {
        id: 'conn-2',
        organization_id: 'org-1',
        provider: 'slack',
        external_account_id: 'team-1',
        display_name: 'Slack',
        base_url: 'https://slack.com',
        status: 'active',
        encrypted_credentials: 'enc-2',
        last_synced_at: null,
      },
    ];

    const fakePool = {
      query: async () => ({ rows: fakeConnections }),
    } as unknown as Parameters<typeof syncDueConnections>[0];

    const summary = await syncDueConnections(fakePool, {
      maxAgeMinutes: 15,
      decryptCredentials: () => ({}),
      embeddingProvider: resolveEmbeddingProvider({}),
      syncConnectionFn: async (_pool, opts) => {
        if (opts.connection.id === 'conn-1') {
          throw new Error('Expired Jira token');
        }
        return {
          connectionId: opts.connection.id,
          organizationId: opts.connection.organization_id,
          provider: opts.connection.provider,
          syncedCount: 4,
          chunkCount: 6,
          storageKeys: [],
        };
      },
    });

    expect(summary.attempted).toBe(2);
    expect(summary.succeeded).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.results[0]?.connectionId).toBe('conn-2');
    expect(summary.errors[0]?.connectionId).toBe('conn-1');
  });
});
