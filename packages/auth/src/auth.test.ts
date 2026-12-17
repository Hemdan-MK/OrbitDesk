import { describe, expect, it } from 'vitest';
import {
  AuthorizationError,
  assertPermission,
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  hasPermission,
  verifyPassword,
} from './index.js';

describe('@orbitdesk/auth', () => {
  it('hashes and verifies passwords safely', async () => {
    const hash = await hashPassword('CorrectHorseBattery99!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('CorrectHorseBattery99!', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const key = '0123456789abcdef0123456789abcdef';
    const ciphertext = encryptSecret('jira-oauth-access-token', key);
    expect(ciphertext).not.toContain('jira-oauth-access-token');
    expect(decryptSecret(ciphertext, key)).toBe('jira-oauth-access-token');

    const tampered = `${ciphertext.slice(0, -2)}AA`;
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('generates opaque tokens and deterministic hashes', () => {
    const token = generateOpaqueToken();
    expect(token.length).toBeGreaterThan(30);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
  });

  it('enforces RBAC role permissions accurately', () => {
    expect(hasPermission('owner', 'billing:manage')).toBe(true);
    expect(hasPermission('admin', 'billing:manage')).toBe(false);
    expect(hasPermission('admin', 'org:invite')).toBe(true);
    expect(hasPermission('manager', 'workflow:approve')).toBe(true);
    expect(hasPermission('member', 'workflow:approve')).toBe(false);
    expect(hasPermission('member', 'org:invite')).toBe(false);
    expect(hasPermission('member', 'audit:read')).toBe(false);
    expect(hasPermission('member', 'assistant:use')).toBe(true);

    expect(() => assertPermission('member', 'workflow:approve')).toThrowError(AuthorizationError);
  });
});
