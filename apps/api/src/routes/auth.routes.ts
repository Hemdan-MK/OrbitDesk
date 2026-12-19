import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { generateOpaqueToken, hashPassword, hashToken, verifyPassword } from '@orbitdesk/auth';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  UpdateProfileRequestSchema,
  buildSuccessResponse,
} from '@orbitdesk/contracts';
import { AppError } from '../errors.js';
import {
  createAuthMiddleware,
  extractSessionToken,
  SESSION_COOKIE_NAME,
} from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';

const SESSION_TTL_DAYS = 7;

function buildOrgSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = randomUUID().slice(0, 8);
  return `${base || 'org'}-${suffix}`;
}

function setSessionCookie(res: Response, token: string, isProd: boolean): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function createAuthRouter(pool: Pool, isProd: boolean): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(pool);

  router.post('/auth/register', (req, res, next) => {
    void (async () => {
      const input = RegisterRequestSchema.parse(req.body);
      const email = input.email.toLowerCase();

      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const existing = await client.query<{ id: string }>(
          'SELECT id FROM users WHERE email = $1 LIMIT 1',
          [email],
        );
        if (existing.rows[0]) {
          throw new AppError(409, 'CONFLICT', 'An account with this email already exists');
        }

        const passwordHash = await hashPassword(input.password);
        const userResult = await client.query<{ id: string; email: string; display_name: string }>(
          `
          INSERT INTO users (email, password_hash, display_name)
          VALUES ($1, $2, $3)
          RETURNING id, email, display_name
          `,
          [email, passwordHash, input.displayName],
        );
        const user = userResult.rows[0];
        if (!user) {
          throw new Error('Failed to create user');
        }

        const orgResult = await client.query<{ id: string; name: string; slug: string }>(
          `
          INSERT INTO organizations (name, slug)
          VALUES ($1, $2)
          RETURNING id, name, slug
          `,
          [input.organizationName, buildOrgSlug(input.organizationName)],
        );
        const org = orgResult.rows[0];
        if (!org) {
          throw new Error('Failed to create organization');
        }

        await client.query(
          `
          INSERT INTO memberships (organization_id, user_id, role, status)
          VALUES ($1, $2, 'owner', 'active')
          `,
          [org.id, user.id],
        );

        const rawSessionToken = generateOpaqueToken(32);
        const tokenHash = hashToken(rawSessionToken);
        await client.query(
          `
          INSERT INTO sessions (user_id, active_organization_id, token_hash, expires_at)
          VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')
          `,
          [user.id, org.id, tokenHash],
        );

        await recordAuditEvent(client, {
          organizationId: org.id,
          actorUserId: user.id,
          action: 'auth.register',
          resourceType: 'organization',
          resourceId: org.id,
          requestId: req.requestId,
          metadata: { role: 'owner' },
        });

        await client.query('COMMIT');

        setSessionCookie(res, rawSessionToken, isProd);
        res.status(201).json(
          buildSuccessResponse(
            {
              token: rawSessionToken,
              user: {
                id: user.id,
                email: user.email,
                displayName: user.display_name,
              },
              activeOrganization: {
                id: org.id,
                name: org.name,
                slug: org.slug,
                role: 'owner' as const,
              },
            },
            req.requestId,
          ),
        );
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    })().catch(next);
  });

  router.post('/auth/login', (req, res, next) => {
    void (async () => {
      const input = LoginRequestSchema.parse(req.body);
      const email = input.email.toLowerCase();

      const userResult = await pool.query<{
        id: string;
        email: string;
        display_name: string;
        password_hash: string;
      }>('SELECT id, email, display_name, password_hash FROM users WHERE email = $1 LIMIT 1', [
        email,
      ]);

      const user = userResult.rows[0];
      if (!user || !(await verifyPassword(input.password, user.password_hash))) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
      }

      const membershipResult = await pool.query<{
        organization_id: string;
        organization_name: string;
        organization_slug: string;
        role: 'owner' | 'admin' | 'manager' | 'member';
      }>(
        `
        SELECT o.id AS organization_id, o.name AS organization_name, o.slug AS organization_slug, m.role
        FROM memberships m
        JOIN organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1 AND m.status = 'active'
        ORDER BY m.created_at ASC
        LIMIT 1
        `,
        [user.id],
      );

      const membership = membershipResult.rows[0];
      if (!membership) {
        throw new AppError(403, 'FORBIDDEN', 'No active organization membership found');
      }

      const rawSessionToken = generateOpaqueToken(32);
      const tokenHash = hashToken(rawSessionToken);
      await pool.query(
        `
        INSERT INTO sessions (user_id, active_organization_id, token_hash, expires_at)
        VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')
        `,
        [user.id, membership.organization_id, tokenHash],
      );

      await recordAuditEvent(pool, {
        organizationId: membership.organization_id,
        actorUserId: user.id,
        action: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        requestId: req.requestId,
      });

      setSessionCookie(res, rawSessionToken, isProd);
      res.status(200).json(
        buildSuccessResponse(
          {
            token: rawSessionToken,
            user: {
              id: user.id,
              email: user.email,
              displayName: user.display_name,
            },
            activeOrganization: {
              id: membership.organization_id,
              name: membership.organization_name,
              slug: membership.organization_slug,
              role: membership.role,
            },
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  router.post('/auth/logout', requireAuth, (req, res, next) => {
    void (async () => {
      const token = extractSessionToken(req);
      if (token) {
        await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1', [
          hashToken(token),
        ]);
      }

      if (req.auth) {
        await recordAuditEvent(pool, {
          organizationId: req.auth.organizationId,
          actorUserId: req.auth.userId,
          action: 'auth.logout',
          resourceType: 'session',
          resourceId: req.auth.sessionId,
          requestId: req.requestId,
        });
      }

      res.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        httpOnly: true,
        sameSite: isProd ? 'none' : 'lax',
        secure: isProd,
      });
      res.status(200).json(buildSuccessResponse({ loggedOut: true }, req.requestId));
    })().catch(next);
  });

  router.get('/me', requireAuth, (req, res) => {
    const auth = req.auth!;
    res.status(200).json(
      buildSuccessResponse(
        {
          user: {
            id: auth.userId,
            email: auth.email,
            displayName: auth.displayName,
          },
          activeOrganization: {
            id: auth.organizationId,
            name: auth.organizationName,
            slug: auth.organizationSlug,
            role: auth.role,
          },
        },
        req.requestId,
      ),
    );
  });

  router.patch('/me', requireAuth, (req, res, next) => {
    void (async () => {
      const input = UpdateProfileRequestSchema.parse(req.body);
      const auth = req.auth!;

      const updated = await pool.query<{ id: string; email: string; display_name: string }>(
        `
        UPDATE users
        SET display_name = $1, updated_at = NOW()
        WHERE id = $2
        RETURNING id, email, display_name
        `,
        [input.displayName, auth.userId],
      );
      const user = updated.rows[0]!;

      await recordAuditEvent(pool, {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'profile.update',
        resourceType: 'user',
        resourceId: auth.userId,
        requestId: req.requestId,
      });

      res.status(200).json(
        buildSuccessResponse(
          {
            user: {
              id: user.id,
              email: user.email,
              displayName: user.display_name,
            },
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  return router;
}
