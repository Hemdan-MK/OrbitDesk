import type { NormalizedExternalItem } from './jira.js';
import { assertSafeExternalUrl, type SsrfValidationOptions } from './ssrf.js';

export interface GitHubAuthConfig {
  baseUrl?: string;
  token: string;
}

export interface GitHubUser {
  id: number;
  login: string;
}

export interface GitHubRepository {
  id: number;
  full_name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  default_branch: string;
  open_issues_count?: number;
  updated_at?: string;
  allowedPrincipals?: string[];
}

export interface GitHubPullRequest {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  updated_at?: string;
  user?: { login?: string };
}

/**
 * SSRF-guarded GitHub REST API client with bounded retries on 429/5xx.
 */
export class GitHubClient {
  constructor(private readonly ssrfOptions: SsrfValidationOptions = {}) {}

  private resolveBase(baseUrl?: string): URL {
    return assertSafeExternalUrl(baseUrl ?? 'https://api.github.com', this.ssrfOptions);
  }

  public async getAuthenticatedUser(auth: GitHubAuthConfig): Promise<GitHubUser> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/user', base);
    const res = await this.fetchWithRetry(endpoint.toString(), auth.token);
    if (!res.ok) {
      throw new Error(`GitHub authentication verification failed (${res.status})`);
    }
    const json = (await res.json()) as GitHubUser;
    if (!json.login) {
      throw new Error('GitHub user response missing login');
    }
    return json;
  }

  public async getRepository(
    auth: GitHubAuthConfig,
    owner: string,
    repo: string,
  ): Promise<GitHubRepository> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      base,
    );
    const res = await this.fetchWithRetry(endpoint.toString(), auth.token);
    if (!res.ok) {
      throw new Error(`GitHub repository fetch failed (${res.status})`);
    }
    return (await res.json()) as GitHubRepository;
  }

  public async listPullRequests(
    auth: GitHubAuthConfig,
    owner: string,
    repo: string,
    perPage = 20,
  ): Promise<GitHubPullRequest[]> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
      base,
    );
    endpoint.searchParams.set('state', 'all');
    endpoint.searchParams.set('per_page', String(Math.max(1, Math.min(perPage, 50))));
    const res = await this.fetchWithRetry(endpoint.toString(), auth.token);
    if (!res.ok) {
      throw new Error(`GitHub pull requests list failed (${res.status})`);
    }
    const json = (await res.json()) as GitHubPullRequest[];
    return Array.isArray(json) ? json : [];
  }

  public async getPullRequest(
    auth: GitHubAuthConfig,
    owner: string,
    repo: string,
    pullNumber: number,
  ): Promise<GitHubPullRequest> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}`,
      base,
    );
    const res = await this.fetchWithRetry(endpoint.toString(), auth.token);
    if (!res.ok) {
      throw new Error(`GitHub pull request fetch failed (${res.status})`);
    }
    return (await res.json()) as GitHubPullRequest;
  }

  public async getReadme(
    auth: GitHubAuthConfig,
    owner: string,
    repo: string,
  ): Promise<string | null> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`,
      base,
    );
    const res = await this.fetchWithRetry(endpoint.toString(), auth.token);
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`GitHub README fetch failed (${res.status})`);
    }
    const json = (await res.json()) as { content?: string; encoding?: string };
    if (json.content && json.encoding === 'base64') {
      return Buffer.from(json.content, 'base64').toString('utf8');
    }
    return json.content ?? null;
  }

  private async fetchWithRetry(url: string, token: string, maxRetries = 2): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
            'user-agent': 'OrbitDesk/1.0',
          },
          signal: controller.signal,
        });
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
    throw lastError instanceof Error ? lastError : new Error('GitHub request failed');
  }
}

export function normalizeGitHubRepository(
  repo: GitHubRepository,
  readmeText: string | null,
  organizationId: string,
): NormalizedExternalItem {
  const isPrivate = Boolean(repo.private);
  const allowedPrincipals = isPrivate
    ? [...new Set(repo.allowedPrincipals ?? ['role:owner', 'role:admin'])]
    : [`org:${organizationId}`];

  return {
    provider: 'github',
    itemType: 'repository',
    externalId: `gh:${repo.full_name}`,
    title: repo.full_name,
    content: [
      `GitHub Repository ${repo.full_name} (default branch: ${repo.default_branch})`,
      repo.description ?? '',
      readmeText ? `README:\n${readmeText}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    status: isPrivate ? 'private' : 'public',
    priority: null,
    url: repo.html_url,
    visibility: isPrivate ? 'restricted' : 'org',
    allowedPrincipals,
    metadata: {
      repoId: repo.id,
      openIssuesCount: repo.open_issues_count ?? 0,
    },
    sourceUpdatedAt: repo.updated_at ?? null,
  };
}

export function normalizeGitHubPullRequest(
  repo: GitHubRepository,
  pr: GitHubPullRequest,
  organizationId: string,
): NormalizedExternalItem {
  const isPrivate = Boolean(repo.private);
  const allowedPrincipals = isPrivate
    ? [...new Set(repo.allowedPrincipals ?? ['role:owner', 'role:admin'])]
    : [`org:${organizationId}`];

  return {
    provider: 'github',
    itemType: 'pull_request',
    externalId: `gh:${repo.full_name}#${pr.number}`,
    title: `PR #${pr.number}: ${pr.title}`,
    content: [
      `[${repo.full_name}#${pr.number}] ${pr.title}`,
      `State: ${pr.state} | Author: ${pr.user?.login ?? 'unknown'}`,
      pr.body ?? '',
    ]
      .filter(Boolean)
      .join('\n'),
    status: pr.state,
    priority: null,
    url: pr.html_url,
    visibility: isPrivate ? 'restricted' : 'org',
    allowedPrincipals,
    metadata: {
      prNumber: pr.number,
      repo: repo.full_name,
    },
    sourceUpdatedAt: pr.updated_at ?? null,
  };
}
