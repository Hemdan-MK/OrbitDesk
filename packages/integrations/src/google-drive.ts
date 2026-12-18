import type { NormalizedExternalItem } from './jira.js';
import { assertSafeExternalUrl, type SsrfValidationOptions } from './ssrf.js';

export interface GoogleDriveAuthConfig {
  baseUrl?: string;
  accessToken: string;
}

export interface GoogleDriveUser {
  emailAddress: string;
  displayName: string;
}

export interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
  restricted?: boolean;
  allowedPrincipals?: string[];
}

/**
 * SSRF-guarded Google Drive v3 API client.
 */
export class GoogleDriveClient {
  constructor(private readonly ssrfOptions: SsrfValidationOptions = {}) {}

  private resolveBase(baseUrl?: string): URL {
    return assertSafeExternalUrl(baseUrl ?? 'https://www.googleapis.com', this.ssrfOptions);
  }

  public async getAbout(auth: GoogleDriveAuthConfig): Promise<GoogleDriveUser> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/drive/v3/about', base);
    endpoint.searchParams.set('fields', 'user(displayName,emailAddress)');

    const res = await this.fetchWithTimeout(endpoint.toString(), auth.accessToken);
    if (!res.ok) {
      throw new Error(`Google Drive verification failed (${res.status})`);
    }
    const json = (await res.json()) as { user?: GoogleDriveUser };
    if (!json.user?.emailAddress) {
      throw new Error('Google Drive response missing user email');
    }
    return json.user;
  }

  public async listFiles(auth: GoogleDriveAuthConfig, pageSize = 25): Promise<GoogleDriveFile[]> {
    const base = this.resolveBase(auth.baseUrl);
    const endpoint = new URL('/drive/v3/files', base);
    endpoint.searchParams.set('pageSize', String(Math.max(1, Math.min(pageSize, 100))));
    endpoint.searchParams.set(
      'q',
      "trashed = false and mimeType != 'application/vnd.google-apps.folder'",
    );
    endpoint.searchParams.set('fields', 'files(id,name,mimeType,webViewLink,modifiedTime)');

    const res = await this.fetchWithTimeout(endpoint.toString(), auth.accessToken);
    if (!res.ok) {
      throw new Error(`Google Drive list files failed (${res.status})`);
    }
    const json = (await res.json()) as { files?: GoogleDriveFile[] };
    return Array.isArray(json.files) ? json.files : [];
  }

  public async downloadTextContent(
    auth: GoogleDriveAuthConfig,
    fileId: string,
    mimeType?: string,
  ): Promise<string> {
    const base = this.resolveBase(auth.baseUrl);
    const safeId = encodeURIComponent(fileId);
    const endpoint =
      mimeType === 'application/vnd.google-apps.document' ||
      mimeType === 'application/vnd.google-apps.presentation'
        ? new URL(`/drive/v3/files/${safeId}/export`, base)
        : mimeType === 'application/vnd.google-apps.spreadsheet'
          ? new URL(`/drive/v3/files/${safeId}/export`, base)
          : new URL(`/drive/v3/files/${safeId}`, base);

    if (
      mimeType === 'application/vnd.google-apps.document' ||
      mimeType === 'application/vnd.google-apps.presentation'
    ) {
      endpoint.searchParams.set('mimeType', 'text/plain');
    } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      endpoint.searchParams.set('mimeType', 'text/csv');
    } else {
      endpoint.searchParams.set('alt', 'media');
    }

    const res = await this.fetchWithTimeout(endpoint.toString(), auth.accessToken);
    if (!res.ok) {
      throw new Error(`Google Drive file download failed (${res.status})`);
    }
    const text = await res.text();
    const MAX_DRIVE_TEXT_CHARS = 200_000;
    return text.length > MAX_DRIVE_TEXT_CHARS ? text.slice(0, MAX_DRIVE_TEXT_CHARS) : text;
  }

  private async fetchWithTimeout(url: string, token: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      return await fetch(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Normalizes a Google Drive file into an OrbitDesk external item with mirrored ACLs.
 */
export function normalizeDriveFile(
  file: GoogleDriveFile,
  content: string,
  organizationId: string,
): NormalizedExternalItem {
  const isRestricted =
    Boolean(file.restricted) ||
    (Array.isArray(file.allowedPrincipals) && file.allowedPrincipals.length > 0);
  const allowedPrincipals = isRestricted
    ? [...new Set(file.allowedPrincipals ?? ['role:owner', 'role:admin'])]
    : [`org:${organizationId}`];

  return {
    provider: 'google_drive',
    itemType: 'document',
    externalId: `gdrive:${file.name}`,
    title: file.name,
    content: `${file.name}\n${content}`,
    status: 'ready',
    priority: null,
    url: file.webViewLink ?? null,
    visibility: isRestricted ? 'restricted' : 'org',
    allowedPrincipals,
    metadata: {
      driveFileId: file.id,
      mimeType: file.mimeType,
    },
    sourceUpdatedAt: file.modifiedTime ?? null,
  };
}
