import { createHash, randomBytes } from 'node:crypto';

/**
 * Generates a high-entropy opaque bearer/session/invitation token.
 */
export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

/**
 * Computes a deterministic SHA-256 hex digest for storing tokens safely at rest.
 */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}
