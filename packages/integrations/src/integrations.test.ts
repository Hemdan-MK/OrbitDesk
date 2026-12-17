import { describe, expect, it } from 'vitest';
import {
  DeterministicLocalEmbeddingProvider,
  assertSafeExternalUrl,
  chunkText,
  createPkcePair,
  formatPgVector,
  normalizeJiraIssue,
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

import { normalizeGitHubPullRequest, normalizeGitHubRepository } from './index.js';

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
