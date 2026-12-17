import type { NormalizedExternalItem } from './jira.js';
import { assertSafeExternalUrl, type SsrfValidationOptions } from './ssrf.js';

export interface SlackAuthConfig {
  baseUrl?: string;
  botToken: string;
}

export interface SlackAuthTestResult {
  teamId: string;
  team: string;
  userId: string;
}

export interface SlackChannel {
  id: string;
  name: string;
  is_private?: boolean;
  allowedPrincipals?: string[];
}

export interface SlackMessage {
  ts: string;
  user?: string;
  text: string;
}

/**
 * SSRF-guarded Slack Web API client.
 */
export class SlackClient {
  constructor(private readonly ssrfOptions: SsrfValidationOptions = {}) {}

  private resolveBase(baseUrl?: string): URL {
    return assertSafeExternalUrl(baseUrl ?? 'https://slack.com/api', this.ssrfOptions);
  }

  public async authTest(auth: SlackAuthConfig): Promise<SlackAuthTestResult> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/api/auth.test', base);
    const response = await this.postForm(endpoint.toString(), auth.botToken);
    const json = (await response.json()) as {
      ok?: boolean;
      team_id?: string;
      team?: string;
      user_id?: string;
    };
    if (!response.ok || !json.ok || !json.team_id) {
      throw new Error('Slack auth.test verification failed');
    }
    return {
      teamId: json.team_id,
      team: json.team ?? 'Slack Workspace',
      userId: json.user_id ?? 'bot',
    };
  }

  public async listChannels(auth: SlackAuthConfig): Promise<SlackChannel[]> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/api/conversations.list', base);
    endpoint.searchParams.set('types', 'public_channel,private_channel');
    const response = await this.getJson(endpoint.toString(), auth.botToken);
    const json = (await response.json()) as { ok?: boolean; channels?: SlackChannel[] };
    if (!response.ok || !json.ok) {
      throw new Error('Slack conversations.list failed');
    }
    return Array.isArray(json.channels) ? json.channels : [];
  }

  public async getChannelHistory(
    auth: SlackAuthConfig,
    channelId: string,
    limit = 30,
  ): Promise<SlackMessage[]> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/api/conversations.history', base);
    endpoint.searchParams.set('channel', channelId);
    endpoint.searchParams.set('limit', String(Math.max(1, Math.min(limit, 100))));
    const response = await this.getJson(endpoint.toString(), auth.botToken);
    const json = (await response.json()) as { ok?: boolean; messages?: SlackMessage[] };
    if (!response.ok || !json.ok) {
      throw new Error(`Slack conversations.history failed for ${channelId}`);
    }
    return Array.isArray(json.messages) ? json.messages : [];
  }

  private async getJson(url: string, token: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      return await fetch(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async postForm(url: string, token: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Normalizes a Slack channel's messages into an OrbitDesk external item with mirrored channel ACLs.
 */
export function normalizeSlackChannel(
  channel: SlackChannel,
  messages: SlackMessage[],
  organizationId: string,
): NormalizedExternalItem {
  const isPrivate = Boolean(channel.is_private);
  const allowedPrincipals = isPrivate
    ? [...new Set(channel.allowedPrincipals ?? ['role:owner', 'role:admin'])]
    : [`org:${organizationId}`];

  const transcript = messages.map((m) => `[${m.user ?? 'user'} @ ${m.ts}]: ${m.text}`).join('\n');

  return {
    provider: 'slack',
    itemType: 'channel_digest',
    externalId: `slack:${channel.name}`,
    title: `#${channel.name}`,
    content: `Slack Channel #${channel.name}\n${transcript}`,
    status: isPrivate ? 'private' : 'public',
    priority: null,
    url: null,
    visibility: isPrivate ? 'restricted' : 'org',
    allowedPrincipals,
    metadata: {
      channelId: channel.id,
      messageCount: messages.length,
    },
    sourceUpdatedAt: null,
  };
}
