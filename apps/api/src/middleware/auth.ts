import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';
import { hasPermission, hashToken, type Permission } from '@orbitdesk/auth';
import type { OrgRole } from '@orbitdesk/contracts';
import { updateRequestContext } from '@orbitdesk/observability';
import { AppError } from '../errors.js';

export const SESSION_COOKIE_NAME = 'orbitdesk_session';

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: OrgRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function parseCookieHeader(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    if (key === name) {
      return decodeURIComponent(trimmed.slice(eqIndex + 1).trim());
    }
  }
  return undefined;
}

export function extractSessionToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer.length > 0) {
      return bearer;
    }
  }
  return parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
}

interface SessionLookupRow {
  session_id: string;
  user_id: string;
  email: string;
  display_name: string;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  role: OrgRole;
}

/**
 * Authenticates incoming requests via session token and resolves active tenant membership server-side.
 */
export function createAuthMiddleware(pool: Pool) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void (async () => {
      const rawToken = extractSessionToken(req);
      if (!rawToken) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
      }

      const tokenHash = hashToken(rawToken);
      const result = await pool.query<SessionLookupRow>(
        `
        SELECT
          s.id AS session_id,
          u.id AS user_id,
          u.email,
          u.display_name,
          o.id AS organization_id,
          o.name AS organization_name,
          o.slug AS organization_slug,
          m.role
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        JOIN organizations o ON o.id = s.active_organization_id
        JOIN memberships m
          ON m.organization_id = s.active_organization_id
         AND m.user_id = s.user_id
         AND m.status = 'active'
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > NOW()
        LIMIT 1
        `,
        [tokenHash],
      );

      const row = result.rows[0];
      if (!row) {
        throw new AppError(401, 'UNAUTHORIZED', 'Session is invalid or expired');
      }

      req.auth = {
        sessionId: row.session_id,
        userId: row.user_id,
        email: row.email,
        displayName: row.display_name,
        organizationId: row.organization_id,
        organizationName: row.organization_name,
        organizationSlug: row.organization_slug,
        role: row.role,
      };

      updateRequestContext({
        organizationId: row.organization_id,
        actorUserId: row.user_id,
      });

      next();
    })().catch(next);
  };
}

/**
 * Enforces an RBAC permission against the server-resolved active organization membership.
 */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
      return;
    }
    if (!hasPermission(req.auth.role, permission)) {
      next(new AppError(403, 'FORBIDDEN', `Insufficient permissions: requires ${permission}`));
      return;
    }
    next();
  };
}
